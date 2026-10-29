import { useEffect, useMemo, useState, type DragEvent } from 'react'
import {
  FolderOpen,
  Image as ImageIcon,
  RotateCcw,
  Search,
  Settings,
  Sparkles,
  Star,
  Trash2,
  X
} from 'lucide-react'
import { getOriginal, getThumb } from './lib/db'
import { useLibrary } from './lib/library'
import type { Asset } from './lib/types'

function Thumb({ id }: { id: string }) {
  const [url, setUrl] = useState<string | null>(null)

  useEffect(() => {
    let disposed = false
    let objectUrl: string | null = null

    void getThumb(id).then((blob) => {
      if (disposed || !blob) return
      objectUrl = URL.createObjectURL(blob)
      setUrl(objectUrl)
    })

    return () => {
      disposed = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [id])

  return url ? (
    <img className="thumb" src={url} alt="" draggable={false} />
  ) : (
    <span className="thumb-empty" />
  )
}

function useOriginalUrl(id: string | null): string | null {
  const [url, setUrl] = useState<string | null>(null)

  useEffect(() => {
    setUrl(null)
    if (!id) return

    let disposed = false
    let objectUrl: string | null = null

    void getOriginal(id).then((blob) => {
      if (disposed || !blob) return
      objectUrl = URL.createObjectURL(blob)
      setUrl(objectUrl)
    })

    return () => {
      disposed = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [id])

  return url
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

function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}

type DetailPanelProps = {
  asset: Asset
  inTrash: boolean
  onClose: () => void
  onDelete: (id: string) => void
  onRestore: (id: string) => void
}

function DetailPanel({ asset, inTrash, onClose, onDelete, onRestore }: DetailPanelProps) {
  const toggleFavorite = useLibrary((state) => state.toggleFavorite)
  const updateAsset = useLibrary((state) => state.updateAsset)
  const addTag = useLibrary((state) => state.addTag)
  const removeTag = useLibrary((state) => state.removeTag)

  const [note, setNote] = useState(asset.note ?? '')
  const [tagDraft, setTagDraft] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const previewUrl = useOriginalUrl(asset.id)
  const tags = asset.tags ?? []

  useEffect(() => {
    setNote(asset.note ?? '')
    setTagDraft('')
    setConfirmDelete(false)
  }, [asset.id])

  useEffect(() => {
    if (!confirmDelete) return
    const timer = window.setTimeout(() => setConfirmDelete(false), 3000)
    return () => window.clearTimeout(timer)
  }, [confirmDelete])

  useEffect(() => {
    if (note === (asset.note ?? '')) return
    const timer = window.setTimeout(() => {
      void updateAsset(asset.id, { note })
    }, 500)
    return () => window.clearTimeout(timer)
  }, [note, asset.id, asset.note, updateAsset])

  function commitNote() {
    if ((asset.note ?? '') !== note) {
      void updateAsset(asset.id, { note })
    }
  }

  function handleAddTag() {
    const value = tagDraft.trim()
    if (!value) return
    void addTag(asset.id, value)
    setTagDraft('')
  }

  return (
    <aside className="detail">
      <div className="detail-head">
        <span className="detail-heading">详情</span>
        <button className="icon-button" type="button" onClick={onClose} title="关闭详情">
          <X size={16} />
        </button>
      </div>

      <div className="detail-preview">
        {previewUrl ? (
          <img src={previewUrl} alt={asset.name} draggable={false} />
        ) : (
          <span className="preview-loading" />
        )}
      </div>

      <div className="detail-name">{asset.name}</div>
      <div className="detail-sub">{inTrash ? '在回收站中' : '本地表情包'}</div>

      <dl className="detail-meta">
        <dt>尺寸</dt>
        <dd>
          {asset.width}×{asset.height}
        </dd>
        <dt>体积</dt>
        <dd>{formatBytes(asset.bytes)}</dd>
        <dt>格式</dt>
        <dd>{formatLabel(asset.format)}</dd>
        <dt>类型</dt>
        <dd>{asset.type === 'animated' ? '动图' : '静图'}</dd>
        <dt>{inTrash ? '删除于' : '入库'}</dt>
        <dd>{formatDate(asset.deletedAt ?? asset.createdAt)}</dd>
      </dl>

      <section className="detail-section">
        <h5>标签</h5>
        <div className="tag-list">
          {tags.length === 0 && <span className="tag-empty">还没有标签</span>}
          {tags.map((tag) => (
            <span className="tag-chip" key={tag}>
              {tag}
              <button
                type="button"
                onClick={() => void removeTag(asset.id, tag)}
                title={`移除标签 ${tag}`}
                disabled={inTrash}
              >
                ×
              </button>
            </span>
          ))}
        </div>
        <input
          className="tag-input"
          value={tagDraft}
          onChange={(event) => setTagDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              handleAddTag()
            }
          }}
          placeholder={inTrash ? '回收站中不可编辑' : '输入标签，回车添加'}
          disabled={inTrash}
        />
      </section>

      <section className="detail-section">
        <h5>备注</h5>
        <textarea
          className="note-input"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          onBlur={commitNote}
          placeholder={inTrash ? '回收站中不可编辑' : '补一句使用场景，比如：只对老板用'}
          disabled={inTrash}
        />
      </section>

      <div className="detail-actions">
        {inTrash ? (
          <button className="action solid" type="button" onClick={() => onRestore(asset.id)}>
            <RotateCcw size={14} />
            恢复
          </button>
        ) : (
          <>
            <button
              className={`action ${asset.favorite ? 'active' : ''}`}
              type="button"
              onClick={() => void toggleFavorite(asset.id)}
            >
              <Star size={14} fill={asset.favorite ? 'currentColor' : 'none'} />
              {asset.favorite ? '已收藏' : '收藏'}
            </button>
            <button
              className={`action danger ${confirmDelete ? 'confirming' : ''}`}
              type="button"
              onClick={() => {
                if (confirmDelete) onDelete(asset.id)
                else setConfirmDelete(true)
              }}
            >
              <Trash2 size={14} />
              {confirmDelete ? '确认删除' : '删除'}
            </button>
          </>
        )}
      </div>
    </aside>
  )
}

export default function App() {
  const assets = useLibrary((state) => state.assets)
  const trash = useLibrary((state) => state.trash)
  const loading = useLibrary((state) => state.loading)
  const importing = useLibrary((state) => state.importing)
  const message = useLibrary((state) => state.message)
  const load = useLibrary((state) => state.load)
  const importImages = useLibrary((state) => state.importImages)
  const importFiles = useLibrary((state) => state.importFiles)
  const trashAsset = useLibrary((state) => state.trashAsset)
  const restoreAsset = useLibrary((state) => state.restoreAsset)
  const clearMessage = useLibrary((state) => state.clearMessage)

  const [view, setView] = useState<'library' | 'trash'>('library')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [favoriteOnly, setFavoriteOnly] = useState(false)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (!message) return
    const timer = window.setTimeout(clearMessage, 3600)
    return () => window.clearTimeout(timer)
  }, [message, clearMessage])

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setSelectedId(null)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  useEffect(() => {
    async function handlePaste(event: ClipboardEvent) {
      const files = Array.from(event.clipboardData?.files ?? []).filter((file) =>
        file.type.startsWith('image/')
      )
      if (files.length === 0) return

      event.preventDefault()
      setView('library')
      const picked = await Promise.all(
        files.map(async (file, index) => ({
          name:
            file.name && file.name !== 'image.png'
              ? file.name
              : `粘贴图片-${Date.now()}-${index}.png`,
          data: new Uint8Array(await file.arrayBuffer())
        }))
      )
      await importFiles(picked)
    }

    window.addEventListener('paste', handlePaste)
    return () => window.removeEventListener('paste', handlePaste)
  }, [importFiles])

  const all = view === 'library' ? assets : trash
  const isSearching = query.trim().length > 0
  const hasFilter = isSearching || favoriteOnly

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return all.filter((asset) => {
      if (view === 'library' && favoriteOnly && !asset.favorite) return false
      if (!keyword) return true
      const tags = asset.tags ?? []
      return (
        asset.name.toLowerCase().includes(keyword) ||
        (asset.note ?? '').toLowerCase().includes(keyword) ||
        tags.some((tag) => tag.toLowerCase().includes(keyword))
      )
    })
  }, [all, view, favoriteOnly, query])

  const selected = useMemo(
    () => all.find((asset) => asset.id === selectedId) ?? null,
    [all, selectedId]
  )

  function switchView(next: 'library' | 'trash') {
    setView(next)
    setSelectedId(null)
    if (next === 'trash') setFavoriteOnly(false)
  }

  function handleDragOver(event: DragEvent<HTMLElement>) {
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    setDragging(true)
  }

  function handleDragLeave(event: DragEvent<HTMLElement>) {
    const related = event.relatedTarget
    if (related instanceof Node && event.currentTarget.contains(related)) return
    setDragging(false)
  }

  async function handleDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault()
    setDragging(false)

    const files = Array.from(event.dataTransfer.files).filter((file) =>
      file.type.startsWith('image/')
    )
    if (files.length === 0) return

    setView('library')
    const picked = await Promise.all(
      files.map(async (file) => ({
        name: file.name || `图片-${Date.now()}.png`,
        data: new Uint8Array(await file.arrayBuffer())
      }))
    )
    await importFiles(picked)
  }

  function handleDelete(id: string) {
    setSelectedId(null)
    void trashAsset(id)
  }

  function handleRestore(id: string) {
    setSelectedId(null)
    void restoreAsset(id)
  }

  return (
    <div
      className="app"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">H</span>
          <span className="brand-text">
            <strong>HappyEmoji</strong>
            <small>私人表情包库</small>
          </span>
        </div>

        <nav className="nav">
          <button
            className={`nav-item ${view === 'library' ? 'active' : ''}`}
            type="button"
            onClick={() => switchView('library')}
          >
            <ImageIcon size={16} />
            图库
            <span className="nav-count">{assets.length}</span>
          </button>
          <button className="nav-item" type="button" disabled title="下一阶段接入">
            <FolderOpen size={16} />
            合集
          </button>
          <button
            className={`nav-item ${view === 'trash' ? 'active' : ''}`}
            type="button"
            onClick={() => switchView('trash')}
          >
            <Trash2 size={16} />
            回收站
            <span className="nav-count">{trash.length}</span>
          </button>
        </nav>

        <div className="sidebar-foot">
          <button className="nav-item" type="button" disabled title="下一阶段接入">
            <Settings size={16} />
            设置
          </button>
          <span className="version">v0.0.1 · 桌面端</span>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="search">
            <Search size={15} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜文字、标签、备注"
            />
          </div>
          <button
            className="primary"
            type="button"
            onClick={() => {
              setView('library')
              void importImages()
            }}
            disabled={importing}
          >
            <FolderOpen size={15} />
            {importing ? '导入中…' : '导入图片'}
          </button>
        </header>

        <section className="content">
          {loading ? (
            <div className="hint">正在读取图库…</div>
          ) : (
            <>
              <div className="grid-head">
                <span>
                  {view === 'trash' ? '回收站' : '图库'} · {filtered.length} 张
                </span>
                <div className="head-actions">
                  {view === 'library' && (
                    <button
                      className={`filter-btn ${favoriteOnly ? 'active' : ''}`}
                      type="button"
                      onClick={() => setFavoriteOnly((value) => !value)}
                    >
                      <Star size={11} fill={favoriteOnly ? 'currentColor' : 'none'} />
                      只看收藏
                    </button>
                  )}
                  {(isSearching || favoriteOnly) && (
                    <button
                      className="filter-btn"
                      type="button"
                      onClick={() => {
                        setQuery('')
                        setFavoriteOnly(false)
                      }}
                    >
                      清除筛选
                    </button>
                  )}
                </div>
              </div>

              {filtered.length === 0 ? (
                <div className="empty">
                  <div className="empty-mark">
                    {view === 'trash' ? <Trash2 size={24} /> : <Sparkles size={24} />}
                  </div>
                  <h1>
                    {hasFilter
                      ? '没有找到'
                      : view === 'trash'
                        ? '回收站是空的'
                        : importing
                          ? '正在入库…'
                          : '还没有表情包'}
                  </h1>
                  <p>
                    {hasFilter
                      ? '换个条件，或者清除筛选再试。'
                      : view === 'trash'
                        ? '删除的图片会先放在这里，可以恢复。'
                        : importing
                          ? '图片正在生成缩略图并写入本地库。'
                          : '点右上角「导入图片」，或者把图片拖进窗口。'}
                  </p>
                  {!hasFilter && view === 'library' && !importing && (
                    <span className="stage">阶段 1 · 图库</span>
                  )}
                </div>
              ) : (
                <div className="grid">
                  {filtered.map((asset) => (
                    <button
                      className={`card ${selectedId === asset.id ? 'selected' : ''}`}
                      key={asset.id}
                      type="button"
                      title={asset.name}
                      onClick={() => setSelectedId(asset.id)}
                    >
                      <Thumb id={asset.id} />
                      <span className="card-name">{asset.name}</span>
                      {view === 'trash' ? (
                        <span className="card-badge">回收站</span>
                      ) : asset.type === 'animated' ? (
                        <span className="card-badge">GIF</span>
                      ) : null}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      </main>

      {selected ? (
        <DetailPanel
          asset={selected}
          inTrash={view === 'trash'}
          onClose={() => setSelectedId(null)}
          onDelete={handleDelete}
          onRestore={handleRestore}
        />
      ) : (
        <aside className="detail detail-placeholder">
          <div className="detail-head">
            <span className="detail-heading">详情</span>
          </div>
          <div className="detail-empty">
            <ImageIcon size={22} />
            <p>
              选一张表情包
              <br />
              查看详情与操作
            </p>
          </div>
        </aside>
      )}

      {dragging && <div className="drop-zone">松手，把图片收进图库</div>}

      {message && (
        <div className="toast" role="status" onClick={clearMessage}>
          {message}
        </div>
      )}
    </div>
  )
}
