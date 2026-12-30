import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Pencil, X } from 'lucide-react'
import { getOriginal } from '../lib/db'
import type { Asset } from '../lib/types'

type Props = {
  asset: Asset
  hasPrev: boolean
  hasNext: boolean
  onPrev: () => void
  onNext: () => void
  onClose: () => void
  onEdit?: (id: string) => void
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export default function QuickPreview({
  asset,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onClose,
  onEdit
}: Props) {
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let disposed = false
    let objectUrl = ''
    setUrl(null)
    setFailed(false)
    void getOriginal(asset.id)
      .then((blob) => {
        if (disposed) return
        if (!blob) {
          setFailed(true)
          return
        }
        objectUrl = URL.createObjectURL(blob)
        setUrl(objectUrl)
      })
      .catch(() => {
        if (!disposed) setFailed(true)
      })
    return () => {
      disposed = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [asset.id])

  const tags = asset.tags ?? []

  return (
    <div
      className="quick-preview-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`快速预览 ${asset.name}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <header className="quick-preview-head" onMouseDown={(event) => event.stopPropagation()}>
        <div className="quick-preview-title">
          <strong title={asset.name}>{asset.name}</strong>
          <span>
            {asset.width}×{asset.height} · {asset.format.toUpperCase()} ·{' '}
            {formatBytes(asset.bytes)}
            {asset.type === 'animated' ? ' · 动图' : ''}
          </span>
        </div>
        <div className="quick-preview-actions">
          {onEdit && (
            <button
              className="quick-preview-btn"
              type="button"
              title="在编辑器中打开"
              onClick={() => onEdit(asset.id)}
            >
              <Pencil size={14} />
              编辑
            </button>
          )}
          <button
            className="quick-preview-btn"
            type="button"
            title="关闭（空格 / Esc）"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>
      </header>

      <div
        className="quick-preview-stage"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose()
        }}
      >
        <button
          className="quick-preview-nav prev"
          type="button"
          disabled={!hasPrev}
          title="上一张（←）"
          onClick={onPrev}
        >
          <ChevronLeft size={22} />
        </button>
        {url ? (
          <img src={url} alt={asset.name} draggable={false} />
        ) : (
          <div className="quick-preview-placeholder">
            {failed ? '无法读取原图' : '正在读取原图…'}
          </div>
        )}
        <button
          className="quick-preview-nav next"
          type="button"
          disabled={!hasNext}
          title="下一张（→）"
          onClick={onNext}
        >
          <ChevronRight size={22} />
        </button>
      </div>

      <footer className="quick-preview-foot" onMouseDown={(event) => event.stopPropagation()}>
        <div className="quick-preview-tags">
          {tags.length > 0 ? (
            tags.slice(0, 8).map((tag) => <span key={tag}>#{tag}</span>)
          ) : (
            <span className="muted">无标签</span>
          )}
          {tags.length > 8 && <span className="muted">+{tags.length - 8}</span>}
        </div>
        <span className="quick-preview-hint">空格 / Esc 关闭 · ← / → 切换</span>
      </footer>
    </div>
  )
}
