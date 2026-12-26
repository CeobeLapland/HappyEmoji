import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import { Film, Upload, X } from 'lucide-react'
import { isMobile } from '../platform'
import { encodeGif, type GifFrame } from '../lib/gif'
import { useLibrary } from '../lib/library'
import { extractMotionPhotoVideo, videoMimeForName } from '../lib/video'

type Props = {
  onClose: () => void
  onCreated: (id: string) => void
  embedded?: boolean
}

type VideoInfo = {
  name: string
  url: string
  duration: number
  width: number
  height: number
}

type SizeMode = 'follow' | '240' | '320'
type Background = 'white' | 'black'

const MAX_FRAMES = isMobile ? 30 : 60
const MAX_CANVAS_SIDE = 480
const FPS_OPTIONS = [5, 8, 10, 12]
const WECHAT_MAX_BYTES = 500 * 1024

function probeVideo(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video')
    video.preload = 'auto'
    video.muted = true
    video.playsInline = true
    video.src = url

    const cleanup = (): void => {
      video.onloadedmetadata = null
      video.onerror = null
    }
    video.onloadedmetadata = () => {
      cleanup()
      resolve(video)
    }
    video.onerror = () => {
      cleanup()
      reject(
        new Error('浏览器无法解码这个视频；Live Photo 请直接选 .mov，或换 MP4 / WebM')
      )
    }
  })
}

function seekVideo(video: HTMLVideoElement, time: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const onSeeked = (): void => {
      cleanup()
      resolve()
    }
    const onError = (): void => {
      cleanup()
      reject(new Error('视频抽帧失败，可能是编码不受支持'))
    }
    const cleanup = (): void => {
      video.removeEventListener('seeked', onSeeked)
      video.removeEventListener('error', onError)
    }
    video.addEventListener('seeked', onSeeked)
    video.addEventListener('error', onError)
    video.currentTime = Math.max(0, Math.min(time, video.duration - 0.01))
  })
}

