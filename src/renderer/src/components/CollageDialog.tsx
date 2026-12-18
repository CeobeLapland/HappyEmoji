import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, LayoutGrid, X } from 'lucide-react'
import { collageLayout, coverSourceRect, MAX_STRIP_ITEMS } from '../lib/collage'
import { getOriginal } from '../lib/db'
import { useLibrary } from '../lib/library'
import type { Asset } from '../lib/types'
import { Thumb } from './AssetGrid'

type Props = {
  ids: string[]
  onClose: () => void
  onCreated: (id: string) => void
}

type CollageMode = 'grid' | 'strip'

const GRID_OPTIONS = [2, 3, 4, 5]
const SIZE_OPTIONS = [720, 1080, 1440]
const GRID_PREVIEW_SIZE = 240
const STRIP_PREVIEW_SIZE = 200

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2))
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + width - r, y)
  ctx.arcTo(x + width, y, x + width, y + r, r)
  ctx.lineTo(x + width, y + height - r)
  ctx.arcTo(x + width, y + height, x + width - r, y + height, r)
  ctx.lineTo(x + r, y + height)
  ctx.arcTo(x, y + height, x, y + height - r, r)
  ctx.lineTo(x, y + r)
  ctx.arcTo(x, y, x + r, y, r)
  ctx.closePath()
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('拼图生成失败'))),
      'image/png'
    )
  })
}

