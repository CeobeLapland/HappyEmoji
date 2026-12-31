import { useEffect, useState } from 'react'
import { Film, LayoutGrid, Sparkles, Type, X } from 'lucide-react'
import { useLibrary } from '../lib/library'
import BatchPanel from './BatchPanel'
import CollageDialog from './CollageDialog'
import EmojiSetDialog from './EmojiSetDialog'
import GifMakerDialog from './GifMakerDialog'

type Props = {
  selectedIds: string[]
  filteredIds: string[]
  allFavorite: boolean
  inTrash?: boolean
  onSendToAi?: (ids: string[]) => void
  onSelectAll: () => void
  onDone: () => void
  onCreatedAsset: (id: string) => void
}

export default function BatchBar({
  selectedIds,
  filteredIds,
  allFavorite,
  inTrash = false,
  onSendToAi,
  onSelectAll,
  onDone,
  onCreatedAsset
}: Props) {
  const collections = useLibrary((state) => state.collections)
  const batchAddTag = useLibrary((state) => state.batchAddTag)
  const batchRemoveTag = useLibrary((state) => state.batchRemoveTag)
  const batchSetFavorite = useLibrary((state) => state.batchSetFavorite)
  const batchTrash = useLibrary((state) => state.batchTrash)
  const restoreAssets = useLibrary((state) => state.restoreAssets)
  const deleteAssets = useLibrary((state) => state.deleteAssets)
  const addAssetsToCollection = useLibrary((state) => state.addAssetsToCollection)

  const [tag, setTag] = useState('')
  const [collectionId, setCollectionId] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [batchOpen, setBatchOpen] = useState(false)
  const [gifOpen, setGifOpen] = useState(false)
  const [setOpen, setSetOpen] = useState(false)
  const [collageOpen, setCollageOpen] = useState(false)

  useEffect(() => {
    if (!confirmDelete) return
    const timer = window.setTimeout(() => setConfirmDelete(false), 3000)
    return () => window.clearTimeout(timer)
  }, [confirmDelete])

  const none = selectedIds.length === 0
  const allSelected = filteredIds.length > 0 && selectedIds.length === filteredIds.length

  async function addTag() {
    const value = tag.trim()
    if (!value || none) return
    await batchAddTag(selectedIds, value)
    setTag('')
  }

  async function removeTag() {
    const value = tag.trim()
    if (!value || none) return
    await batchRemoveTag(selectedIds, value)
    setTag('')
  }

  async function toggleFavorite() {
    if (none) return
    await batchSetFavorite(selectedIds, !allFavorite)
  }

  async function addToCollection() {
    if (!collectionId || none) return
    await addAssetsToCollection(selectedIds, collectionId)
    setCollectionId('')
  }

  async function handleDelete() {
    if (none) return
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    await batchTrash(selectedIds)
    setConfirmDelete(false)
    onDone()
  }

  async function handleRestore() {
    if (none) return
    await restoreAssets(selectedIds)
    onDone()
  }

  async function handlePurge() {
    if (none) return
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    await deleteAssets(selectedIds)
    setConfirmDelete(false)
    onDone()
  }

  return (
    <>
      <div className="batch-bar">
        <div className="batch-row">
          <span className="batch-count">已选 {selectedIds.length} 张</span>
          <button
            className="batch-btn"
            type="button"
            onClick={onSelectAll}
            disabled={filteredIds.length === 0}
          >
            {allSelected ? '取消全选' : '全选当前'}
          </button>
          {!inTrash && (
            <>
              <button
                className="batch-btn"
                type="button"
                onClick={() => setBatchOpen(true)}
                disabled={none}
              >
                批量处理
              </button>
              <button
                className="batch-btn"
                type="button"
                onClick={() => setGifOpen(true)}
                disabled={selectedIds.length < 2}
                title="选择 2 张以上图片后制作 GIF"
              >
                <Film size={12} />
                制作动图
              </button>
              <button
                className="batch-btn"
                type="button"
                onClick={() => setSetOpen(true)}
                disabled={none}
                title="给选中的底图批量加文案，生成一组套图"
              >
                <Type size={12} />
                制作套图
              </button>
              <button
                className="batch-btn"
                type="button"
                onClick={() => setCollageOpen(true)}
                disabled={none}
                title="把选中图片拼成 N×N 九宫格"
              >
                <LayoutGrid size={12} />
                拼图
              </button>
              {onSendToAi && (
                <button
                  className="batch-btn"
                  type="button"
                  onClick={() => onSendToAi(selectedIds)}
                  disabled={none}
                  title="把选中的图片作为参考图送进 AI 工坊（最多 2 张，切到参考图改图）"
                >
                  <Sparkles size={12} />
                  送 AI 改图
                </button>
              )}
            </>
          )}
          <button
            className="batch-btn ghost exit"
            type="button"
            onClick={onDone}
            title="退出多选（Esc）"
          >
            <X size={12} />
            退出多选
          </button>
        </div>

      <div className="batch-row">
        {inTrash ? (
          <>
            <button
              className="batch-btn solid"
              type="button"
              onClick={() => void handleRestore()}
              disabled={none}
            >
              恢复所选
            </button>
            <button
              className={`batch-btn danger ${confirmDelete ? 'confirming' : ''}`}
              type="button"
              onClick={() => void handlePurge()}
              disabled={none}
            >
              {confirmDelete ? '确认永久删除' : '永久删除'}
            </button>
            <span className="batch-hint">永久删除无法恢复，请确认后再点一次。</span>
          </>
        ) : (
          <>
            <input
              className="batch-input"
              value={tag}
              onChange={(event) => setTag(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  void addTag()
                }
              }}
              placeholder="标签名（可加可移除）"
              disabled={none}
            />
            <button
              className="batch-btn"
              type="button"
              onClick={() => void addTag()}
              disabled={none || !tag.trim()}
            >
              加标签
            </button>
            <button
              className="batch-btn"
              type="button"
              onClick={() => void removeTag()}
              disabled={none || !tag.trim()}
            >
              移除标签
            </button>
            <button
              className="batch-btn"
              type="button"
              onClick={() => void toggleFavorite()}
              disabled={none}
            >
              {allFavorite ? '取消收藏' : '收藏'}
            </button>
            <select
              className="batch-select"
              value={collectionId}
              onChange={(event) => setCollectionId(event.target.value)}
              disabled={none || collections.length === 0}
            >
              <option value="">
                {collections.length > 0 ? '选择合集' : '还没有合集'}
              </option>
              {collections.map((collection) => (
                <option key={collection.id} value={collection.id}>
                  {collection.name}
                </option>
              ))}
            </select>
            <button
              className="batch-btn"
              type="button"
              onClick={() => void addToCollection()}
              disabled={none || !collectionId}
            >
              加入
            </button>
            <button
              className={`batch-btn danger ${confirmDelete ? 'confirming' : ''}`}
              type="button"
              onClick={() => void handleDelete()}
              disabled={none}
            >
              {confirmDelete ? '确认删除' : '删除'}
            </button>
          </>
        )}
      </div>
      </div>

      {batchOpen && !inTrash && (
        <BatchPanel
          ids={selectedIds}
          onClose={() => setBatchOpen(false)}
          onDone={() => {
            setBatchOpen(false)
            onDone()
          }}
        />
      )}

      {gifOpen && !inTrash && (
        <GifMakerDialog
          ids={selectedIds}
          onClose={() => setGifOpen(false)}
          onCreated={(id) => {
            setGifOpen(false)
            onCreatedAsset(id)
          }}
        />
      )}

      {setOpen && !inTrash && (
        <EmojiSetDialog
          ids={selectedIds}
          onClose={() => setSetOpen(false)}
          onCreated={(id) => {
            setSetOpen(false)
            onCreatedAsset(id)
          }}
        />
      )}

      {collageOpen && !inTrash && (
        <CollageDialog
          ids={selectedIds}
          onClose={() => setCollageOpen(false)}
          onCreated={(id) => {
            setCollageOpen(false)
            onCreatedAsset(id)
          }}
        />
      )}
    </>
  )
}
