import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Film, X } from 'lucide-react'
import { isMobile } from '../platform'
import { getOriginal } from '../lib/db'
import { encodeGif, type GifFrame } from '../lib/gif'
import { useLibrary } from '../lib/library'
import type { Asset } from '../lib/types'
import { Thumb } from './AssetGrid'

type Props = {
  ids: string[]
  onClose: () => void
  onCreated: (id: string) => void
}

type CanvasMode = 'first' | '240' | '512'
type Background = 'transparent' | 'white' | 'black'

const MAX_FRAMES = isMobile ? 30 : 60
const MAX_SIDE = 1024

const DURATION_PRESETS = [100, 200, 300, 500, 1000]

const CANVAS_MODES: Array<{ id: CanvasMode; label: string; hint: string }> = [
  { id: 'first', label: '跟随第一张', hint: '保持首帧比例，最长边最多 1024' },
  { id: '240', label: '240×240', hint: '微信表情方形画布' },
  { id: '512', label: '512×512', hint: '更清晰的方形画布' }
]

function drawFrame(
  bitmap: ImageBitmap,
  width: number,
  height: number,
  background: Background
): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建动图画布')

  if (background !== 'transparent') {
    ctx.fillStyle = background === 'white' ? '#ffffff' : '#000000'
    ctx.fillRect(0, 0, width, height)
  }

  const scale = Math.min(width / bitmap.width, height / bitmap.height)
  const drawWidth = Math.max(1, Math.round(bitmap.width * scale))
  const drawHeight = Math.max(1, Math.round(bitmap.height * scale))
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(
    bitmap,
    Math.round((width - drawWidth) / 2),
    Math.round((height - drawHeight) / 2),
    drawWidth,
    drawHeight
  )
  return canvas
}

function outputSize(mode: CanvasMode, first: Asset | undefined): { width: number; height: number } {
  if (mode === '240') return { width: 240, height: 240 }
  if (mode === '512') return { width: 512, height: 512 }

  const width = first?.width ?? 240
  const height = first?.height ?? 240
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale))
  }
}

