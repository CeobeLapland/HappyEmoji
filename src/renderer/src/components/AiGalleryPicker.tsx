import { useMemo, useState } from 'react'
import { X } from 'lucide-react'
import CommunityAssetPicker from './CommunityAssetPicker'
import type { Asset } from '../lib/types'

type Props = {
  assets: Asset[]
  maxSelect: number
  onPick: (assets: Asset[]) => void | Promise<void>
  onClose: () => void
}

// AI 工坊「从图库选参考图」：复用发布选图的虚拟滚动网格（搜索 / 标签筛选 / 已选条 / 顺序号）
type SortKey = 'new' | 'old' | 'name'

export default function AiGalleryPicker({ assets, maxSelect, onPick, onClose }: Props) {
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [sort, setSort] = useState<SortKey>('new')
  const byHash = useMemo(() => new Map(assets.map((asset) => [asset.hash, asset])), [assets])
  // 上千张也不怕：排序只对元数据做一次，网格本身是虚拟滚动（只渲染可视区域几十张）
  const sortedAssets = useMemo(() => {
    const list = [...assets]
    if (sort === 'new') list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    else if (sort === 'old') list.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
    else list.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
    return list
  }, [assets, sort])

  function toggle(asset: Asset): void {
    setSelected((previous) => {
      if (previous.includes(asset.hash)) return previous.filter((hash) => hash !== asset.hash)
      if (previous.length >= maxSelect) return previous
      return [...previous, asset.hash]
    })
  }

  async function confirm(): Promise<void> {
    if (selected.length === 0 || busy) return
    const picked = selected
      .map((hash) => byHash.get(hash))
      .filter((asset): asset is Asset => Boolean(asset))
    if (picked.length === 0) return
    setBusy(true)
    try {
      await onPick(picked)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="ai-picker-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="从图库选择参考图"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose()
      }}
    >
      <div className="ai-picker-panel">
        <div className="ai-picker-head">
          <div>
            <h4>从图库选参考图</h4>
            <p>
              最多选 {maxSelect} 张，按选择顺序依次作为图1、图2…（动图取首帧）；图库共{' '}
              {assets.length} 张，列表只渲染屏幕内的几十张，上千张也不卡。
            </p>
          </div>
          <div className="ai-picker-tools">
            <select
              className="ai-picker-sort"
              value={sort}
              aria-label="排序方式"
              onChange={(event) => setSort(event.target.value as SortKey)}
            >
              <option value="new">最新添加</option>
              <option value="old">最早添加</option>
              <option value="name">按名称</option>
            </select>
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
        </div>
        <CommunityAssetPicker
          assets={sortedAssets}
          selectedHashes={selected}
          maxSelect={maxSelect}
          onToggle={toggle}
          onRemove={(hash) => setSelected((previous) => previous.filter((item) => item !== hash))}
          onClear={() => setSelected([])}
        />
        <div className="ai-picker-foot">
          <span>
            {selected.length > 0 ? `已选 ${selected.length} / ${maxSelect} 张` : '点图片选择，可多选'}
          </span>
          <div className="ai-picker-actions">
            <button className="filter-btn" type="button" onClick={onClose} disabled={busy}>
              取消
            </button>
            <button
              className="primary"
              type="button"
              disabled={selected.length === 0 || busy}
              onClick={() => void confirm()}
            >
              {busy ? '正在加入…' : `加入参考图${selected.length ? `（${selected.length}）` : ''}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
