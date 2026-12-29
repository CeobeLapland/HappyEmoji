import { useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import { hasAssetDrag, readAssetDragIds } from '../lib/drag'
import { useLibrary } from '../lib/library'

type Props = {
  activeId: string | null
  onSelect: (id: string | null) => void
  dropEnabled: boolean
}

export default function SidebarCollections({
  activeId,
  onSelect,
  dropEnabled
}: Props) {
  const collections = useLibrary((state) => state.collections)
  const assets = useLibrary((state) => state.assets)
  const createCollection = useLibrary((state) => state.createCollection)
  const deleteCollection = useLibrary((state) => state.deleteCollection)
  const addAssetsToCollection = useLibrary((state) => state.addAssetsToCollection)

  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [dragOverId, setDragOverId] = useState<string | null>(null)
  const [query, setQuery] = useState('')

  const keyword = query.trim().toLowerCase()
  const matchedCollections = keyword
    ? collections.filter((collection) => collection.name.toLowerCase().includes(keyword))
    : collections

  useEffect(() => {
    if (!confirmId) return
    const timer = window.setTimeout(() => setConfirmId(null), 3000)
    return () => window.clearTimeout(timer)
  }, [confirmId])

  async function submit() {
    const id = await createCollection(name)
    if (id) {
      setName('')
      setCreating(false)
      setQuery('')
    }
  }

  return (
    <div className="collection-block">
      <div className="collection-head">
        <span>合集</span>
        <div className="collection-search">
          <Search size={11} />
          <input
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                if (query) setQuery('')
                else event.currentTarget.blur()
              }
            }}
            placeholder="搜索合集"
            aria-label="搜索合集"
          />
          {query && (
            <button
              className="collection-search-clear"
              type="button"
              onClick={() => setQuery('')}
              title="清除搜索"
              aria-label="清除合集搜索"
            >
              ×
            </button>
          )}
        </div>
        <button
          className="collection-add"
          type="button"
          onClick={() => setCreating((value) => !value)}
          title="新建合集"
        >
          +
        </button>
      </div>

      {creating && (
        <div className="collection-create">
          <input
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                void submit()
              }
              if (event.key === 'Escape') {
                setCreating(false)
                setName('')
              }
            }}
            placeholder="合集名称"
          />
          <button type="button" onClick={() => void submit()}>
            建
          </button>
        </div>
      )}

      <div className="collection-list">
        {collections.length === 0 && <span className="collection-empty">还没有合集</span>}
        {collections.length > 0 && matchedCollections.length === 0 && (
          <span className="collection-empty">没有匹配的合集</span>
        )}
        {matchedCollections.map((collection) => {
          const count = assets.filter((asset) =>
            (asset.collectionIds ?? []).includes(collection.id)
          ).length
          const active = activeId === collection.id
          return (
            <div
              className={`collection-row ${active ? 'active' : ''} ${
                dragOverId === collection.id ? 'drag-over' : ''
              }`}
              key={collection.id}
              onDragOver={(event) => {
                if (!dropEnabled || !hasAssetDrag(event.dataTransfer)) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                setDragOverId(collection.id)
              }}
              onDragLeave={(event) => {
                const related = event.relatedTarget
                if (related instanceof Node && event.currentTarget.contains(related)) return
                setDragOverId((current) =>
                  current === collection.id ? null : current
                )
              }}
              onDrop={(event) => {
                if (!dropEnabled) return
                const ids = readAssetDragIds(event.dataTransfer)
                if (ids.length === 0) return
                event.preventDefault()
                setDragOverId(null)
                void addAssetsToCollection(ids, collection.id)
              }}
            >
              <button
                className="collection-main"
                type="button"
                onClick={() => onSelect(active ? null : collection.id)}
              >
                <span className="collection-name">{collection.name}</span>
                <span className="collection-count">{count}</span>
              </button>
              <button
                className={`collection-del ${confirmId === collection.id ? 'confirm' : ''}`}
                type="button"
                onClick={() => {
                  if (confirmId === collection.id) {
                    void deleteCollection(collection.id)
                    if (active) onSelect(null)
                    setConfirmId(null)
                  } else {
                    setConfirmId(collection.id)
                  }
                }}
                title={confirmId === collection.id ? '再次点击确认删除' : '删除合集'}
              >
                {confirmId === collection.id ? '确认' : '×'}
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