export default function GifMakerDialog({ ids, onClose, onCreated }: Props) {
  const assets = useLibrary((state) => state.assets)
  const saveExport = useLibrary((state) => state.saveExport)
  const notify = useLibrary((state) => state.notify)

  const initialFrames = useMemo(
    () =>
      ids
        .map((id) => assets.find((asset) => asset.id === id))
        .filter((asset): asset is Asset => Boolean(asset)),
    // 打开时按选择顺序取一次快照，之后由本地列表负责排序
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  )
  const [frames, setFrames] = useState<Asset[]>(initialFrames)
  const [canvasMode, setCanvasMode] = useState<CanvasMode>('first')
  const [durationInput, setDurationInput] = useState('200')
  const [background, setBackground] = useState<Background>('transparent')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [busy, onClose])

  const size = outputSize(canvasMode, frames[0])
  const duration = Math.max(
    40,
    Math.min(2000, Math.round(Number.parseInt(durationInput, 10) || 200))
  )

  function move(index: number, delta: number): void {
    setFrames((prev) => {
      const target = index + delta
      if (target < 0 || target >= prev.length) return prev
      const next = [...prev]
      const current = next[index]
      next[index] = next[target]
      next[target] = current
      return next
    })
  }

  function remove(index: number): void {
    setFrames((prev) => prev.filter((_, position) => position !== index))
  }

  async function create(): Promise<void> {
    if (busy) return
    if (frames.length < 2) {
      setError('至少选择 2 张图片才能制作动图')
      return
    }
    if (frames.length > MAX_FRAMES) {
      setError(`最多 ${MAX_FRAMES} 帧，请先移除多余的帧`)
      return
    }

    setBusy(true)
    setError('')

    try {
      const gifFrames: GifFrame[] = []
      for (const asset of frames) {
        const original = await getOriginal(asset.id)
        if (!original) throw new Error(`找不到「${asset.name}」的原图`)
        const bitmap = await createImageBitmap(original)
        try {
          gifFrames.push({
            canvas: drawFrame(bitmap, size.width, size.height, background),
            delay: duration
          })
        } finally {
          bitmap.close()
        }
      }

      const blob = await encodeGif(gifFrames)
      const stem = frames[0].name.replace(/\.([a-z0-9]+)$/i, '').slice(0, 40) || '自制动图'
      const id = await saveExport(
        blob,
        `${stem}_动图_${size.width}x${size.height}.gif`
      )
      notify(`已制作 ${frames.length} 帧动图`)
      onCreated(id)
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : '制作动图失败')
      setBusy(false)
    }
  }

  return (
    <div
      className="settings-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose()
      }}
    >
      <div className="settings-panel gif-maker-panel">
        <div className="settings-head">
          <div>
            <h2>制作动图</h2>
            <p>已选 {frames.length} 帧；动图作为一帧，只取第一帧</p>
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
          <h5>帧顺序</h5>
          <p className="settings-note">
            按当前选择顺序排列，可上下调整。至少 2 帧，最多 {MAX_FRAMES} 帧。
          </p>
          <div className="gif-maker-list">
            {frames.map((frame, index) => (
              <div className="gif-maker-row" key={frame.id}>
                <span className="gif-maker-index">{index + 1}</span>
                <span className="gif-maker-thumb">
                  <Thumb id={frame.id} />
                </span>
                <span className="gif-maker-name" title={frame.name}>
                  {frame.name}
                  {frame.type === 'animated' && <small>动图 · 取第一帧</small>}
                </span>
                <span className="gif-maker-row-actions">
                  <button
                    className="icon-button"
                    type="button"
                    onClick={() => move(index, -1)}
                    disabled={busy || index === 0}
                    title="上移一帧"
                  >
                    <ArrowUp size={13} />
                  </button>
                  <button
                    className="icon-button"
                    type="button"
                    onClick={() => move(index, 1)}
                    disabled={busy || index === frames.length - 1}
                    title="下移一帧"
                  >
                    <ArrowDown size={13} />
                  </button>
                  <button
                    className="icon-button"
                    type="button"
                    onClick={() => remove(index)}
                    disabled={busy}
                    title="移除这一帧"
                  >
                    <X size={13} />
                  </button>
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="settings-section">
          <h5>画布与播放</h5>
          <div className="new-canvas-chips">
            {CANVAS_MODES.map((mode) => (
              <button
                key={mode.id}
                className={`new-canvas-chip ${canvasMode === mode.id ? 'active' : ''}`}
                type="button"
                onClick={() => setCanvasMode(mode.id)}
                disabled={busy}
                title={mode.hint}
              >
                {mode.label}
              </button>
            ))}
          </div>
          <p className="settings-note">
            输出 {size.width}×{size.height}；每个图片会按比例居中放入画布。
          </p>

          <div className="gif-maker-inline">
            <label className="batch-field">
              每帧时长
              <input
                type="number"
                min={40}
                max={2000}
                step={10}
                value={durationInput}
                onChange={(event) => setDurationInput(event.target.value)}
                disabled={busy}
              />
              ms
            </label>
            <div className="new-canvas-chips">
              {DURATION_PRESETS.map((preset) => (
                <button
                  key={preset}
                  className={`new-canvas-chip ${duration === preset ? 'active' : ''}`}
                  type="button"
                  onClick={() => setDurationInput(String(preset))}
                  disabled={busy}
                >
                  {preset}ms
                </button>
              ))}
            </div>
          </div>

          <div className="new-canvas-chips gif-maker-background">
            <button
              className={`new-canvas-chip ${background === 'transparent' ? 'active' : ''}`}
              type="button"
              onClick={() => setBackground('transparent')}
              disabled={busy}
            >
              透明底
            </button>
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
          <p className="settings-note">
            总时长约 {((duration * frames.length) / 1000).toFixed(1)} 秒，循环播放。
          </p>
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
            disabled={busy || frames.length < 2}
          >
            <Film size={14} />
            {busy ? '制作中…' : `制作 ${frames.length} 帧动图`}
          </button>
        </div>
      </div>
    </div>
  )
}
