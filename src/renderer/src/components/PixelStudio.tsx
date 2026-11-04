import { useEffect, useMemo, useRef, useState } from 'react'
import {
  deletePixelDraft,
  getOriginal,
  getPixelDraft,
  savePixelDraft,
  type PixelDraft
} from '../lib/db'
import { useLibrary } from '../lib/library'
import type { Asset } from '../lib/types'

type PixelStudioProps = {
  asset: Asset
  quick?: boolean
  animated?: boolean
  onClose: () => void
  onSaved: (id: string) => void
}

type HostImagePayload = {
  name: string
  mime: string
  bytes: ArrayBuffer
}

type HostSaveMessage = {
  type?: string
  name?: string
  mime?: string
  bytes?: ArrayBuffer
  message?: string
  text?: string
  savedAt?: number
  editedCount?: number
}

function currentTheme(): 'light' | 'dark' {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
}

function accentColor(): string {
  return getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
}

export default function PixelStudio({
  asset,
  quick = false,
  animated = false,
  onClose,
  onSaved
}: PixelStudioProps) {
  const saveExport = useLibrary((state) => state.saveExport)
  const notify = useLibrary((state) => state.notify)
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const payloadRef = useRef<HostImagePayload | null>(null)
  const readyRef = useRef(false)
  const sentRef = useRef(false)
  const savingRef = useRef(false)
  const finishedRef = useRef(false)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [draftPrompt, setDraftPrompt] = useState<PixelDraft | null>(null)

  const frameSrc = useMemo(() => {
    const url = new URL('pixel-studio/index.html', window.location.href)
    url.searchParams.set('host', 'happyemoji')
    url.searchParams.set('theme', currentTheme())
    if (quick) url.searchParams.set('quick', '1')
    if (animated) url.searchParams.set('animated', '1')
    return url.toString()
  }, [quick, animated])

  useEffect(() => {
    if (quick || animated) return
    let disposed = false
    void getPixelDraft(asset.id)
      .then((draft) => {
        if (!disposed && draft && draft.text) setDraftPrompt(draft)
      })
      .catch(() => {})
    return () => {
      disposed = true
    }
  }, [asset.id, quick, animated])

  function restoreDraft(): void {
    const text = draftPrompt?.text
    if (!text) return
    iframeRef.current?.contentWindow?.postMessage({ type: 'happyemoji:draft', text }, '*')
    setDraftPrompt(null)
  }

  function discardDraft(): void {
    void deletePixelDraft(asset.id).catch(() => {})
    setDraftPrompt(null)
  }

  useEffect(() => {
    let disposed = false
    let loadTimer = 0

    function clearLoadTimer(): void {
      if (loadTimer) {
        window.clearTimeout(loadTimer)
        loadTimer = 0
      }
    }

    async function prepareImage(): Promise<void> {
      try {
        const blob = await getOriginal(asset.id)
        if (disposed) return
        if (!blob) {
          setError('找不到这张表情的原图，无法进入像素工坊')
          return
        }
        const bytes = new Uint8Array(await blob.arrayBuffer())
        if (disposed) return
        payloadRef.current = {
          name: asset.name,
          mime: blob.type || 'image/png',
          bytes: bytes.buffer as ArrayBuffer
        }
        sendImage()
      } catch (loadError) {
        if (disposed) return
        setError(loadError instanceof Error ? loadError.message : '读取原图失败')
      }
    }

    function sendImage(): void {
      const win = iframeRef.current?.contentWindow
      const payload = payloadRef.current
      if (!win || !readyRef.current || !payload || sentRef.current) return
      sentRef.current = true
      win.postMessage({ type: 'happyemoji:image', ...payload }, '*', [payload.bytes])
    }

    function sendTheme(): void {
      iframeRef.current?.contentWindow?.postMessage(
        { type: 'happyemoji:theme', theme: currentTheme(), accent: accentColor() },
        '*'
      )
    }

    async function saveFromHost(data: HostSaveMessage): Promise<void> {
      if (savingRef.current || !data.bytes) return
      savingRef.current = true
      try {
        const blob = new Blob([data.bytes], {
          type: data.mime && data.mime.startsWith('image/') ? data.mime : 'image/png'
        })
        const isGif = data.mime === 'image/gif'
        const stem = asset.name.replace(/\.([a-z0-9]+)$/i, '') || '像素表情'
        const name = `${stem.slice(0, 60)}${isGif ? '_像素动图' : '_像素'}.${isGif ? 'gif' : 'png'}`
        const id = await saveExport(blob, name)
        if (!quick) void deletePixelDraft(asset.id).catch(() => {})
        notify(
          isGif ? '已生成像素动图' : quick ? '已生成像素表情' : '像素表情已保存到图库'
        )
        onSaved(id)
      } catch (saveError) {
        const message = saveError instanceof Error ? saveError.message : '保存像素表情失败'
        notify(message)
        setError(message)
      } finally {
        savingRef.current = false
      }
    }

    function onMessage(event: MessageEvent): void {
      const iframe = iframeRef.current
      if (!iframe || event.source !== iframe.contentWindow) return
      const data = (event.data ?? {}) as HostSaveMessage
      if (data.type === 'pixel-studio:ready') {
        if (!quick) clearLoadTimer()
        readyRef.current = true
        setReady(true)
        sendTheme()
        sendImage()
      } else if (data.type === 'pixel-studio:save') {
        finishedRef.current = true
        clearLoadTimer()
        void saveFromHost(data)
      } else if (data.type === 'pixel-studio:draft') {
        const text = data.text
        if (typeof text !== 'string' || text === '') return
        void savePixelDraft(asset.id, text)
          .then(() => notify('像素草稿已保存，下次打开可继续修改'))
          .catch(() => notify('像素草稿保存失败'))
      } else if (data.type === 'pixel-studio:error') {
        finishedRef.current = true
        clearLoadTimer()
        setError(data.message?.trim() || '像素化失败，请重试')
      } else if (data.type === 'pixel-studio:close') {
        finishedRef.current = true
        clearLoadTimer()
        onClose()
      }
    }

    window.addEventListener('message', onMessage)
    loadTimer = window.setTimeout(() => {
      if (disposed) return
      if (quick) {
        if (!finishedRef.current) {
          setError(animated ? '动图像素化超时，请返回后重试' : '像素化超时，请返回后重试')
        }
      } else if (!readyRef.current) {
        setError('像素工坊加载超时，请返回后重试')
      }
    }, quick ? (animated ? 60000 : 20000) : 15000)
    void prepareImage()

    return () => {
      disposed = true
      clearLoadTimer()
      window.removeEventListener('message', onMessage)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asset.id])

  return (
    <div className="pixel-studio-overlay">
      <iframe
        ref={iframeRef}
        className={quick ? 'pixel-studio-frame pixel-studio-frame--quiet' : 'pixel-studio-frame'}
        src={frameSrc}
        title="像素工坊"
      />
      {!error && (quick || !ready) && (
        <div className="pixel-studio-loading">
          <span>
            {animated
              ? '正在逐帧像素化…'
              : quick
                ? '正在生成像素表情…'
                : '正在打开像素工坊…'}
          </span>
        </div>
      )}
      {ready && !error && draftPrompt && (
        <div className="pixel-studio-loading">
          <div className="pixel-studio-draft">
            <h4>发现上次未完成的像素草稿</h4>
            <p>
              保存于 {new Date(draftPrompt.updatedAt).toLocaleString('zh-CN')}。
              要接着上次的像素修改，还是从原图重新开始？
            </p>
            <div className="pixel-studio-draft-actions">
              <button className="profile-btn" type="button" onClick={discardDraft}>
                从头开始
              </button>
              <button className="profile-btn primary" type="button" onClick={restoreDraft}>
                恢复草稿
              </button>
            </div>
          </div>
        </div>
      )}
      {error && (
        <div className="pixel-studio-loading">
          <div className="pixel-studio-error">
            <p>{error}</p>
            <button className="profile-btn primary" type="button" onClick={onClose}>
              返回图库
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
