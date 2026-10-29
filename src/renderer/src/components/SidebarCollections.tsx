import { useEffect, useState } from 'react'
import { hasDraggableAsset, readDraggableAssetIds } from '../lib/drag'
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
    }
  }

  return (
    <div className="collection-block">
      <div className="collection-head">
        <span>合集</span>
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
        {collections.map((collection) => {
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
                if (!dropEnabled || !hasDraggableAsset(event.dataTransfer)) return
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
                const ids = readDraggableAssetIds(event.dataTransfer)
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
