import {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { Check, Search, X } from 'lucide-react'
import { Thumb } from './AssetGrid'
import type { Asset } from '../lib/types'

type Props = {
  assets: Asset[]
  selectedHashes: string[]
  maxSelect?: number
  onToggle: (asset: Asset) => void
  onRemove: (hash: string) => void
  onClear: () => void
}

const GAP = 8
const LABEL_HEIGHT = 24
const ITEM_MIN_WIDTH = 88
const OVERSCAN_ROWS = 2

// 发布选图：虚拟滚动网格 + 名称/标签搜索 + 按标签筛选 + 已选条；只渲染视口附近几十张，几千张也不卡
export default function CommunityAssetPicker({
  assets,
  selectedHashes,
  maxSelect = 50,
  onToggle,
  onRemove,
  onClear
}: Props) {
  const [keyword, setKeyword] = useState('')
  const [tagFilter, setTagFilter] = useState('')
  const deferredKeyword = useDeferredValue(keyword)
  const viewportRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef(0)
  const [layout, setLayout] = useState({ width: 0, height: 0, scrollTop: 0 })

  const assetsByHash = useMemo(() => new Map(assets.map((asset) => [asset.hash, asset])), [assets])
  const tagCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const asset of assets) {
      for (const tag of asset.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
    return Array.from(counts.entries()).sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
    )
  }, [assets])

  const filtered = useMemo(() => {
    const query = deferredKeyword.trim().toLowerCase()
    return assets.filter((asset) => {
      if (tagFilter && !asset.tags.includes(tagFilter)) return false
      if (!query) return true
      return (
        asset.name.toLowerCase().includes(query) ||
        asset.tags.some((tag) => tag.toLowerCase().includes(query))
      )
    })
  }, [assets, deferredKeyword, tagFilter])

  const selectedOrder = useMemo(
    () => new Map(selectedHashes.map((hash, index) => [hash, index + 1])),
    [selectedHashes]
  )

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
    if (viewportRef.current) viewportRef.current.scrollTop = 0
    setLayout((prev) => ({ ...prev, scrollTop: 0 }))
  }, [deferredKeyword, tagFilter])

  useEffect(() => {
    return () => cancelAnimationFrame(frameRef.current)
  }, [])

  function handleScroll(): void {
    if (frameRef.current) return
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = 0
      const element = viewportRef.current
      if (element) setLayout((prev) => ({ ...prev, scrollTop: element.scrollTop }))
    })
  }

  const columns = Math.max(1, Math.floor((layout.width + GAP) / (ITEM_MIN_WIDTH + GAP)))
  const cellWidth =
    layout.width > 0 ? (layout.width - GAP * (columns - 1)) / columns : ITEM_MIN_WIDTH
  const itemHeight = Math.max(64, cellWidth) + LABEL_HEIGHT
  const rowHeight = itemHeight + GAP
  const rowCount = Math.ceil(filtered.length / columns)
  const totalHeight = rowCount > 0 ? rowCount * rowHeight - GAP : 0
  const startRow = Math.max(0, Math.floor(layout.scrollTop / rowHeight) - OVERSCAN_ROWS)
  const endRow = Math.min(
    rowCount,
    Math.ceil((layout.scrollTop + Math.max(layout.height, 1)) / rowHeight) + OVERSCAN_ROWS
  )
  const visible: { asset: Asset; row: number; col: number; index: number }[] = []
  for (let row = startRow; row < endRow; row += 1) {
    for (let col = 0; col < columns; col += 1) {
      const index = row * columns + col
      if (index >= filtered.length) break
      visible.push({ asset: filtered[index], row, col, index })
    }
  }

  return (
    <div className="community-asset-picker">
      <div className="community-picker-bar">
        <div className="community-search community-picker-search">
          <Search size={14} />
          <input
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder="搜索图片名称或标签"
            aria-label="搜索要发布的图片"
          />
          {keyword && (
            <button
              className="community-search-clear"
              type="button"
              title="清除搜索"
              onClick={() => setKeyword('')}
            >
              <X size={12} />
            </button>
          )}
        </div>
        {tagCounts.length > 0 && (
          <select
            className="community-select community-picker-tag"
            value={tagFilter}
            onChange={(event) => setTagFilter(event.target.value)}
            aria-label="按标签筛选图片"
          >
            <option value="">全部标签</option>
            {tagCounts.map(([tag, count]) => (
              <option value={tag} key={tag}>
                {tag}（{count}）
              </option>
            ))}
          </select>
        )}
        <span className="community-picker-count">{filtered.length} 张</span>
      </div>

      {selectedHashes.length > 0 && (
        <div className="community-picker-selected">
          <div className="community-picker-selected-head">
            <span>
              已选 {selectedHashes.length}
              {maxSelect > 0 ? ` / ${maxSelect}` : ''} 张
              <em>点击已选图片可移除</em>
            </span>
            <button type="button" onClick={onClear}>
              清空
            </button>
          </div>
          <div className="community-picker-chips">
            {selectedHashes.map((hash) => {
              const asset = assetsByHash.get(hash)
              if (!asset) return null
              return (
                <button
                  type="button"
                  className="community-picker-chip"
                  key={hash}
                  title={`移除 ${asset.name}`}
                  onClick={() => onRemove(hash)}
                >
                  <Thumb id={asset.id} />
                  <span>{asset.name}</span>
                  <X size={11} />
                </button>
              )
            })}
          </div>
        </div>
      )}

      <div
        className="community-picker-viewport"
        ref={viewportRef}
        onScroll={handleScroll}
        aria-label="选择要发布的图片"
      >
        {filtered.length === 0 ? (
          <p className="community-asset-empty">没有匹配的图片，换个关键词或标签试试</p>
        ) : (
          <div className="community-picker-canvas" style={{ height: totalHeight }}>
            {visible.map(({ asset, row, col, index }) => {
              const order = selectedOrder.get(asset.hash)
              const selected = Boolean(order)
              const width = layout.width > 0 ? cellWidth : ITEM_MIN_WIDTH
              const height = layout.width > 0 ? itemHeight : 64 + LABEL_HEIGHT
              return (
                <button
                  type="button"
                  key={asset.id}
                  className={`community-picker-item ${selected ? 'selected' : ''}`}
                  style={{
                    width,
                    height,
                    transform: `translate(${col * (width + GAP)}px, ${row * rowHeight}px)`
                  }}
                  title={asset.name}
                  aria-pressed={selected}
                  onClick={() => onToggle(asset)}
                  data-index={index}
                >
                  <span className="community-picker-thumb">
                    <Thumb id={asset.id} />
                    {selected && (
                      <span className="community-picker-check">
                        <Check size={11} strokeWidth={3} />
                        {order}
                      </span>
                    )}
                  </span>
                  <span className="community-picker-name">{asset.name}</span>
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
