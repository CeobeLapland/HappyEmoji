import { useEffect, useMemo, useState } from 'react'
import { Search, X } from 'lucide-react'
import {
  EMOJI_CATEGORIES,
  EMOJI_ITEMS,
  type EmojiCategoryKey,
  type EmojiItem
} from '../lib/emojiCatalog'
import {
  emojiPreviewUrl,
  emojiSearchText,
  emojiStickerName,
  EMOJI_STICKER_TAG,
  renderEmojiPng,
  type EmojiStickerBackground,
  type EmojiStickerSize
} from '../lib/emoji'
import { useLibrary } from '../lib/library'

type Props = {
  onClose: () => void
  embedded?: boolean
}

const PAGE_SIZE = 120
const SEARCH_ITEMS = EMOJI_ITEMS.map((item) => ({ item, text: emojiSearchText(item) }))

export default function EmojiStudio({ embedded = false }: Props) {
  const saveStickerBatch = useLibrary((state) => state.saveStickerBatch)
  const notify = useLibrary((state) => state.notify)

  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<'all' | EmojiCategoryKey>('all')
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [size, setSize] = useState<EmojiStickerSize>(240)
  const [background, setBackground] = useState<EmojiStickerBackground>('transparent')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState('')

  const normalizedQuery = query.trim().toLowerCase()
  const tokens = useMemo(
    () => normalizedQuery.split(/\s+/).filter(Boolean),
    [normalizedQuery]
  )

  const filtered = useMemo(() => {
    if (tokens.length > 0) {
      return SEARCH_ITEMS.filter(({ text }) => tokens.every((token) => text.includes(token))).map(
        ({ item }) => item
      )
    }
    if (category === 'all') return EMOJI_ITEMS
    return EMOJI_ITEMS.filter((item) => item.category === category)
  }, [tokens, category])

  useEffect(() => {
    setVisibleCount(PAGE_SIZE)
  }, [normalizedQuery, category])

  const visibleItems = filtered.slice(0, visibleCount)
  const selectedItems = useMemo(
    () => EMOJI_ITEMS.filter((item) => selected.has(item.id)),
    [selected]
  )
  const allFilteredSelected =
    filtered.length > 0 && filtered.every((item) => selected.has(item.id))

  function toggleItem(id: string): void {
    if (busy) return
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleFiltered(): void {
    if (busy) return
    setSelected((prev) => {
      const next = new Set(prev)
      if (allFilteredSelected) {
        for (const item of filtered) next.delete(item.id)
      } else {
        for (const item of filtered) next.add(item.id)
      }
      return next
    })
  }

  function clearSelection(): void {
    if (busy) return
    setSelected(new Set())
  }

  async function generate(): Promise<void> {
    if (busy || selectedItems.length === 0) return
    setBusy(true)
    setError('')
    setProgress({ done: 0, total: selectedItems.length })

    const files: { blob: Blob; name: string }[] = []
    let renderFailed = 0

    try {
      for (let index = 0; index < selectedItems.length; index += 1) {
        const item = selectedItems[index]
        try {
          const blob = await renderEmojiPng(item, { size, background })
          files.push({ blob, name: emojiStickerName(item) })
        } catch {
          renderFailed += 1
        }
        setProgress({ done: index + 1, total: selectedItems.length })
      }

      if (files.length === 0) {
        setError('生成失败，请重试')
        return
      }

      const result = await saveStickerBatch(files, EMOJI_STICKER_TAG)
      if (renderFailed > 0) {
        notify(`已生成 ${result.added} 张，另有 ${renderFailed} 张渲染失败`)
      }
      if (renderFailed === 0 && result.failed === 0) {
        setSelected(new Set())
      }
      if (result.failed > 0) {
        setError(`有 ${result.failed} 张写入失败，可重试`)
      }
    } catch (generateError) {
      setError(generateError instanceof Error ? generateError.message : '生成失败，请重试')
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }

  const rootClass = embedded ? 'page-embed emoji-studio' : 'emoji-studio'

  return (
    <div className={rootClass}>
      <div className="emoji-controls">
        <div className="emoji-search-row">
          <div className="emoji-search">
            <Search size={14} />
            <input
              type="text"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                if (event.target.value.trim()) setCategory('all')
              }}
              placeholder="搜索 Emoji：中文名 / 英文 / 关键词，如 猫、笑、fire"
              aria-label="搜索 Emoji"
            />
            {query && (
              <button
                className="emoji-search-clear"
                type="button"
                onClick={() => setQuery('')}
                title="清除搜索"
                aria-label="清除 Emoji 搜索"
              >
                <X size={12} />
              </button>
            )}
          </div>
          <span className="emoji-count">
            {normalizedQuery ? `找到 ${filtered.length} 个` : `共 ${filtered.length} 个`}
          </span>
        </div>

        <div className="emoji-cats" role="group" aria-label="Emoji 分类">
          {EMOJI_CATEGORIES.map((option) => {
            const active = category === option.key
            return (
              <button
                key={option.key}
                className={`emoji-cat ${active ? 'active' : ''}`}
                type="button"
                onClick={() => {
                  setCategory(option.key)
                  setQuery('')
                }}
                aria-pressed={active}
              >
                {option.label}
              </button>
            )
          })}
        </div>

        <div className="emoji-options">
          <div className="emoji-option">
            <span>尺寸</span>
            <div className="emoji-seg" role="group" aria-label="输出尺寸">
              {([240, 512] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  className={size === value ? 'active' : ''}
                  onClick={() => setSize(value)}
                  aria-pressed={size === value}
                  disabled={busy}
                >
                  {value === 240 ? '240 · 微信' : '512 · 高清'}
                </button>
              ))}
            </div>
          </div>
          <div className="emoji-option">
            <span>背景</span>
            <div className="emoji-seg" role="group" aria-label="背景">
              {(
                [
                  { value: 'transparent', label: '透明' },
                  { value: 'white', label: '白色' }
                ] as const
              ).map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={background === option.value ? 'active' : ''}
                  onClick={() => setBackground(option.value)}
                  aria-pressed={background === option.value}
                  disabled={busy}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="emoji-grid-wrap">
        {filtered.length === 0 ? (
          <div className="emoji-empty">没有找到匹配的 Emoji，换个关键词试试</div>
        ) : (
          <>
            <div className="emoji-grid">
              {visibleItems.map((item: EmojiItem) => {
                const active = selected.has(item.id)
                return (
                  <button
                    key={item.id}
                    className={`emoji-card ${active ? 'selected' : ''}`}
                    type="button"
                    title={`${item.label} · ${item.emoji}`}
                    onClick={() => toggleItem(item.id)}
                    disabled={busy}
                    aria-pressed={active}
                  >
                    <span className="emoji-card-img">
                      <img
                        src={emojiPreviewUrl(item)}
                        alt={item.label}
                        draggable={false}
                      />
                      {active && <span className="emoji-card-check">✓</span>}
                    </span>
                    <span className="emoji-card-label">{item.label}</span>
                  </button>
                )
              })}
            </div>
            {visibleCount < filtered.length && (
              <div className="emoji-more">
                <button
                  className="filter-btn"
                  type="button"
                  onClick={() => setVisibleCount((value) => value + PAGE_SIZE)}
                >
                  加载更多（剩余 {filtered.length - visibleCount} 个）
                </button>
              </div>
            )}
          </>
        )}
      </div>

      <div className="emoji-actionbar">
        <div className="emoji-selected">
          {busy && progress ? (
            <strong>
              正在生成 {progress.done}/{progress.total}…
            </strong>
          ) : (
            <>
              <strong>已选 {selected.size} 个</strong>
              <span>
                将生成 {size}×{size} PNG，自动打「{EMOJI_STICKER_TAG}」标签并入库
              </span>
            </>
          )}
          {error && <span className="emoji-error">{error}</span>}
        </div>
        <div className="emoji-actions">
          <button
            className="filter-btn"
            type="button"
            onClick={toggleFiltered}
            disabled={busy || filtered.length === 0}
            title={`全选当前筛选结果（${filtered.length} 个）`}
          >
            {allFilteredSelected ? '取消当前' : '全选当前'}
          </button>
          <button
            className="filter-btn"
            type="button"
            onClick={clearSelection}
            disabled={busy || selected.size === 0}
          >
            清空
          </button>
          <button
            className="primary"
            type="button"
            onClick={() => void generate()}
            disabled={busy || selected.size === 0}
            aria-busy={busy}
          >
            {busy && progress
              ? `生成中 ${progress.done}/${progress.total}…`
              : `生成${selected.size > 0 ? ` ${selected.size} 张` : ''} PNG`}
          </button>
        </div>
      </div>

      <p className="emoji-attribution">
        素材：Twemoji（CC-BY 4.0，jdecked/twemoji）· 中文名称与关键词来自 emojibase-data（MIT），全部离线内置。
      </p>
    </div>
  )
}
