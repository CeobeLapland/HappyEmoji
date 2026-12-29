import { useEffect, useMemo, useRef, useState } from 'react'
import { getOriginal } from '../lib/db'
import { useLibrary } from '../lib/library'
import type { Asset } from '../lib/types'

export type PixelPresetId = 'wechat240' | 'emoji48' | 'gameboy' | 'pico8'

export const PIXEL_PRESETS: Array<{
  id: PixelPresetId
  label: string
  hint: string
}> = [
  { id: 'wechat240', label: '微信 240', hint: '60 格自动取色 · 240px' },
  { id: 'emoji48', label: '表情包 48', hint: '48 格自动取色 · 5x 放大' },
  { id: 'gameboy', label: 'GameBoy', hint: '四阶绿 · 64 格' },
  { id: 'pico8', label: 'PICO-8', hint: '16 色 · 64 格' }
]

// 每块只读入少量原图，处理完再读下一块，避免大批量时内存峰值过高
const PIXEL_BATCH_CHUNK_SIZE = 4

type PixelBatchProps = {
  ids: string[]
  preset: PixelPresetId
  onClose: () => void
}

type BatchItemPayload = {
  id: string
  name: string
  mime: string
  animated: boolean
  bytes: ArrayBuffer
}

type BatchMessage = {
  type?: string
  id?: string
  name?: string
  mime?: string
  bytes?: ArrayBuffer
  message?: string
  done?: number
  total?: number
  failed?: number
}

function currentTheme(): 'light' | 'dark' {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
}

