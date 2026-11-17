import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { useLibrary } from '../lib/library'

type Background = 'transparent' | 'white' | 'custom'

type Props = {
  onClose: () => void
  onCreated: (id: string) => void
}

const SIZE_PRESETS = [
  { label: '微信 240', width: 240, height: 240 },
  { label: '方形 512', width: 512, height: 512 },
  { label: '大图 1024', width: 1024, height: 1024 }
]

const MIN_SIDE = 16
const MAX_SIDE = 2048

function clampSide(value: number): number {
  if (!Number.isFinite(value)) return 240
  return Math.max(MIN_SIDE, Math.min(MAX_SIDE, Math.round(value)))
}

function pngName(raw: string, width: number, height: number): string {
  const base =
    raw
      .trim()
      .replace(/\.(png|jpe?g|gif|webp)$/i, '')
      .slice(0, 60) || `新建表情_${width}x${height}`
  return `${base}.png`
}

export default function NewCanvasDialog({ onClose, onCreated }: Props) {
  const saveExport = useLibrary((state) => state.saveExport)
  const [widthInput, setWidthInput] = useState('240')
  const [heightInput, setHeightInput] = useState('240')
  const [background, setBackground] = useState<Background>('transparent')
  const [color, setColor] = useState('#f6d365')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [busy, onClose])

  const presetActive = (preset: (typeof SIZE_PRESETS)[number]) =>
    Number(widthInput) === preset.width && Number(heightInput) === preset.height

  async function create(): Promise<void> {
    if (busy) return

    const width = clampSide(Number.parseInt(widthInput, 10))
    const height = clampSide(Number.parseInt(heightInput, 10))
    setWidthInput(String(width))
    setHeightInput(String(height))
    setBusy(true)
    setError('')

    try {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('无法创建画布')

      if (background !== 'transparent') {
        ctx.fillStyle = background === 'white' ? '#ffffff' : color
        ctx.fillRect(0, 0, width, height)
      }

      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, 'image/png')
      })
      if (!blob) throw new Error('生成空白图片失败')

      const id = await saveExport(blob, pngName(name, width, height))
      onCreated(id)
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : '创建空白表情失败')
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
      <div className="settings-panel">
        <div className="settings-head">
          <div>
            <h2>新建空白表情</h2>
            <p>创建一张空白 PNG，存入图库并直接打开编辑器</p>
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
          <h5>画布尺寸</h5>
          <div className="new-canvas-chips">
            {SIZE_PRESETS.map((preset) => (
              <button
                key={preset.label}
                className={`new-canvas-chip ${presetActive(preset) ? 'active' : ''}`}
                type="button"
                onClick={() => {
                  setWidthInput(String(preset.width))
                  setHeightInput(String(preset.height))
                }}
                disabled={busy}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <div className="new-canvas-size">
            <label className="batch-field">
              宽
              <input
                type="number"
                min={MIN_SIDE}
                max={MAX_SIDE}
                value={widthInput}
                onChange={(event) => setWidthInput(event.target.value)}
                disabled={busy}
              />
            </label>
            <em>×</em>
            <label className="batch-field">
              高
              <input
                type="number"
                min={MIN_SIDE}
                max={MAX_SIDE}
                value={heightInput}
                onChange={(event) => setHeightInput(event.target.value)}
                disabled={busy}
              />
            </label>
            <em>px</em>
          </div>
          <p className="settings-note">16–2048 px。创建后仍可在编辑器里裁剪或调整比例。</p>
        </section>

        <section className="settings-section">
          <h5>背景</h5>
          <div className="new-canvas-chips">
            <button
              className={`new-canvas-chip ${background === 'transparent' ? 'active' : ''}`}
              type="button"
              onClick={() => setBackground('transparent')}
              disabled={busy}
            >
              透明
            </button>
            <button
              className={`new-canvas-chip ${background === 'white' ? 'active' : ''}`}
              type="button"
              onClick={() => setBackground('white')}
              disabled={busy}
            >
              白色
            </button>
            <button
              className={`new-canvas-chip ${background === 'custom' ? 'active' : ''}`}
              type="button"
              onClick={() => setBackground('custom')}
              disabled={busy}
            >
              自定义
            </button>
          </div>
          {background === 'custom' && (
            <label className="batch-field new-canvas-color">
              颜色
              <input
                type="color"
                value={color}
                onChange={(event) => setColor(event.target.value)}
                disabled={busy}
              />
            </label>
          )}
          <p className="settings-note">透明底适合做贴纸和表情；白色或纯色底适合直接画整张图。</p>
        </section>

        <section className="settings-section">
          <h5>名称</h5>
          <input
            className="batch-input new-canvas-name"
            value={name}
            maxLength={60}
            placeholder="留空则自动命名"
            onChange={(event) => setName(event.target.value)}
            disabled={busy}
          />
          <p className="settings-note">以 PNG 存入图库；创建后会直接打开编辑器。</p>
          {error && <p className="editor-error">{error}</p>}
        </section>

        <div className="new-canvas-actions">
          <button className="settings-btn" type="button" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button className="primary" type="button" onClick={() => void create()} disabled={busy}>
            {busy ? '创建中…' : '创建并编辑'}
          </button>
        </div>
      </div>
    </div>
  )
}