export default function VideoGifDialog({ onClose, onCreated, embedded = false }: Props) {
  const saveExport = useLibrary((state) => state.saveExport)
  const notify = useLibrary((state) => state.notify)

  const [videoInfo, setVideoInfo] = useState<VideoInfo | null>(null)
  const [startInput, setStartInput] = useState('0')
  const [endInput, setEndInput] = useState('3')
  const [fps, setFps] = useState(10)
  const [sizeMode, setSizeMode] = useState<SizeMode>('follow')
  const [background, setBackground] = useState<Background>('white')
  const [wechat, setWechat] = useState(false)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')

  const inputRef = useRef<HTMLInputElement>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const previewUrlRef = useRef<string | null>(null)

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
      videoRef.current?.pause()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const duration = videoInfo?.duration ?? 0
  const start = Math.max(
    0,
    Math.min(parseFloat(startInput) || 0, Math.max(0, duration - 0.05))
  )
  const end = Math.max(
    start + 0.05,
    Math.min(parseFloat(endInput) || duration || 0, duration || 0)
  )
  const frameCount = Math.max(
    2,
    Math.min(MAX_FRAMES, Math.ceil(Math.max(0.05, end - start) * fps))
  )
  const step = (end - start) / frameCount
  const outputSize = (() => {
    if (!videoInfo) return { width: 240, height: 240 }
    if (sizeMode === '240') return { width: 240, height: 240 }
    if (sizeMode === '320') return { width: 320, height: 320 }
    const scale = Math.min(
      1,
      MAX_CANVAS_SIDE / Math.max(videoInfo.width, videoInfo.height)
    )
    return {
      width: Math.max(1, Math.round(videoInfo.width * scale)),
      height: Math.max(1, Math.round(videoInfo.height * scale))
    }
  })()

  async function handleFile(file: File): Promise<void> {
    if (busy) return
    setBusy(true)
    setError('')
    setProgress('正在读取视频…')
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const motionBytes = extractMotionPhotoVideo(bytes)
      const isJpeg = file.type === 'image/jpeg' || /\.jpe?g$/i.test(file.name)

      let videoBytes: Uint8Array
      let mime: string
      if (motionBytes) {
        videoBytes = motionBytes
        mime = 'video/mp4'
      } else if (isJpeg) {
        throw new Error('这张 JPEG 没有找到 Motion Photo 动态部分')
      } else {
        videoBytes = bytes
        mime = file.type.startsWith('video/')
          ? file.type
          : videoMimeForName(file.name) ?? 'video/mp4'
      }

      const blob = new Blob([new Uint8Array(videoBytes)], { type: mime })
      const url = URL.createObjectURL(blob)

      try {
        const video = await probeVideo(url)
        if (!Number.isFinite(video.duration) || video.duration <= 0) {
          throw new Error('视频时长读取失败')
        }

        videoRef.current?.pause()
        if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
        previewUrlRef.current = url
        videoRef.current = video
        setVideoInfo({
          name: file.name,
          url,
          duration: video.duration,
          width: video.videoWidth,
          height: video.videoHeight
        })
        setStartInput('0')
        setEndInput(String(Math.min(3, video.duration).toFixed(2)))
      } catch (probeError) {
        URL.revokeObjectURL(url)
        throw probeError
      }
    } catch (fileError) {
      setError(fileError instanceof Error ? fileError.message : '读取视频失败')
      setVideoInfo(null)
    } finally {
      setBusy(false)
      setProgress('')
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  function handleInput(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0]
    if (file) void handleFile(file)
  }

  function handleDrop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault()
    const file = event.dataTransfer.files?.[0]
    if (file) void handleFile(file)
  }

  async function create(): Promise<void> {
    const video = videoRef.current
    if (!video || !videoInfo || busy) return
    if (end - start < 0.1) {
      setError('截取区间太短，至少 0.1 秒')
      return
    }

    setBusy(true)
    setError('')
    setProgress('正在抽取视频帧…')

    try {
      const frames: GifFrame[] = []
      const delay = Math.max(20, Math.round(step * 1000))
      for (let index = 0; index < frameCount; index += 1) {
        setProgress(`正在抽取 ${index + 1}/${frameCount} 帧…`)
        const time = start + (index + 0.5) * step
        await seekVideo(video, time)

        const canvas = document.createElement('canvas')
        canvas.width = outputSize.width
        canvas.height = outputSize.height
        const context = canvas.getContext('2d')
        if (!context) throw new Error('无法创建动图画布')

        context.fillStyle = background === 'white' ? '#ffffff' : '#000000'
        context.fillRect(0, 0, canvas.width, canvas.height)
        const scale = Math.min(
          canvas.width / video.videoWidth,
          canvas.height / video.videoHeight
        )
        const width = Math.max(1, Math.round(video.videoWidth * scale))
        const height = Math.max(1, Math.round(video.videoHeight * scale))
        context.imageSmoothingQuality = 'high'
        context.drawImage(
          video,
          Math.round((canvas.width - width) / 2),
          Math.round((canvas.height - height) / 2),
          width,
          height
        )
        frames.push({ canvas, delay })
      }

      setProgress('正在编码 GIF…')
      const blob = await encodeGif(frames, wechat ? WECHAT_MAX_BYTES : undefined)
      const stem = videoInfo.name.replace(/\.[^.]+$/, '').slice(0, 40) || '视频动图'
      const id = await saveExport(
        blob,
        `${stem}_视频动图_${outputSize.width}x${outputSize.height}.gif`
      )
      notify(`已从视频生成 ${frames.length} 帧动图`)
      onCreated(id)
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : '视频转 GIF 失败')
      setBusy(false)
      setProgress('')
    }
  }

  return (
    <div
      className={embedded ? 'page-embed' : 'settings-overlay'}
      onMouseDown={
        embedded
          ? undefined
          : (event) => {
              if (event.target === event.currentTarget && !busy) onClose()
            }
      }
    >
      <div className="settings-panel video-gif-panel">
        <div className="settings-head">
          <div>
            <h2>视频转 GIF</h2>
            <p>支持 MP4 / WebM / MOV；Motion Photo JPEG 会自动取动态部分。</p>
          </div>
          <button
            className="icon-button"
            type="button"
            onClick={onClose}
            disabled={busy}
            title="关闭"
          >
            <X size={16} />
          </button>
        </div>

        <section className="settings-section">
          <h5>视频</h5>
          <div
            className="similar-drop"
            role="button"
            tabIndex={0}
            onClick={() => inputRef.current?.click()}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                inputRef.current?.click()
              }
            }}
            onDragOver={(event) => event.preventDefault()}
            onDrop={handleDrop}
          >
            {videoInfo ? (
              <>
                <Film size={24} />
                <strong>{videoInfo.name}</strong>
                <span>
                  {videoInfo.duration.toFixed(2)} 秒 · {videoInfo.width}×{videoInfo.height}
                  ；点击换一个
                </span>
              </>
            ) : (
              <>
                <Upload size={24} />
                <strong>选择视频，或拖到这里</strong>
                <span>MP4 / WebM / MOV；Android Motion Photo JPEG 也可以</span>
              </>
            )}
          </div>
          <input
            ref={inputRef}
            type="file"
            accept="video/*,image/jpeg"
            hidden
            onChange={handleInput}
          />

          {videoInfo && (
            <video
              className="video-gif-preview"
              src={videoInfo.url}
              controls
              muted
              playsInline
            />
          )}
        </section>

        <section className="settings-section">
          <h5>截取与输出</h5>
          <div className="gif-maker-inline">
            <label className="batch-field">
              开始
              <input
                type="number"
                min={0}
                max={Math.max(0, duration)}
                step={0.1}
                value={startInput}
                onChange={(event) => setStartInput(event.target.value)}
                disabled={busy || !videoInfo}
              />
              秒
            </label>
            <label className="batch-field">
              结束
              <input
                type="number"
                min={0}
                max={Math.max(0, duration)}
                step={0.1}
                value={endInput}
                onChange={(event) => setEndInput(event.target.value)}
                disabled={busy || !videoInfo}
              />
              秒
            </label>
          </div>

          <p className="settings-note">
            预计 {frameCount} 帧（上限 {MAX_FRAMES}），总时长约{' '}
            {((frameCount * step) || 0).toFixed(2)} 秒。
          </p>

          <div className="new-canvas-chips">
            {FPS_OPTIONS.map((option) => (
              <button
                key={option}
                className={`new-canvas-chip ${fps === option ? 'active' : ''}`}
                type="button"
                onClick={() => setFps(option)}
                disabled={busy}
              >
                {option} FPS
              </button>
            ))}
          </div>

          <div className="new-canvas-chips">
            <button
              className={`new-canvas-chip ${sizeMode === 'follow' ? 'active' : ''}`}
              type="button"
              onClick={() => setSizeMode('follow')}
              disabled={busy}
            >
              跟随视频
            </button>
            <button
              className={`new-canvas-chip ${sizeMode === '240' ? 'active' : ''}`}
              type="button"
              onClick={() => setSizeMode('240')}
              disabled={busy}
            >
              240×240
            </button>
            <button
              className={`new-canvas-chip ${sizeMode === '320' ? 'active' : ''}`}
              type="button"
              onClick={() => setSizeMode('320')}
              disabled={busy}
            >
              320×320
            </button>
          </div>

          <p className="settings-note">
            输出 {outputSize.width}×{outputSize.height}，视频按比例居中，空白处填底色。
          </p>

          <div className="new-canvas-chips gif-maker-background">
            <button
              className={`new-canvas-chip ${background === 'white' ? 'active' : ''}`}
              type="button"
              onClick={() => setBackground('white')}
              disabled={busy}
            >
              白底
            </button>
            <button
              className={`new-canvas-chip ${background === 'black' ? 'active' : ''}`}
              type="button"
              onClick={() => setBackground('black')}
              disabled={busy}
            >
              黑底
            </button>
          </div>

          <label className="video-gif-check">
            <input
              type="checkbox"
              checked={wechat}
              disabled={busy}
              onChange={(event) => setWechat(event.target.checked)}
            />
            压到 500KB 以内（微信表情）
          </label>

          {progress && <p className="settings-note">{progress}</p>}
          {error && <p className="editor-error">{error}</p>}
        </section>

        <div className="new-canvas-actions">
          <button className="settings-btn" type="button" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button
            className="primary"
            type="button"
            onClick={() => void create()}
            disabled={busy || !videoInfo}
          >
            <Film size={14} />
            {busy ? progress || '处理中…' : `生成 ${frameCount} 帧 GIF`}
          </button>
        </div>
      </div>
    </div>
  )
}