export default function PixelBatch({ ids, preset, onClose }: PixelBatchProps) {
  const saveExport = useLibrary((state) => state.saveExport)
  const notify = useLibrary((state) => state.notify)
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const [phase, setPhase] = useState<'preparing' | 'running' | 'saving'>('preparing')
  const [progress, setProgress] = useState({ done: 0, total: ids.length })
  const [savedCount, setSavedCount] = useState(0)
  const [error, setError] = useState('')

  const idKey = ids.join('|')
  const presetLabel = PIXEL_PRESETS.find((item) => item.id === preset)?.label ?? '微信 240'

  const frameSrc = useMemo(() => {
    const url = new URL('pixel-studio/index.html', window.location.href)
    url.searchParams.set('host', 'happyemoji')
    url.searchParams.set('batch', '1')
    url.searchParams.set('theme', currentTheme())
    return url.toString()
  }, [])

  useEffect(() => {
    let disposed = false
    let ready = false
    let busy = false
    let finalized = false
    let missing = 0
    let completed = 0
    let saved = 0
    let saveFailed = 0
    let conversionFailed = 0
    let chunkDone = 0
    let chunkSize = 0
    let chunkFailed = 0
    let nextIndex = 0
    let anyChunkSent = false
    let saveChain: Promise<void> = Promise.resolve()
    let readyTimer = 0

    const snapshot = useLibrary.getState().assets
    const targets = ids
      .map((id) => snapshot.find((asset) => asset.id === id))
      .filter((asset): asset is Asset => Boolean(asset))
    missing = ids.length - targets.length
    completed = missing
    setProgress({ done: completed, total: ids.length })

    function updateProgress(): void {
      if (disposed) return
      setProgress({ done: Math.min(ids.length, completed + chunkDone), total: ids.length })
    }

    function finalize(): void {
      if (disposed || finalized) return
      finalized = true
      const failed = conversionFailed + saveFailed
      const parts = [`已像素化 ${saved} 张`]
      if (missing > 0) parts.push(`${missing} 张原图缺失`)
      if (failed > 0) parts.push(`失败 ${failed} 张`)
      notify(`批量像素化完成：${parts.join('，')}`)
      onClose()
    }

    async function loadChunk(): Promise<BatchItemPayload[]> {
      const chunk: BatchItemPayload[] = []
      while (!disposed && chunk.length < PIXEL_BATCH_CHUNK_SIZE && nextIndex < targets.length) {
        const asset = targets[nextIndex]!
        nextIndex += 1
        try {
          const blob = await getOriginal(asset.id)
          if (disposed) return []
          if (!blob) {
            missing += 1
            completed += 1
            updateProgress()
            continue
          }
          const bytes = new Uint8Array(await blob.arrayBuffer())
          if (disposed) return []
          chunk.push({
            id: asset.id,
            name: asset.name,
            mime: blob.type || 'image/png',
            animated: asset.type === 'animated',
            bytes: bytes.buffer as ArrayBuffer
          })
        } catch {
          if (disposed) return []
          missing += 1
          completed += 1
          updateProgress()
        }
      }
      return chunk
    }

    function finishOrNextChunk(): void {
      if (disposed) return
      if (nextIndex >= targets.length) {
        if (!anyChunkSent) {
          setError('选中的表情没有可读取的原图')
          return
        }
        setPhase('saving')
        finalize()
        return
      }
      busy = false
      void sendNextChunk()
    }

    async function sendNextChunk(): Promise<void> {
      if (disposed || busy || !ready) return
      busy = true
      setPhase('preparing')
      const chunk = await loadChunk()
      if (disposed) return
      if (chunk.length === 0) {
        busy = false
        finishOrNextChunk()
        return
      }
      anyChunkSent = true
      chunkDone = 0
      chunkSize = chunk.length
      chunkFailed = 0
      setPhase('running')
      updateProgress()
      const buffers = chunk.map((item) => item.bytes)
      iframeRef.current?.contentWindow?.postMessage(
        { type: 'happyemoji:batch', preset, items: chunk },
        '*',
        buffers
      )
    }

    function onMessage(event: MessageEvent): void {
      const iframe = iframeRef.current
      if (!iframe || event.source !== iframe.contentWindow) return
      const data = event.data as BatchMessage | null
      if (!data || typeof data !== 'object') return

      if (data.type === 'pixel-studio:ready') {
        ready = true
        if (readyTimer) {
          window.clearTimeout(readyTimer)
          readyTimer = 0
        }
        void sendNextChunk()
        return
      }

      if (data.type === 'pixel-studio:batch-progress') {
        if (typeof data.done === 'number') {
          chunkDone = Math.min(chunkSize, data.done)
          updateProgress()
        }
        return
      }

      if (data.type === 'pixel-studio:batch-save') {
        if (!data.bytes || !data.name || !data.mime) return
        const blob = new Blob([data.bytes], { type: data.mime })
        const name = data.name
        saveChain = saveChain.then(async () => {
          try {
            await saveExport(blob, name)
            saved += 1
            if (!disposed) setSavedCount(saved)
          } catch {
            saveFailed += 1
          }
        })
        return
      }

      if (data.type === 'pixel-studio:batch-fail') {
        chunkFailed += 1
        return
      }

      if (data.type === 'pixel-studio:batch-done') {
        conversionFailed += typeof data.failed === 'number' ? data.failed : chunkFailed
        completed += chunkSize
        chunkDone = 0
        updateProgress()
        // 等当前块写入图库后再读下一块，避免待保存的 Blob 堆积
        void saveChain.then(() => {
          if (disposed) return
          if (nextIndex >= targets.length) {
            if (!anyChunkSent) {
              setError('选中的表情没有可读取的原图')
              return
            }
            setPhase('saving')
            finalize()
            return
          }
          busy = false
          void sendNextChunk()
        })
        return
      }

      if (data.type === 'pixel-studio:error') {
        setError(data.message?.trim() || '批量像素化失败')
      }
    }

    window.addEventListener('message', onMessage)
    readyTimer = window.setTimeout(() => {
      if (!disposed && !ready) setError('像素工坊加载超时，请重试')
    }, 15000)

    return () => {
      disposed = true
      window.clearTimeout(readyTimer)
      window.removeEventListener('message', onMessage)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idKey, preset])

  const percent =
    progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0
  const headline =
    phase === 'preparing'
      ? '正在准备图片…'
      : phase === 'saving'
        ? `正在写入图库… ${savedCount}/${progress.total}`
        : `正在像素化 ${progress.done}/${progress.total}`

  return (
    <div className="pixel-studio-overlay">
      <iframe
        ref={iframeRef}
        className="pixel-studio-frame pixel-studio-frame--quiet"
        src={frameSrc}
        title="批量像素化"
      />
      <div className="pixel-studio-loading">
        {error ? (
          <div className="pixel-studio-error">
            <p>{error}</p>
            <button className="profile-btn primary" type="button" onClick={onClose}>
              返回图库
            </button>
          </div>
        ) : (
          <div className="pixel-studio-progress">
            <strong>{headline}</strong>
            <span>
              预设「{presetLabel}」 · 分块读取处理 · 结果存入图库，原图保留
            </span>
            <div className="pixel-studio-progress-bar">
              <i style={{ width: `${percent}%` }} />
            </div>
            {phase !== 'saving' && (
              <button className="profile-btn" type="button" onClick={onClose}>
                停止并返回
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
