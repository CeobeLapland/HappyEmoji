import { useEffect, useMemo, useState, type DragEvent, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, Search } from 'lucide-react'
import { buildCollectionTree, collectionSubtreeIds } from '../lib/collectionTree'
import { hasAssetDrag, readAssetDragIds } from '../lib/drag'
import { useLibrary } from '../lib/library'
import type { CollectionTreeMode } from '../lib/prefs'

type Props = {
  activeId: string | null
  onSelect: (id: string | null) => void
  dropEnabled: boolean
  treeMode: CollectionTreeMode
}

const COLLECTION_DRAG_TYPE = 'application/x-happyemoji-collection'

function hasCollectionDrag(dataTransfer: DataTransfer): boolean {
  return Array.from(dataTransfer.types ?? []).includes(COLLECTION_DRAG_TYPE)
}

export default function SidebarCollections({
  activeId,
  onSelect,
  dropEnabled,
  treeMode
}: Props) {
  const treeEnabled = treeMode === 'tree'
  const collections = useLibrary((state) => state.collections)
  const assets = useLibrary((state) => state.assets)
  const createCollection = useLibrary((state) => state.createCollection)
  const deleteCollection = useLibrary((state) => state.deleteCollection)
  const setCollectionParent = useLibrary((state) => state.setCollectionParent)
  const addAssetsToCollection = useLibrary((state) => state.addAssetsToCollection)

  const [creating, setCreating] = useState<{ parentId: string | null } | null>(null)
  const [name, setName] = useState('')
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [dragOverId, setDragOverId] = useState<string | null>(null)
  const [collectionDragId, setCollectionDragId] = useState<string | null>(null)
  const [rootDragOver, setRootDragOver] = useState(false)
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())

  const keyword = query.trim().toLowerCase()
  const tree = useMemo(() => buildCollectionTree(collections), [collections])
  const collectionById = useMemo(
    () => new Map(collections.map((collection) => [collection.id, collection])),
    [collections]
  )

  const subtreeCounts = useMemo(() => {
    const direct = new Map<string, Set<string>>()
    for (const asset of assets) {
      for (const collectionId of new Set(asset.collectionIds ?? [])) {
        const bucket = direct.get(collectionId)
        if (bucket) bucket.add(asset.id)
        else direct.set(collectionId, new Set([asset.id]))
      }
    }
    const memo = new Map<string, Set<string>>()
    const compute = (id: string): Set<string> => {
      const cached = memo.get(id)
      if (cached) return cached
      const bucket = new Set<string>(direct.get(id) ?? [])
      for (const child of tree.childrenById.get(id) ?? []) {
        for (const assetId of compute(child)) bucket.add(assetId)
      }
      memo.set(id, bucket)
      return bucket
    }
    const counts = new Map<string, number>()
    for (const collection of collections) {
      counts.set(collection.id, compute(collection.id).size)
    }
    return counts
  }, [assets, collections, tree])

  const directCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const asset of assets) {
      for (const collectionId of new Set(asset.collectionIds ?? [])) {
        counts.set(collectionId, (counts.get(collectionId) ?? 0) + 1)
      }
    }
    return counts
  }, [assets])

  const matchedIds = useMemo(() => {
    if (!keyword) return null
    if (!treeEnabled) {
      return new Set(
        collections
          .filter((collection) => collection.name.toLowerCase().includes(keyword))
          .map((collection) => collection.id)
      )
    }
    const visible = new Set<string>()
    for (const collection of collections) {
      if (!collection.name.toLowerCase().includes(keyword)) continue
      visible.add(collection.id)
      let parent = tree.parentById.get(collection.id) ?? null
      while (parent) {
        visible.add(parent)
        parent = tree.parentById.get(parent) ?? null
      }
      for (const id of collectionSubtreeIds(collections, collection.id)) visible.add(id)
    }
    return visible
  }, [collections, keyword, tree, treeEnabled])

  useEffect(() => {
    if (!confirmId) return
    const timer = window.setTimeout(() => setConfirmId(null), 3000)
    return () => window.clearTimeout(timer)
  }, [confirmId])

  function startCreate(parentId: string | null) {
    setCreating({ parentId })
    setName('')
    setQuery('')
    if (!parentId) return
    setCollapsed((current) => {
      if (!current.has(parentId)) return current
      const next = new Set(current)
      next.delete(parentId)
      return next
    })
  }

  function cancelCreate() {
    setCreating(null)
    setName('')
  }

  async function submit() {
    const value = name.trim()
    if (!value) return
    const id = await createCollection(value, creating?.parentId ?? null)
    if (id) {
      setName('')
      setCreating(null)
      setQuery('')
    }
  }

  function toggleCollapsed(id: string) {
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function dropCollection(event: DragEvent<HTMLDivElement>, parentId: string | null) {
    if (!dropEnabled) return
    const draggedId = event.dataTransfer.getData(COLLECTION_DRAG_TYPE)
    event.preventDefault()
    event.stopPropagation()
    setDragOverId(null)
    setRootDragOver(false)
    setCollectionDragId(null)
    if (!draggedId || draggedId === parentId) return
    void setCollectionParent(draggedId, parentId)
  }

  function renderCreateForm(parentId: string | null, depth = 0): ReactNode {
    const parentName = parentId ? collectionById.get(parentId)?.name : null
    return (
      <div
        className="collection-create"
        key={`create-${parentId ?? 'root'}`}
        style={{ paddingLeft: `${8 + depth * 14}px` }}
      >
        {parentName && (
          <span className="collection-create-hint">在「{parentName}」下新建子合集</span>
        )}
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
              cancelCreate()
            }
          }}
          placeholder={parentName ? '子合集名称' : '合集名称'}
        />
        <button type="button" onClick={() => void submit()}>
          建
        </button>
      </div>
    )
  }

  function renderNode(id: string, depth: number): ReactNode {
    const collection = collectionById.get(id)
    if (!collection) return null
    if (matchedIds && !matchedIds.has(id)) return null

    const children = (tree.childrenById.get(id) ?? []).filter(
      (childId) => !matchedIds || matchedIds.has(childId)
    )
    const hasChildren = treeEnabled && children.length > 0
    const collapsedNow = treeEnabled && !keyword && collapsed.has(id)
    const active = activeId === id
    const count = (treeEnabled ? subtreeCounts.get(id) : directCounts.get(id)) ?? 0
    const nested = treeEnabled && Boolean(tree.parentById.get(id))

    return (
      <div className="collection-node" key={id}>
        <div
          className={`collection-row ${active ? 'active' : ''} ${
            dragOverId === id ? 'drag-over' : ''
          } ${treeEnabled && collectionDragId === id ? 'dragging' : ''}`}
          style={{ paddingLeft: treeEnabled ? `${depth * 14}px` : '0px' }}
          onDragOver={(event) => {
            const collectionDrag = treeEnabled && hasCollectionDrag(event.dataTransfer)
            const assetDrag = dropEnabled && hasAssetDrag(event.dataTransfer)
            if (!collectionDrag && !assetDrag) return
            if (collectionDrag && collectionDragId === id) return
            event.preventDefault()
            event.stopPropagation()
            event.dataTransfer.dropEffect = 'move'
            setRootDragOver(false)
            setDragOverId(id)
          }}
          onDragLeave={(event) => {
            const related = event.relatedTarget
            if (related instanceof Node && event.currentTarget.contains(related)) return
            setDragOverId((current) => (current === id ? null : current))
          }}
          onDrop={(event) => {
            if (treeEnabled && hasCollectionDrag(event.dataTransfer)) {
              dropCollection(event, id)
              return
            }
            if (!dropEnabled) return
            const ids = readAssetDragIds(event.dataTransfer)
            if (ids.length === 0) return
            event.preventDefault()
            event.stopPropagation()
            setDragOverId(null)
            void addAssetsToCollection(ids, id)
          }}
        >
          {treeEnabled &&
            (hasChildren ? (
              <button
                className="collection-toggle"
                type="button"
                title={collapsedNow ? '展开子合集' : '收起子合集'}
                aria-label={collapsedNow ? '展开子合集' : '收起子合集'}
                aria-expanded={!collapsedNow}
                onClick={() => toggleCollapsed(id)}
              >
                {collapsedNow ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
              </button>
            ) : (
              <span className="collection-toggle-spacer" aria-hidden="true" />
            ))}

          <button
            className="collection-main"
            type="button"
            draggable={dropEnabled && treeEnabled}
            title={
              hasChildren
                ? `筛选「${collection.name}」及其子合集（共 ${count} 张）`
                : `筛选「${collection.name}」（${count} 张）`
            }
            onClick={() => onSelect(active ? null : id)}
            onDragStart={(event) => {
              if (!dropEnabled || !treeEnabled) {
                event.preventDefault()
                return
              }
              event.stopPropagation()
              event.dataTransfer.setData(COLLECTION_DRAG_TYPE, id)
              event.dataTransfer.effectAllowed = 'move'
              setCollectionDragId(id)
            }}
            onDragEnd={() => {
              setCollectionDragId(null)
              setDragOverId(null)
              setRootDragOver(false)
            }}
          >
            <span className="collection-name">{collection.name}</span>
            <span className="collection-count">{count}</span>
          </button>

          <div className="collection-actions">
            {treeEnabled && (
              <button
                className="collection-act"
                type="button"
                title={`在「${collection.name}」下新建子合集`}
                onClick={() => startCreate(id)}
              >
                +
              </button>
            )}
            {nested && (
              <button
                className="collection-act"
                type="button"
                title="移到顶层"
                onClick={() => void setCollectionParent(id, null)}
              >
                ↰
              </button>
            )}
            <button
              className={`collection-del ${confirmId === id ? 'confirm' : ''}`}
              type="button"
              onClick={() => {
                if (confirmId === id) {
                  void deleteCollection(id)
                  if (active) onSelect(null)
                  setConfirmId(null)
                } else {
                  setConfirmId(id)
                }
              }}
              title={confirmId === id ? '再次点击确认删除' : '删除合集'}
            >
              {confirmId === id ? '确认' : '×'}
            </button>
          </div>
        </div>

        {treeEnabled && creating?.parentId === id && renderCreateForm(id, depth + 1)}

        {hasChildren && !collapsedNow && (
          <div className="collection-children">
            {children.map((childId) => renderNode(childId, depth + 1))}
          </div>
        )}
      </div>
    )
  }

  const rootIds = treeEnabled ? tree.roots : collections.map((collection) => collection.id)
  const visibleRoots = rootIds.filter((id) => !matchedIds || matchedIds.has(id))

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
          onClick={() => {
            if (creating && creating.parentId === null) cancelCreate()
            else startCreate(null)
          }}
          title="新建合集"
        >
          +
        </button>
      </div>

      {creating && creating.parentId === null && renderCreateForm(null)}

      <div
        className={`collection-list ${
          treeEnabled && rootDragOver ? 'collection-root-drop' : ''
        }`}
        onDragOver={(event) => {
          if (!dropEnabled || !treeEnabled || !hasCollectionDrag(event.dataTransfer)) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'move'
          setRootDragOver(true)
        }}
        onDragLeave={(event) => {
          const related = event.relatedTarget
          if (related instanceof Node && event.currentTarget.contains(related)) return
          setRootDragOver(false)
        }}
        onDrop={(event) => {
          if (treeEnabled && hasCollectionDrag(event.dataTransfer)) dropCollection(event, null)
        }}
      >
        {collections.length === 0 && <span className="collection-empty">还没有合集</span>}
        {collections.length > 0 && visibleRoots.length === 0 && (
          <span className="collection-empty">没有匹配的合集</span>
        )}
        {visibleRoots.map((id) => renderNode(id, 0))}
      </div>
    </div>
  )
}
