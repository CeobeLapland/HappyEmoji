import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode
} from 'react'
import { Star } from 'lucide-react'
import { getThumb } from '../lib/db'
import { GRID_GAP, type GridLayoutMode } from '../lib/grid'
import type { Asset } from '../lib/types'

const OVERSCAN_ROWS = 2
const THUMB_CACHE_LIMIT = 240
const TILE_MIN_WIDTH = 200
const TILE_ITEM_HEIGHT = 64

const thumbCache = new Map<string, string>()

function touchThumb(id: string): string | undefined {
  const url = thumbCache.get(id)
  if (!url) return undefined
  thumbCache.delete(id)
  thumbCache.set(id, url)
  return url
}

function rememberThumb(id: string, url: string): void {
  thumbCache.set(id, url)
  while (thumbCache.size > THUMB_CACHE_LIMIT) {
    const oldestKey = thumbCache.keys().next().value
    if (oldestKey === undefined) break
    const stale = thumbCache.get(oldestKey)
    thumbCache.delete(oldestKey)
    if (stale) URL.revokeObjectURL(stale)
  }
}

export function Thumb({ id }: { id: string }) {
  const [url, setUrl] = useState<string | null>(() => touchThumb(id) ?? null)

  useEffect(() => {
    const cached = touchThumb(id)
    if (cached) {
      setUrl(cached)
      return
    }

    let disposed = false

    void getThumb(id).then((blob) => {
      if (disposed || !blob) return
      const existing = touchThumb(id)
      if (existing) {
        setUrl(existing)
        return
      }
      const objectUrl = URL.createObjectURL(blob)
      rememberThumb(id, objectUrl)
      setUrl(objectUrl)
    })

    return () => {
      disposed = true
    }
  }, [id])

  return url ? (
    <img className="thumb" src={url} alt="" draggable={false} />
  ) : (
    <span className="thumb-empty" />
  )
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function formatLabel(format: string): string {
  const labels: Record<string, string> = {
    png: 'PNG',
    jpg: 'JPG',
    jpeg: 'JPG',
    gif: 'GIF',
    webp: 'WEBP'
  }
  return labels[format] ?? format.toUpperCase()
}

type AssetGridProps = {
  assets: Asset[]
  tileSize: number
  layoutMode?: GridLayoutMode
  inTrash: boolean
  selectMode: boolean
  showName: boolean
  selectedId: string | null
  selectedIds: string[]
  swapSourceId?: string | null
  manualDragMode?: boolean
  manualDropTarget?: { id: string; side: 'before' | 'after' } | null
  resetKey: string
  onSelect: (id: string, event: MouseEvent<HTMLButtonElement>) => void
  onDoubleClickCard?: (id: string) => void
  onColumnsChange: (columns: number) => void
  onPointerEnterCard: (id: string) => void
  onPointerDownCard: (event: PointerEvent<HTMLButtonElement>, id: string) => void
  onDragStartCard: (event: DragEvent<HTMLButtonElement>, id: string) => void
  onDragEndCard?: (event: DragEvent<HTMLButtonElement>) => void
  onManualDragOverCard?: (
    event: DragEvent<HTMLButtonElement>,
    id: string,
    side: 'before' | 'after'
  ) => void
  onManualDropCard?: (
    event: DragEvent<HTMLButtonElement>,
    id: string,
    side: 'before' | 'after'
  ) => void
  onContextMenuCard: (event: MouseEvent<HTMLButtonElement>, id: string) => void
}

export default function AssetGrid({
  assets,
  tileSize,
  layoutMode = 'icons',
  inTrash,
  selectMode,
  showName,
  selectedId,
  selectedIds,
  swapSourceId = null,
  manualDragMode = false,
  manualDropTarget = null,
  resetKey,
  onSelect,
  onDoubleClickCard,
  onDragEndCard,
  onManualDragOverCard,
  onManualDropCard,
  onColumnsChange,
  onPointerEnterCard,
  onPointerDownCard,
  onDragStartCard,
  onContextMenuCard
}: AssetGridProps) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef(0)
  const lastSelectedRef = useRef<string | null>(null)
  const [layout, setLayout] = useState({ width: 0, height: 0, scrollTop: 0 })

  useEffect(() => {
    const element = viewportRef.current
    if (!element) return

    const measure = () => {
      setLayout((prev) => ({
        ...prev,
        width: element.clientWidth,
        height: element.clientHeight
      }))
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const element = viewportRef.current
    if (!element) return
    element.scrollTop = 0
    setLayout((prev) => ({ ...prev, scrollTop: 0 }))
  }, [resetKey])

  useEffect(() => {
    return () => cancelAnimationFrame(frameRef.current)
  }, [])

  const isTiles = layoutMode === 'tiles'
  const minTile = isTiles ? TILE_MIN_WIDTH : tileSize
  const columns = Math.max(1, Math.floor((layout.width + GRID_GAP) / (minTile + GRID_GAP)))
  const cellWidth =
    layout.width > 0 ? (layout.width - GRID_GAP * (columns - 1)) / columns : minTile
  const itemHeight = isTiles ? TILE_ITEM_HEIGHT : cellWidth
  const rowHeight = itemHeight + GRID_GAP
  const rowCount = Math.ceil(assets.length / columns)
  const totalHeight = rowCount > 0 ? rowCount * rowHeight - GRID_GAP : 0

  useEffect(() => {
    if (layout.width > 0) onColumnsChange(columns)
  }, [columns, layout.width, onColumnsChange])

  useEffect(() => {
    const element = viewportRef.current
    if (!element) return
    const max = Math.max(0, totalHeight - element.clientHeight)
    if (element.scrollTop <= max) return
    element.scrollTop = max
    setLayout((prev) => ({ ...prev, scrollTop: max }))
  }, [totalHeight])

  useEffect(() => {
    if (!selectedId) {
      lastSelectedRef.current = null
      return
    }
    if (layout.width === 0 || lastSelectedRef.current === selectedId) return

    const element = viewportRef.current
    if (!element) return

    const index = assets.findIndex((asset) => asset.id === selectedId)
    if (index < 0) return
    lastSelectedRef.current = selectedId

    const rowTop = Math.floor(index / columns) * rowHeight
    if (rowTop < element.scrollTop) {
      element.scrollTop = rowTop
      setLayout((prev) => ({ ...prev, scrollTop: element.scrollTop }))
    } else if (rowTop + rowHeight > element.scrollTop + element.clientHeight) {
      element.scrollTop = rowTop + rowHeight - element.clientHeight
      setLayout((prev) => ({ ...prev, scrollTop: element.scrollTop }))
    }
  }, [selectedId, assets, columns, rowHeight, layout.width])

  function handleScroll() {
    if (frameRef.current) return
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0
      const element = viewportRef.current
      if (!element) return
      setLayout((prev) => ({ ...prev, scrollTop: element.scrollTop }))
    })
  }

  const startRow = Math.max(0, Math.floor(layout.scrollTop / rowHeight) - OVERSCAN_ROWS)
  const endRow = Math.min(
    rowCount,
    Math.ceil((layout.scrollTop + layout.height) / rowHeight) + OVERSCAN_ROWS
  )

  const rows: ReactNode[] = []
  if (layout.width > 0) {
    for (let row = startRow; row < endRow; row += 1) {
      const start = row * columns
      const rowAssets = assets.slice(start, start + columns)

      rows.push(
        <div
          className="grid-row"
          key={row}
          style={{
            top: row * rowHeight,
            gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`
          }}
        >
          {rowAssets.map((asset) => {
            const checked = selectedIds.includes(asset.id)
            const dropSide =
              manualDropTarget?.id === asset.id ? manualDropTarget.side : null
            return (
              <button
                className={`card ${isTiles ? 'tile-card' : ''} ${
                  (selectMode ? checked : selectedId === asset.id) ? 'selected' : ''
                } ${selectMode ? 'selecting' : ''} ${swapSourceId === asset.id ? 'swap-source' : ''} ${
                  dropSide ? `drop-${dropSide}` : ''
                }`}
                key={asset.id}
                type="button"
                title={asset.name}
                draggable
                onPointerEnter={() => onPointerEnterCard(asset.id)}
                onPointerDown={(event) => onPointerDownCard(event, asset.id)}
                onDragStart={(event) => onDragStartCard(event, asset.id)}
                onDragEnd={(event) => onDragEndCard?.(event)}
                onDragOver={
                  manualDragMode
                    ? (event) => {
                        const rect = event.currentTarget.getBoundingClientRect()
                        const side =
                          event.clientX >= rect.left + rect.width / 2 ? 'after' : 'before'
                        onManualDragOverCard?.(event, asset.id, side)
                      }
                    : undefined
                }
                onDrop={
                  manualDragMode
                    ? (event) => {
                        const rect = event.currentTarget.getBoundingClientRect()
                        const side =
                          event.clientX >= rect.left + rect.width / 2 ? 'after' : 'before'
                        onManualDropCard?.(event, asset.id, side)
                      }
                    : undefined
                }
                onContextMenu={(event) => onContextMenuCard(event, asset.id)}
                onClick={(event) => onSelect(asset.id, event)}
                onDoubleClick={() => onDoubleClickCard?.(asset.id)}
              >
                {isTiles ? (
                  <>
                    <span className="tile-thumb">
                      <Thumb id={asset.id} />
                      {selectMode && (
                        <span className={`tile-check ${checked ? 'on' : ''}`}>
                          {checked ? '✓' : ''}
                        </span>
                      )}
                      {!inTrash && asset.type === 'animated' && (
                        <span className="tile-gif">GIF</span>
                      )}
                    </span>
                    <span className="tile-info">
                      <span className="tile-name">{asset.name}</span>
                      <span className="tile-meta">
                        {formatLabel(asset.format)} · {formatBytes(asset.bytes)} ·{' '}
                        {asset.width}×{asset.height}
                      </span>
                    </span>
                    {asset.favorite && (
                      <span className="tile-favorite" title="已收藏">
                        <Star size={12} fill="currentColor" />
                      </span>
                    )}
                    {inTrash && <span className="tile-trash">回收站</span>}
                  </>
                ) : (
                  <>
                    <Thumb id={asset.id} />
                    {showName && <span className="card-name">{asset.name}</span>}
                    {asset.favorite && (
                      <span className="card-favorite" title="已收藏">
                        <Star size={11} fill="currentColor" />
                      </span>
                    )}
                    {inTrash ? (
                      <span className={`card-badge ${asset.favorite ? 'below' : ''}`}>回收站</span>
                    ) : asset.type === 'animated' ? (
                      <span className={`card-badge ${asset.favorite ? 'below' : ''}`}>GIF</span>
                    ) : null}
                    {selectMode && (
                      <span className={`card-check ${checked ? 'on' : ''}`}>
                        {checked ? '✓' : ''}
                      </span>
                    )}
                  </>
                )}
              </button>
            )
          })}
        </div>
      )
    }
  }

  return (
    <div
      className={`grid-viewport ${manualDragMode ? 'manual-order' : ''}`}
      ref={viewportRef}
      onScroll={handleScroll}
    >
      <div className="virtual-grid" style={{ height: totalHeight }}>
        {rows}
      </div>
    </div>
  )
}
