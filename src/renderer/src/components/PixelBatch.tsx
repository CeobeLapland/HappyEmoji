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
    let sent = false
    let payloadsLoaded = false
    let finalized = false
    let missing = 0
    let saved = 0
    let saveFailed = 0
    let conversionFailed = 0
    let saveChain: Promise<void> = Promise.resolve()
    let readyTimer = 0
    const items: BatchItemPayload[] = []

    const snapshot = useLibrary.getState().assets
    const targets = ids
      .map((id) => snapshot.find((asset) => asset.id === id))
      .filter((asset): asset is Asset => Boolean(asset))
    missing = ids.length - targets.length

    function maybeSend(): void {
      if (disposed || sent || !ready || !payloadsLoaded) return
      if (items.length === 0) {
        setError('选中的表情没有可读取的原图')
        return
      }
      sent = true
      setProgress({ done: 0, total: items.length })
      setPhase('running')
      const buffers = items.map((item) => item.bytes)
      iframeRef.current?.contentWindow?.postMessage(
        { type: 'happyemoji:batch', preset, items },
        '*',
        buffers
      )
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
        maybeSend()
        return
      }

      if (data.type === 'pixel-studio:batch-progress') {
        if (typeof data.done === 'number' && typeof data.total === 'number') {
          setProgress({ done: data.done, total: data.total })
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
        conversionFailed += 1
        return
      }

      if (data.type === 'pixel-studio:batch-done') {
        if (typeof data.failed === 'number') conversionFailed = data.failed
        setPhase('saving')
        void saveChain.then(finalize)
        return
      }

      if (data.type === 'pixel-studio:error') {
        setError(data.message?.trim() || '批量像素化失败')
      }
    }

    async function loadPayloads(): Promise<void> {
      for (const asset of targets) {
        try {
          const blob = await getOriginal(asset.id)
          if (!blob) {
            missing += 1
            continue
          }
          const bytes = new Uint8Array(await blob.arrayBuffer())
          items.push({
            id: asset.id,
            name: asset.name,
            mime: blob.type || 'image/png',
            animated: asset.type === 'animated',
            bytes: bytes.buffer as ArrayBuffer
          })
        } catch {
          missing += 1
        }
      }
      if (disposed) return
      payloadsLoaded = true
      if (items.length === 0) {
        setError('选中的表情没有可读取的原图')
        return
      }
      setProgress({ done: 0, total: items.length })
      maybeSend()
    }

    window.addEventListener('message', onMessage)
    readyTimer = window.setTimeout(() => {
      if (!disposed && !ready) setError('像素工坊加载超时，请重试')
    }, 15000)
    void loadPayloads()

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
              预设「{presetLabel}」 · 结果存入图库，原图保留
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