export default function CollageDialog({ ids, onClose, onCreated }: Props) {
  const assets = useLibrary((state) => state.assets)
  const saveExport = useLibrary((state) => state.saveExport)
  const notify = useLibrary((state) => state.notify)

  const [order, setOrder] = useState<Asset[]>(() =>
    ids
      .map((id) => assets.find((asset) => asset.id === id))
      .filter((asset): asset is Asset => Boolean(asset))
  )
  const [mode, setMode] = useState<CollageMode>('grid')
  const [grid, setGrid] = useState(3)
  const [outputSize, setOutputSize] = useState(1080)
  const [gapInput, setGapInput] = useState('12')
  const [radiusInput, setRadiusInput] = useState('12')
  const [background, setBackground] = useState<string | null>('#ffffff')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null)

  const gap = Math.max(0, Math.min(64, Math.round(Number(gapInput) || 0)))
  const radius = Math.max(0, Math.min(256, Math.round(Number(radiusInput) || 0)))
  const isStrip = mode === 'strip'
  const gridCapacity = grid * grid
  const usedCount = isStrip
    ? Math.min(order.length, MAX_STRIP_ITEMS)
    : Math.min(order.length, gridCapacity)
  const used = order.slice(0, usedCount)
  const hidden = Math.max(0, order.length - usedCount)

  const layout = useMemo(
    () =>
      isStrip
        ? collageLayout(outputSize, 1, Math.max(1, usedCount), gap)
        : collageLayout(outputSize, grid, grid, gap),
    [isStrip, outputSize, grid, gap, usedCount]
  )

  const previewWidth = isStrip ? STRIP_PREVIEW_SIZE : GRID_PREVIEW_SIZE
  const previewGap = (gap * previewWidth) / outputSize
  const previewRadius = (radius * previewWidth) / outputSize
  const previewCells: Array<{ asset: Asset | null; index: number }> = isStrip
    ? used.map((asset, index) => ({ asset, index }))
    : Array.from({ length: gridCapacity }, (_, index) => ({
        asset: used[index] ?? null,
        index
      }))

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [busy, onClose])

  function reorder(from: number, to: number): void {
    if (from === to || from < 0 || to < 0) return
    setOrder((prev) => {
      if (from >= prev.length || to >= prev.length) return prev
      const next = [...prev]
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)
      return next
    })
  }

  function moveBy(index: number, delta: number): void {
    const target = index + delta
    if (target < 0 || target >= order.length) return
    setOrder((prev) => {
      if (index >= prev.length || target >= prev.length) return prev
      const next = [...prev]
      const current = next[index]
      next[index] = next[target]
      next[target] = current
      return next
    })
  }

  async function create(): Promise<void> {
    if (busy) return
    if (used.length === 0) {
      setError('至少选择 1 张图片')
      return
    }

    setBusy(true)
    setError('')

    try {
      const finalLayout = isStrip
        ? collageLayout(outputSize, 1, used.length, gap)
        : collageLayout(outputSize, grid, grid, gap)
      const canvas = document.createElement('canvas')
      canvas.width = finalLayout.width
      canvas.height = finalLayout.height
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('无法创建拼图画布')
      ctx.imageSmoothingQuality = 'high'

      if (background) {
        ctx.fillStyle = background
        ctx.fillRect(0, 0, finalLayout.width, finalLayout.height)
      }

      for (let index = 0; index < used.length; index += 1) {
        const asset = used[index]
        const original = await getOriginal(asset.id)
        if (!original) throw new Error(`找不到「${asset.name}」的原图`)
        const bitmap = await createImageBitmap(original)

        try {
          const cell = finalLayout.cells[index]
          const crop = coverSourceRect(bitmap.width, bitmap.height, cell.size)
          ctx.save()
          roundedRectPath(ctx, cell.x, cell.y, cell.size, cell.size, radius)
          ctx.clip()
          ctx.drawImage(
            bitmap,
            crop.x,
            crop.y,
            crop.w,
            crop.h,
            cell.x,
            cell.y,
            cell.size,
            cell.size
          )
          ctx.restore()
        } finally {
          bitmap.close()
        }
      }

      const blob = await canvasToBlob(canvas)
      const stem =
        order[0].name.replace(/\.([a-z0-9]+)$/i, '').slice(0, 36) || '表情'
      const fileName = isStrip
        ? `${stem}_长图_${finalLayout.width}x${finalLayout.height}.png`
        : `${stem}_拼图_${grid}x${grid}_${outputSize}.png`
      const id = await saveExport(blob, fileName)
      notify(
        isStrip
          ? `已生成 ${used.length} 张竖排长图`
          : `已生成 ${grid}×${grid} 拼图`
      )
      onCreated(id)
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : '生成拼图失败')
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
      <div className="settings-panel collage-panel">
        <div className="settings-head">
          <div>
            <h2>拼图 / 九宫格</h2>
            <p>
              已选 {order.length} 张 ·{' '}
              {isStrip
                ? `竖排长图 ${usedCount} 张`
                : `${grid}×${grid} 使用前 ${usedCount} 张`}
            </p>
          </div>
          <button
            className="icon-button"
            type="button"
            onClick={onClose}
            disabled={busy}
            title="关闭拼图"
          >
            <X size={16} />
          </button>
        </div>

        <section className="settings-section">
          <h5>预览</h5>
          <div className={`collage-preview-wrap ${isStrip ? 'strip' : ''}`}>
            <div className={`collage-preview-scroll ${isStrip ? 'strip' : ''}`}>
              <div
                className={`collage-preview ${background ? '' : 'transparent'} ${
                  isStrip ? 'strip' : ''
                }`}
                style={{
                  background: background ?? undefined,
                  padding: previewGap,
                  gap: previewGap,
                  width: previewWidth,
                  gridTemplateColumns: `repeat(${isStrip ? 1 : grid}, minmax(0, 1fr))`,
                  gridTemplateRows: isStrip
                    ? undefined
                    : `repeat(${grid}, minmax(0, 1fr))`
                }}
              >
                {previewCells.map(({ asset, index }) => (
                  <div
                    className={`collage-cell ${
                      dragIndex === index ? 'dragging' : ''
                    } ${dragOverIndex === index ? 'drag-over' : ''}`}
                    key={asset?.id ?? `empty-${index}`}
                    style={{ borderRadius: previewRadius }}
                    draggable={Boolean(asset) && !busy}
                    title={asset ? '拖动调整顺序' : undefined}
                    onDragStart={(event) => {
                      if (!asset || busy) {
                        event.preventDefault()
                        return
                      }
                      setDragIndex(index)
                      event.dataTransfer.effectAllowed = 'move'
                      event.dataTransfer.setData('text/plain', String(index))
                    }}
                    onDragOver={(event) => {
                      if (dragIndex === null || !asset) return
                      event.preventDefault()
                      event.dataTransfer.dropEffect = 'move'
                      if (dragOverIndex !== index) setDragOverIndex(index)
                    }}
                    onDragLeave={() => {
                      if (dragOverIndex === index) setDragOverIndex(null)
                    }}
                    onDrop={(event) => {
                      event.preventDefault()
                      const from = Number.parseInt(
                        event.dataTransfer.getData('text/plain'),
                        10
                      )
                      setDragOverIndex(null)
                      setDragIndex(null)
                      if (Number.isInteger(from) && from !== index) {
                        reorder(from, index)
                      }
                    }}
                    onDragEnd={() => {
                      setDragIndex(null)
                      setDragOverIndex(null)
                    }}
                  >
                    {asset ? (
                      <Thumb id={asset.id} />
                    ) : (
                      <span className="collage-cell-empty" />
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
          <p className="settings-note">
            {isStrip
              ? '按顺序纵向拼接，每格为 1:1 方形；外层留白与格间间隔相同，可在预览区上下滚动查看整张长图。'
              : '每格按 cover 居中裁切；外层留白与格间间隔相同。拖动预览格子可调整顺序。'}
          </p>
        </section>

        <section className="settings-section">
          <h5>版式</h5>
          <div className="new-canvas-chips">
            <button
              className={`new-canvas-chip ${mode === 'grid' ? 'active' : ''}`}
              type="button"
              onClick={() => setMode('grid')}
              disabled={busy}
            >
              方形网格
            </button>
            <button
              className={`new-canvas-chip ${mode === 'strip' ? 'active' : ''}`}
              type="button"
              onClick={() => setMode('strip')}
              disabled={busy}
            >
              竖排长图
            </button>
          </div>

          {isStrip ? (
            <p className="settings-note">
              1 列纵向排列，最多使用前 {MAX_STRIP_ITEMS} 张；输出宽度按下方尺寸，高度随张数自动计算。
            </p>
          ) : (
            <>
              <div className="new-canvas-chips collage-grid-chips">
                {GRID_OPTIONS.map((option) => (
                  <button
                    key={option}
                    className={`new-canvas-chip ${grid === option ? 'active' : ''}`}
                    type="button"
                    onClick={() => setGrid(option)}
                    disabled={busy}
                  >
                    {option}×{option}
                  </button>
                ))}
              </div>
              {hidden > 0 && (
                <p className="settings-note">
                  超出 {gridCapacity} 格的 {hidden} 张不会放进拼图，可换更大的网格，或在下方顺序列表调换。
                </p>
              )}
              <p className="settings-note">
                图片按选择顺序从左到右、从上到下排列；不足 {gridCapacity} 张时剩余格子留空。
              </p>
            </>
          )}
          {isStrip && hidden > 0 && (
            <p className="settings-note">
              长图最多使用 {MAX_STRIP_ITEMS} 张，后面的 {hidden} 张不参与，可在下方顺序列表调换。
            </p>
          )}
        </section>

        <section className="settings-section">
          <h5>输出</h5>
          <div className="new-canvas-chips">
            {SIZE_OPTIONS.map((size) => (
              <button
                key={size}
                className={`new-canvas-chip ${outputSize === size ? 'active' : ''}`}
                type="button"
                onClick={() => setOutputSize(size)}
                disabled={busy}
              >
                {size}px
              </button>
            ))}
          </div>

          <div className="collage-fields">
            <label className="batch-field">
              间隔
              <input
                type="number"
                min={0}
                max={64}
                value={gapInput}
                onChange={(event) => setGapInput(event.target.value)}
                disabled={busy}
              />
              px
            </label>
            <label className="batch-field">
              圆角
              <input
                type="number"
                min={0}
                max={256}
                value={radiusInput}
                onChange={(event) => setRadiusInput(event.target.value)}
                disabled={busy}
              />
              px
            </label>
          </div>

          <div className="collage-background">
            <span>底色</span>
            <button
              className={`new-canvas-chip ${background === null ? 'active' : ''}`}
              type="button"
              onClick={() => setBackground(null)}
              disabled={busy}
            >
              透明
            </button>
            <button
              className={`new-canvas-chip ${background === '#ffffff' ? 'active' : ''}`}
              type="button"
              onClick={() => setBackground('#ffffff')}
              disabled={busy}
            >
              白
            </button>
            <button
              className={`new-canvas-chip ${background === '#000000' ? 'active' : ''}`}
              type="button"
              onClick={() => setBackground('#000000')}
              disabled={busy}
            >
              黑
            </button>
            <input
              className="batch-color"
              type="color"
              value={background ?? '#ffffff'}
              onChange={(event) => setBackground(event.target.value)}
              disabled={busy}
              title="自定义底色"
            />
          </div>

          <p className="settings-note">
            输出 {layout.width}×{layout.height} PNG；图片作为新表情入库，原图保留。
          </p>
          {error && <p className="editor-error">{error}</p>}
        </section>

        {order.length > 1 && (
          <section className="settings-section">
            <h5>图片顺序</h5>
            <p className="settings-note">
              拖动上方预览格子，或用列表右侧按钮上下调整；序号即拼接顺序。
            </p>
            <div className="gif-maker-list">
              {order.map((asset, index) => (
                <div className="gif-maker-row" key={asset.id}>
                  <span className="gif-maker-index">{index + 1}</span>
                  <span className="gif-maker-thumb">
                    <Thumb id={asset.id} />
                  </span>
                  <span className="gif-maker-name" title={asset.name}>
                    {asset.name}
                    {index >= usedCount && <small>不参与当前拼图</small>}
                  </span>
                  <span className="gif-maker-row-actions">
                    <button
                      className="icon-button"
                      type="button"
                      onClick={() => moveBy(index, -1)}
                      disabled={busy || index === 0}
                      title="上移一张"
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      className="icon-button"
                      type="button"
                      onClick={() => moveBy(index, 1)}
                      disabled={busy || index === order.length - 1}
                      title="下移一张"
                    >
                      <ArrowDown size={13} />
                    </button>
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        <div className="new-canvas-actions">
          <button className="settings-btn" type="button" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button
            className="primary"
            type="button"
            onClick={() => void create()}
            disabled={busy || used.length === 0}
          >
            <LayoutGrid size={14} />
            {busy
              ? '生成中…'
              : isStrip
                ? `生成竖排长图（${usedCount} 张）`
                : `生成 ${grid}×${grid} 拼图`}
          </button>
        </div>
      </div>
    </div>
  )
}
