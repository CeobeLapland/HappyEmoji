import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent
} from 'react'
import { ChevronDown, ChevronUp, GripVertical, Star } from 'lucide-react'
import { Thumb } from './AssetGrid'
import type { SortDir, SortKey } from '../lib/grid'
import {
  LIST_COLUMN_WIDTH_LIMITS,
  readListColumnOrder,
  readListColumnWidths,
  saveListColumnOrder,
  saveListColumnWidths,
  type ListColumnKey,
  type ListColumnWidthKey,
  type ListColumnWidths
} from '../lib/prefs'
import type { Asset, Collection } from '../lib/types'

const ROW_HEIGHT = 56
const OVERSCAN_ROWS = 6

export type ManualDropTarget = { id: string; side: 'before' | 'after' } | null

type AssetListProps = {
  assets: Asset[]
  inTrash: boolean
  selectMode: boolean
  selectedId: string | null
  selectedIds: string[]
  swapSourceId?: string | null
  manualDragMode?: boolean
  manualDropTarget?: ManualDropTarget
  collections: Collection[]
  hiddenColumns?: ListColumnKey[]
  sort?: SortKey
  sortDir?: SortDir
  onSortColumn?: (key: SortKey) => void
  resetKey: string
  onSelect: (id: string, event: MouseEvent<HTMLButtonElement>) => void
  onDoubleClickCard?: (id: string) => void
  onPointerEnterCard: (id: string) => void
  onPointerDownCard: (event: ReactPointerEvent<HTMLButtonElement>, id: string) => void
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

function formatShortDate(timestamp: number): string {
  const date = new Date(timestamp)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export default function AssetList({
  assets,
  inTrash,
  selectMode,
  selectedId,
  selectedIds,
  swapSourceId = null,
  manualDragMode = false,
  manualDropTarget = null,
  collections,
  hiddenColumns = [],
  sort = 'newest',
  sortDir = 'desc',
  onSortColumn,
  resetKey,
  onSelect,
  onDoubleClickCard,
  onPointerEnterCard,
  onPointerDownCard,
  onDragStartCard,
  onDragEndCard,
  onManualDragOverCard,
  onManualDropCard,
  onContextMenuCard
}: AssetListProps) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(0)
  const frameRef = useRef(0)
  const [widths, setWidths] = useState<ListColumnWidths>(() => readListColumnWidths())
  const widthsRef = useRef(widths)
  const [columnOrder, setColumnOrder] = useState<ListColumnWidthKey[]>(() => readListColumnOrder())
  const [draggingColumn, setDraggingColumn] = useState<ListColumnWidthKey | null>(null)
  const [columnDrop, setColumnDrop] = useState<{
    key: ListColumnWidthKey
    side: 'before' | 'after'
  } | null>(null)

  useEffect(() => {
    widthsRef.current = widths
  }, [widths])

  const hiddenSet = useMemo(() => new Set(hiddenColumns), [hiddenColumns])
  const visibleColumns = useMemo(
    () => columnOrder.filter((key) => key === 'name' || !hiddenSet.has(key)),
    [columnOrder, hiddenSet]
  )

  function moveColumn(
    dragged: ListColumnWidthKey,
    target: ListColumnWidthKey,
    side: 'before' | 'after'
  ): void {
    if (dragged === target) return
    setColumnOrder((current) => {
      const rest = current.filter((key) => key !== dragged)
      const targetIndex = rest.indexOf(target)
      if (targetIndex < 0) return current
      const next = [...rest]
      next.splice(side === 'after' ? targetIndex + 1 : targetIndex, 0, dragged)
      saveListColumnOrder(next)
      return next
    })
  }

  const columnStyle = useMemo(() => {
    const style: Record<string, string> = {}
    for (const [key, value] of Object.entries(widths)) {
      if (typeof value === 'number') style[`--w-${key}`] = `${value}px`
    }
    return style as CSSProperties
  }, [widths])

  useEffect(() => {
    const element = viewportRef.current
    if (!element) return
    const measure = (): void => setViewportHeight(element.clientHeight)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const element = viewportRef.current
    if (!element) return
    element.scrollTop = 0
    setScrollTop(0)
  }, [resetKey])

  useEffect(() => {
    const index = selectedId ? assets.findIndex((asset) => asset.id === selectedId) : -1
    const element = viewportRef.current
    if (index < 0 || !element) return
    const top = index * ROW_HEIGHT
    if (top < element.scrollTop) {
      element.scrollTop = top
      setScrollTop(top)
    } else if (top + ROW_HEIGHT > element.scrollTop + element.clientHeight) {
      element.scrollTop = top + ROW_HEIGHT - element.clientHeight
      setScrollTop(element.scrollTop)
    }
  }, [selectedId, assets])

  useEffect(() => () => cancelAnimationFrame(frameRef.current), [])

  const collectionMap = new Map(collections.map((collection) => [collection.id, collection.name]))
  const totalHeight = assets.length * ROW_HEIGHT
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN_ROWS)
  const endIndex = Math.min(
    assets.length,
    Math.ceil((scrollTop + Math.max(viewportHeight, ROW_HEIGHT)) / ROW_HEIGHT) + OVERSCAN_ROWS
  )
  const visible = assets.slice(startIndex, endIndex)

  function handleScroll(): void {
    if (frameRef.current) return
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0
      const element = viewportRef.current
      if (element) setScrollTop(element.scrollTop)
    })
  }

  function startColumnResize(
    key: ListColumnWidthKey,
    event: ReactPointerEvent<HTMLSpanElement>
  ): void {
    event.preventDefault()
    event.stopPropagation()
    const cell = event.currentTarget.parentElement
    if (!cell) return
    const startX = event.clientX
    const startWidth = cell.getBoundingClientRect().width
    const limits = LIST_COLUMN_WIDTH_LIMITS[key]
    let latest = startWidth

    const onMove = (moveEvent: PointerEvent): void => {
      const next = Math.round(
        Math.max(limits.min, Math.min(limits.max, startWidth + moveEvent.clientX - startX))
      )
      latest = next
      setWidths((prev) => ({ ...prev, [key]: next }))
    }
    const finish = (): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      const next = { ...widthsRef.current, [key]: Math.round(latest) }
      widthsRef.current = next
      saveListColumnWidths(next)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }

  function resetColumnWidth(key: ListColumnWidthKey): void {
    const next = { ...widthsRef.current }
    delete next[key]
    widthsRef.current = next
    setWidths(next)
    saveListColumnWidths(next)
  }

  function resizer(key: ListColumnWidthKey) {
    return (
      <span
        className="list-resizer"
        role="separator"
        aria-orientation="vertical"
        title="拖动调整列宽，双击恢复默认"
        onPointerDown={(event) => startColumnResize(key, event)}
        onDoubleClick={(event) => {
          event.stopPropagation()
          resetColumnWidth(key)
        }}
      />
    )
  }

  function sortButton(label: string, key: SortKey, active: boolean) {
    return (
      <button
        type="button"
        className={`list-head-btn ${active ? 'active' : ''}`}
        onClick={() => onSortColumn?.(key)}
        title={`按${key === 'newest' ? '时间' : label}排序`}
      >
        {label}
        {active &&
          (sortDir === 'asc' ? <ChevronUp size={11} /> : <ChevronDown size={11} />)}
      </button>
    )
  }

  function headerCellContent(key: ListColumnWidthKey) {
    switch (key) {
      case 'name':
        return sortButton('名称', 'name', sort === 'name')
      case 'tags':
        return '标签'
      case 'collections':
        return '合集'
      case 'dims':
        return sortButton('尺寸', 'dims', sort === 'dims')
      case 'size':
        return sortButton('体积', 'size', sort === 'size')
      case 'format':
        return '格式'
      case 'date':
        return sortButton(
          inTrash ? '删除时间' : '入库时间',
          'newest',
          sort === 'newest' || sort === 'oldest'
        )
      case 'uses':
        return sortButton('使用', 'used', sort === 'used')
      default:
        return null
    }
  }

  function renderHeaderCell(key: ListColumnWidthKey) {
    const dropSide = columnDrop?.key === key ? columnDrop.side : null
    return (
      <span
        key={key}
        className={`list-col-${key} ${draggingColumn === key ? 'col-dragging' : ''} ${
          dropSide ? `col-drop-${dropSide}` : ''
        }`}
        onDragOver={(event) => {
          if (!draggingColumn || draggingColumn === key) return
          event.preventDefault()
          const rect = event.currentTarget.getBoundingClientRect()
          const side = event.clientX >= rect.left + rect.width / 2 ? 'after' : 'before'
          setColumnDrop({ key, side })
        }}
        onDragLeave={(event) => {
          const related = event.relatedTarget
          if (related instanceof Node && event.currentTarget.contains(related)) return
          setColumnDrop((current) => (current?.key === key ? null : current))
        }}
        onDrop={(event) => {
          if (!draggingColumn) return
          event.preventDefault()
          const rect = event.currentTarget.getBoundingClientRect()
          const side = event.clientX >= rect.left + rect.width / 2 ? 'after' : 'before'
          moveColumn(
            draggingColumn,
            key,
            columnDrop?.key === key ? columnDrop.side : side
          )
          setDraggingColumn(null)
          setColumnDrop(null)
        }}
      >
        <span
          className="list-col-drag"
          draggable
          title="拖动调整列顺序"
          onDragStart={(event) => {
            event.stopPropagation()
            event.dataTransfer.setData('text/plain', key)
            event.dataTransfer.effectAllowed = 'move'
            setDraggingColumn(key)
            setColumnDrop(null)
          }}
          onDragEnd={() => {
            setDraggingColumn(null)
            setColumnDrop(null)
          }}
        >
          <GripVertical size={11} />
        </span>
        {headerCellContent(key)}
        {resizer(key)}
      </span>
    )
  }

  function renderRowCell(key: ListColumnWidthKey, asset: Asset, collectionLabels: string[]) {
    if (key === 'name') {
      return (
        <span className="list-col-name list-name" key={key}>
          <span className="list-name-text">{asset.name}</span>
          {asset.favorite && (
            <Star className="list-star" size={12} fill="currentColor" />
          )}
        </span>
      )
    }
    const assetTags = asset.tags ?? []
    if (key === 'tags') {
      return (
        <span className="list-col-tags list-chips" key={key}>
          {assetTags.length > 0 ? (
            <>
              {assetTags.slice(0, 2).map((tag) => (
                <em key={tag}>{tag}</em>
              ))}
              {assetTags.length > 2 && <i>+{assetTags.length - 2}</i>}
            </>
          ) : (
            <span className="list-empty">—</span>
          )}
        </span>
      )
    }
    if (key === 'collections') {
      return (
        <span className="list-col-collections list-chips" key={key}>
          {collectionLabels.length > 0 ? (
            <>
              {collectionLabels.slice(0, 1).map((name) => (
                <em key={name}>{name}</em>
              ))}
              {collectionLabels.length > 1 && <i>+{collectionLabels.length - 1}</i>}
            </>
          ) : (
            <span className="list-empty">—</span>
          )}
        </span>
      )
    }
    if (key === 'dims') {
      return (
        <span className="list-col-dims list-muted" key={key}>
          {asset.width}×{asset.height}
        </span>
      )
    }
    if (key === 'size') {
      return (
        <span className="list-col-size list-muted" key={key}>
          {formatBytes(asset.bytes)}
        </span>
      )
    }
    if (key === 'format') {
      return (
        <span className="list-col-format list-muted" key={key}>
          {formatLabel(asset.format)}
        </span>
      )
    }
    if (key === 'date') {
      return (
        <span className="list-col-date list-muted" key={key}>
          {formatShortDate(asset.deletedAt ?? asset.createdAt)}
        </span>
      )
    }
    if (key === 'uses') {
      return (
        <span className="list-col-uses list-muted" key={key}>
          {asset.useCount ?? 0}
        </span>
      )
    }
    return null
  }

  return (
    <div className="list-wrap" style={columnStyle}>
      <div className="list-header" role="row">
        <span className="list-col-thumb" aria-hidden="true" />
        {visibleColumns.map((key) => renderHeaderCell(key))}
        <span className="list-filler" aria-hidden="true" />
      </div>
      <div
        className={`list-viewport ${manualDragMode ? 'manual-order' : ''}`}
        ref={viewportRef}
        onScroll={handleScroll}
        role="list"
      >
        <div className="list-inner" style={{ height: totalHeight }}>
          {visible.map((asset, offset) => {
            const index = startIndex + offset
            const checked = selectedIds.includes(asset.id)
            const selected = selectMode ? checked : selectedId === asset.id
            const collectionLabels = (asset.collectionIds ?? [])
              .map((id) => collectionMap.get(id))
              .filter((name): name is string => Boolean(name))
            const dropSide =
              manualDropTarget?.id === asset.id ? manualDropTarget.side : null
            return (
              <button
                key={asset.id}
                className={`list-row ${selected ? 'selected' : ''} ${
                  selectMode ? 'selecting' : ''
                } ${swapSourceId === asset.id ? 'swap-source' : ''} ${
                  dropSide ? `drop-${dropSide}` : ''
                }`}
                style={{ top: index * ROW_HEIGHT, height: ROW_HEIGHT }}
                type="button"
                role="listitem"
                title={asset.name}
                draggable
                onClick={(event) => onSelect(asset.id, event)}
                onDoubleClick={() => onDoubleClickCard?.(asset.id)}
                onPointerEnter={() => onPointerEnterCard(asset.id)}
                onPointerDown={(event) => onPointerDownCard(event, asset.id)}
                onDragStart={(event) => onDragStartCard(event, asset.id)}
                onDragEnd={(event) => onDragEndCard?.(event)}
                onDragOver={
                  manualDragMode
                    ? (event) => {
                        const rect = event.currentTarget.getBoundingClientRect()
                        const side =
                          event.clientY >= rect.top + rect.height / 2 ? 'after' : 'before'
                        onManualDragOverCard?.(event, asset.id, side)
                      }
                    : undefined
                }
                onDrop={
                  manualDragMode
                    ? (event) => {
                        const rect = event.currentTarget.getBoundingClientRect()
                        const side =
                          event.clientY >= rect.top + rect.height / 2 ? 'after' : 'before'
                        onManualDropCard?.(event, asset.id, side)
                      }
                    : undefined
                }
                onContextMenu={(event) => onContextMenuCard(event, asset.id)}
              >
                <span className="list-col-thumb">
                  <span className="list-thumb">
                    <Thumb id={asset.id} />
                    {selectMode && (
                      <span className={`list-check ${checked ? 'on' : ''}`}>
                        {checked ? '✓' : ''}
                      </span>
                    )}
                    {!inTrash && asset.type === 'animated' && (
                      <span className="list-gif">GIF</span>
                    )}
                  </span>
                </span>
                {visibleColumns.map((key) => renderRowCell(key, asset, collectionLabels))}
                <span className="list-filler" aria-hidden="true" />
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
