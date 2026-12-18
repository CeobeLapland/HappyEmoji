import { useEffect, useState } from 'react'
import { ImageDown, ScanText, Sparkles, X } from 'lucide-react'
import { useLibrary } from '../lib/library'
import { platform } from '../platform'
import type { BatchMode } from '../lib/batch'
import PixelBatch, { PIXEL_PRESETS, type PixelPresetId } from './PixelBatch'

type Props = {
  ids: string[]
  onClose: () => void
  onDone: () => void
}

export default function BatchPanel({ ids, onClose, onDone }: Props) {
  const assets = useLibrary((state) => state.assets)
  const batchConvert = useLibrary((state) => state.batchConvert)
  const batchRename = useLibrary((state) => state.batchRename)
  const ocrAssets = useLibrary((state) => state.ocrAssets)
  const progress = useLibrary((state) => state.batchProgress)
  const ocrProgress = useLibrary((state) => state.ocrProgress)

  const [mode, setMode] = useState<BatchMode>('wechat')
  const [maxSide, setMaxSide] = useState('512')
  const [trashOriginal, setTrashOriginal] = useState(false)
  const [outlineColor, setOutlineColor] = useState('#ffffff')
  const [outlineWidth, setOutlineWidth] = useState(4)
  const [outlineTrim, setOutlineTrim] = useState(true)
  const [autoTag, setAutoTag] = useState(true)
  const [prefix, setPrefix] = useState('')
  const [suffix, setSuffix] = useState('')
  const [pixelPreset, setPixelPreset] = useState<PixelPresetId>('wechat240')
  const [pixelOpen, setPixelOpen] = useState(false)

  const selected = assets.filter((asset) => ids.includes(asset.id))
  const staticCount = selected.filter((asset) => asset.type === 'static').length
  const animatedCount = selected.length - staticCount
  const busy = progress !== null || ocrProgress !== null

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !progress && !ocrProgress) onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose, progress, ocrProgress])

  async function runConvert() {
    if (busy || selected.length === 0) return
    const side = Math.max(32, Math.min(2048, Number.parseInt(maxSide, 10) || 512))
    setMaxSide(String(side))
    await batchConvert(ids, {
      mode,
      maxSide: side,
      trashOriginal,
      outlineColor,
      outlineWidth: outlineWidth / 100,
      outlineTrim
    })
    onDone()
  }

  async function runOcr() {
    if (busy || selected.length === 0) return
    await ocrAssets(ids, { autoTag })
  }

  async function runRename() {
    if (busy) return
    if (!prefix.trim() && !suffix.trim()) return
    await batchRename(ids, prefix, suffix)
    setPrefix('')
    setSuffix('')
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
            <h2>批量处理</h2>
            <p>
              已选 {ids.length} 张 · 静图 {staticCount} 张
              {animatedCount > 0 ? ` · 动图 ${animatedCount} 张` : ''}
            </p>
          </div>
          <button
            className="icon-button"
            type="button"
            onClick={onClose}
            title="关闭批量处理"
            disabled={busy}
          >
            <X size={16} />
          </button>
        </div>

        <section className="settings-section">
          <h5>图片处理</h5>
          <div className="batch-mode-grid">
            <button
              className={mode === 'wechat' ? 'active' : ''}
              type="button"
              onClick={() => setMode('wechat')}
              disabled={busy}
            >
              <strong>微信表情</strong>
              <span>1:1 · 240×240 · 不超过 500KB</span>
            </button>
            <button
              className={mode === 'resize' ? 'active' : ''}
              type="button"
              onClick={() => setMode('resize')}
              disabled={busy}
            >
              <strong>缩放到最长边</strong>
              <span>保持比例，静图 PNG / 动图 GIF</span>
            </button>
            <button
              className={`${mode === 'outline' ? 'active' : ''} wide`}
              type="button"
              onClick={() => setMode('outline')}
              disabled={busy}
            >
              <strong>描边 / 裁透明边</strong>
              <span>按透明区域加白/黑/彩描边，裁掉透明边距</span>
            </button>
          </div>

          {mode === 'resize' && (
            <label className="batch-field">
              最长边
              <input
                type="number"
                min={32}
                max={2048}
                value={maxSide}
                onChange={(event) => setMaxSide(event.target.value)}
                disabled={busy}
              />
              px
            </label>
          )}

          {mode === 'outline' && (
            <>
              <div className="batch-swatches">
                {['#ffffff', '#000000', '#ffd43b', '#ff5a3c', '#3b82f6'].map(
                  (color) => (
                    <button
                      key={color}
                      className={`batch-swatch ${outlineColor === color ? 'active' : ''}`}
                      type="button"
                      style={{ background: color }}
                      onClick={() => setOutlineColor(color)}
                      title={color}
                      disabled={busy}
                    />
                  )
                )}
                <input
                  className="batch-color"
                  type="color"
                  value={outlineColor}
                  onChange={(event) => setOutlineColor(event.target.value)}
                  disabled={busy}
                  title="自定义描边颜色"
                />
              </div>
              <label className="batch-field">
                描边宽度
                <input
                  type="range"
                  min={1}
                  max={15}
                  step={1}
                  value={outlineWidth}
                  onChange={(event) =>
                    setOutlineWidth(Number(event.target.value) || 1)
                  }
                  disabled={busy}
                />
                {outlineWidth}%
              </label>
              <label className="batch-check">
                <input
                  type="checkbox"
                  checked={outlineTrim}
                  onChange={(event) => setOutlineTrim(event.target.checked)}
                  disabled={busy}
                />
                同时裁掉透明边
              </label>
            </>
          )}

          <label className="batch-check">
            <input
              type="checkbox"
              checked={trashOriginal}
              onChange={(event) => setTrashOriginal(event.target.checked)}
              disabled={busy}
            />
            处理完成后把原图移入回收站
          </label>

          <button
            className="batch-convert"
            type="button"
            onClick={() => void runConvert()}
            disabled={busy || selected.length === 0}
          >
            <ImageDown size={14} />
            {progress
              ? `处理中… ${progress.done}/${progress.total}`
              : `开始转换 ${selected.length} 张`}
          </button>
          <p className="settings-note">
            {mode === 'outline'
              ? '描边按透明区域向外扩展，保留透明背景；动图逐帧处理并共用同一裁剪框，避免画面抖动。每次处理生成新表情包，原图默认保留。'
              : `每次处理生成新表情包，原图默认保留；静图输出 PNG，动图按 GIF 重新编码。微信规格超
            500KB 时静图自动转 JPEG（透明背景会丢），动图会自动降色或降帧；动图受帧数与像素上限限制。`}
          </p>
        </section>

        {platform.runtime === 'desktop' && (
          <section className="settings-section">
            <h5>像素表情</h5>
            <label className="batch-field">
              预设
              <select
                className="batch-select"
                value={pixelPreset}
                onChange={(event) => setPixelPreset(event.target.value as PixelPresetId)}
                disabled={busy}
              >
                {PIXEL_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label} · {preset.hint}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="batch-convert"
              type="button"
              onClick={() => setPixelOpen(true)}
              disabled={busy || selected.length === 0}
            >
              <Sparkles size={14} />
              像素化选中 {selected.length} 张
            </button>
            <p className="settings-note">
              静图按预设生成 PNG；动图逐帧像素化后合成 GIF。结果存入图库，原图保留；动图耗时较长。
            </p>
          </section>
        )}

        {platform.capabilities.ocr && (
          <section className="settings-section">
            <h5>识别文字</h5>
            <label className="batch-check">
              <input
                type="checkbox"
                checked={autoTag}
                onChange={(event) => setAutoTag(event.target.checked)}
                disabled={busy}
              />
              把识别到的短词自动加入标签
            </label>
            <button
              className="batch-convert"
              type="button"
              onClick={() => void runOcr()}
              disabled={busy || selected.length === 0}
            >
              <ScanText size={14} />
              {ocrProgress
                ? `识别中… ${ocrProgress.done}/${ocrProgress.total}`
                : `识别选中 ${selected.length} 张`}
            </button>
            <p className="settings-note">
              在电脑本地识别，不联网；动图只识别第一帧。结果写进可搜索的「识别文字」，不会改动原图。
            </p>
          </section>
        )}

        <section className="settings-section">
          <h5>批量重命名</h5>
          <div className="batch-rename-row">
            <input
              className="batch-input"
              value={prefix}
              onChange={(event) => setPrefix(event.target.value)}
              placeholder="前缀"
              disabled={busy}
            />
            <input
              className="batch-input"
              value={suffix}
              onChange={(event) => setSuffix(event.target.value)}
              placeholder="后缀"
              disabled={busy}
            />
            <button
              className="settings-btn"
              type="button"
              onClick={() => void runRename()}
              disabled={busy || (!prefix.trim() && !suffix.trim())}
            >
              应用
            </button>
          </div>
          <p className="settings-note">在原名前后直接追加，不改动原图、标签和合集。</p>
        </section>
      </div>

      {pixelOpen && (
        <PixelBatch
          ids={ids}
          preset={pixelPreset}
          onClose={() => setPixelOpen(false)}
        />
      )}
    </div>
  )
}
