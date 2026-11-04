import { useEffect, useMemo, useRef, useState } from 'react'
import { getOriginal } from '../lib/db'
import { useLibrary } from '../lib/library'
import type { Asset } from '../lib/types'

type PixelStudioProps = {
  asset: Asset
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
}

function currentTheme(): 'light' | 'dark' {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
}

function accentColor(): string {
  return getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
}

export default function PixelStudio({ asset, onClose, onSaved }: PixelStudioProps) {
  const saveExport = useLibrary((state) => state.saveExport)
  const notify = useLibrary((state) => state.notify)
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const payloadRef = useRef<HostImagePayload | null>(null)
  const readyRef = useRef(false)
  const sentRef = useRef(false)
  const savingRef = useRef(false)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')

  const frameSrc = useMemo(() => {
    const url = new URL('pixel-studio/index.html', window.location.href)
    url.searchParams.set('host', 'happyemoji')
    url.searchParams.set('theme', currentTheme())
    return url.toString()
  }, [])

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
        const stem = asset.name.replace(/\.([a-z0-9]+)$/i, '') || '像素表情'
        const name = `${stem.slice(0, 60)}_像素.png`
        const id = await saveExport(blob, name)
        notify('像素表情已保存到图库')
        onSaved(id)
      } catch (saveError) {
        notify(saveError instanceof Error ? saveError.message : '保存像素表情失败')
      } finally {
        savingRef.current = false
      }
    }

    function onMessage(event: MessageEvent): void {
      const iframe = iframeRef.current
      if (!iframe || event.source !== iframe.contentWindow) return
      const data = (event.data ?? {}) as HostSaveMessage
      if (data.type === 'pixel-studio:ready') {
        clearLoadTimer()
        readyRef.current = true
        setReady(true)
        sendTheme()
        sendImage()
      } else if (data.type === 'pixel-studio:save') {
        void saveFromHost(data)
      } else if (data.type === 'pixel-studio:close') {
        onClose()
      }
    }

    window.addEventListener('message', onMessage)
    loadTimer = window.setTimeout(() => {
      if (!disposed && !readyRef.current) {
        setError('像素工坊加载超时，请返回后重试')
      }
    }, 10000)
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
        className="pixel-studio-frame"
        src={frameSrc}
        title="像素工坊"
      />
      {!ready && !error && (
        <div className="pixel-studio-loading">
          <span>正在打开像素工坊…</span>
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
