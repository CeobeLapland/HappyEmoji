import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent
} from 'react'
import { Image as ImageIcon, Layers, Search, Trash2, X } from 'lucide-react'
import { Thumb } from './AssetGrid'
import { platform } from '../platform'
import { useLibrary } from '../lib/library'
import { detectImageMime, displayName, mimeOf } from '../lib/image'
import {
  computeDHash,
  DUPLICATE_DISTANCE,
  groupSimilarAssets,
  rankSimilarAssets,
  SIMILAR_DISTANCE,
  similarityPercent,
  type SimilarGroup
} from '../lib/similar'

type Props = {
  onClose: () => void
  onOpenAsset: (id: string) => void
  embedded?: boolean
}

type Query = {
  name: string
  phash: string
  url: string
}

export default function SimilarFinder({ onClose, onOpenAsset, embedded = false }: Props) {
  const assets = useLibrary((state) => state.assets)
  const ensurePhashes = useLibrary((state) => state.ensurePhashes)
  const phashProgress = useLibrary((state) => state.phashProgress)
  const trashAsset = useLibrary((state) => state.trashAsset)
  const notify = useLibrary((state) => state.notify)

  const [mode, setMode] = useState<'search' | 'organize'>('search')
  const [query, setQuery] = useState<Query | null>(null)
  const [queryBusy, setQueryBusy] = useState(false)
  const [error, setError] = useState('')
  const [groups, setGroups] = useState<SimilarGroup[]>([])
  const [scanning, setScanning] = useState(false)
  const [scanned, setScanned] = useState(false)

  const panelRef = useRef<HTMLDivElement>(null)
  const queryUrlRef = useRef<string | null>(null)
  const busyRef = useRef(false)

  useEffect(() => {
    panelRef.current?.focus()
    void ensurePhashes()
    return () => {
      if (queryUrlRef.current) URL.revokeObjectURL(queryUrlRef.current)
    }
  }, [ensurePhashes])

  const ranked = useMemo(() => {
    if (!query) return []
    return rankSimilarAssets(assets, query.phash, { limit: 24, maxDistance: 64 })
  }, [assets, query])

  const matches = ranked.filter((match) => match.distance <= SIMILAR_DISTANCE)
  const closest = ranked.slice(0, 6)

  async function loadBlob(blob: Blob, name: string): Promise<void> {
    if (busyRef.current) return
    busyRef.current = true
    setQueryBusy(true)
    setError('')
    try {
      const phash = await computeDHash(blob)
      if (queryUrlRef.current) URL.revokeObjectURL(queryUrlRef.current)
      const url = URL.createObjectURL(blob)
      queryUrlRef.current = url
      setQuery({ name: displayName(name), phash, url })
    } catch {
      setError('这张图暂时无法解析，请用 PNG / JPG / GIF / WebP')
    } finally {
      busyRef.current = false
      setQueryBusy(false)
    }
  }

  async function pickQuery(): Promise<void> {
    try {
      const picked = await platform.pickImages()
      if (picked.length === 0) return
      const file = picked[0]
      const mime = mimeOf(file.name) ?? detectImageMime(file.data) ?? 'image/png'
      const blob = new Blob([new Uint8Array(file.data)], { type: mime })
      await loadBlob(blob, file.name)
    } catch (pickError) {
      setError(pickError instanceof Error ? pickError.message : '选择图片失败')
    }
  }

  async function handleDrop(event: DragEvent<HTMLDivElement>): Promise<void> {
    event.preventDefault()
    const file = event.dataTransfer.files?.[0]
    if (!file) return
    if (file.type && !file.type.startsWith('image/')) {
      setError('请拖入图片文件')
      return
    }
    await loadBlob(file, file.name)
  }

  function handlePaste(event: ClipboardEvent<HTMLDivElement>): void {
    const item = Array.from(event.clipboardData.items).find((entry) =>
      entry.type.startsWith('image/')
    )
    const file = item?.getAsFile()
    if (!file) return
    event.preventDefault()
    void loadBlob(file, '剪贴板图片.png')
  }

  function handleDropKey(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      void pickQuery()
    }
  }

  async function scanGroups(): Promise<void> {
    setScanning(true)
    setError('')
    try {
      await ensurePhashes()
      setGroups(groupSimilarAssets(useLibrary.getState().assets, DUPLICATE_DISTANCE))
      setScanned(true)
    } catch {
      setError('扫描失败，请重试')
    } finally {
      setScanning(false)
    }
  }

  async function removeFromGroup(id: string): Promise<void> {
    try {
      await trashAsset(id)
      setGroups((current) =>
        current
          .map((group) => ({
            ...group,
            items: group.items.filter((item) => item.asset.id !== id)
          }))
          .filter((group) => group.items.length > 1)
      )
      notify('已移入回收站')
    } catch {
      notify('移入回收站失败，请重试')
    }
  }

  return (
    <div
      className={embedded ? 'page-embed' : 'settings-overlay'}
      onMouseDown={
        embedded
          ? undefined
          : (event) => {
              if (event.target === event.currentTarget) onClose()
            }
      }
    >
      <div
        className="settings-panel similar-panel"
        ref={panelRef}
        tabIndex={-1}
        onPaste={handlePaste}
      >
        <div className="settings-head">
          <div>
            <h2>找相似</h2>
            <p className="similar-sub">
              本地感知哈希，不上传图片；适合找重复图与同系列表情，不做语义搜索。
            </p>
          </div>
          <button className="icon-button" type="button" title="关闭找相似" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="similar-tabs">
          <button
            className={mode === 'search' ? 'active' : ''}
            type="button"
            onClick={() => setMode('search')}
          >
            <Search size={14} />
            以图搜图
          </button>
          <button
            className={mode === 'organize' ? 'active' : ''}
            type="button"
            onClick={() => setMode('organize')}
          >
            <Layers size={14} />
            相似图整理
          </button>
        </div>

        {phashProgress && (
          <div className="similar-progress">
            正在建立相似索引 {phashProgress.done}/{phashProgress.total}…
          </div>
        )}
        {error && <div className="community-error">{error}</div>}

        {mode === 'search' ? (
          <>
            <div
              className={`similar-drop ${query ? 'has-query' : ''}`}
              role="button"
              tabIndex={0}
              onClick={() => void pickQuery()}
              onKeyDown={handleDropKey}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => void handleDrop(event)}
            >
              {query ? (
                <>
                  <img src={query.url} alt="" />
                  <div>
                    <strong>{query.name}</strong>
                    <span>点击换一张，或把图片拖进来</span>
                  </div>
                </>
              ) : (
                <>
                  <ImageIcon size={26} />
                  <strong>{queryBusy ? '正在解析…' : '选一张图，或把图片拖到这里'}</strong>
                  <span>支持 PNG / JPG / GIF / WebP；也可以直接 Ctrl+V 粘贴</span>
                </>
              )}
            </div>

            {query && (
              <div className="similar-results-wrap">
                <div className="similar-result-title">
                  {matches.length > 0
                    ? `找到 ${matches.length} 张相似表情`
                    : '没有明显相似的表情'}
                  {matches.length === 0 && closest.length > 0 ? '，最接近的是：' : ''}
                </div>
                <div className="similar-results">
                  {(matches.length > 0 ? matches : closest).map(({ asset: item, distance }) => (
                    <button
                      type="button"
                      className="similar-result"
                      key={item.id}
                      title={item.name}
                      onClick={() => {
                        onOpenAsset(item.id)
                        onClose()
                      }}
                    >
                      <span className="similar-result-thumb">
                        <Thumb id={item.id} />
                      </span>
                      <span className="similar-result-name">{item.name}</span>
                      <span className="similar-result-score">
                        {similarityPercent(distance)}%
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="similar-organize-head">
              <p>按感知哈希找出近似重复的表情，保留一张，把多余的移入回收站。</p>
              <button
                className="profile-btn primary"
                type="button"
                disabled={scanning}
                onClick={() => void scanGroups()}
              >
                {scanning ? '扫描中…' : '扫描相似图'}
              </button>
            </div>

            {!scanned ? null : groups.length === 0 ? (
              <p className="detail-hint">没有发现相似图。</p>
            ) : (
              <div className="similar-groups">
                {groups.map((group, index) => (
                  <div className="similar-group" key={group.items[0].asset.id}>
                    <div className="similar-group-head">
                      <strong>
                        第 {index + 1} 组 · {group.items.length} 张
                      </strong>
                      <span>第一张作为基准，点垃圾桶移入回收站</span>
                    </div>
                    <div className="similar-group-items">
                      {group.items.map(({ asset: item, distance }) => (
                        <div
                          className={`similar-group-item ${distance === 0 ? 'rep' : ''}`}
                          key={item.id}
                        >
                          <button
                            type="button"
                            className="similar-group-thumb"
                            title={item.name}
                            onClick={() => {
                              onOpenAsset(item.id)
                              onClose()
                            }}
                          >
                            <Thumb id={item.id} />
                          </button>
                          <span className="similar-group-name">{item.name}</span>
                          <span className="similar-group-score">
                            {distance === 0 ? '基准' : `${similarityPercent(distance)}%`}
                          </span>
                          {distance > 0 && (
                            <button
                              type="button"
                              className="similar-group-remove"
                              title="移入回收站"
                              onClick={() => void removeFromGroup(item.id)}
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
