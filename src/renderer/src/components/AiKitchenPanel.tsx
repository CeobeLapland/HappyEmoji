import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Loader2, Pencil, Save, Search, Sparkles, X } from 'lucide-react'
import type { CloudSession } from '../lib/cloud'
import { blobToReferenceDataUrl, editAiImages, type AiStatus } from '../lib/ai'
import { AI_DEFAULT_NEGATIVE } from '../lib/aiPresets'
import { makeThumbDataUrl, processAiImage } from '../lib/aiPost'
import { addAiHistory, type AiHistoryMeta } from '../lib/aiDraft'
import { useLibrary } from '../lib/library'
import { emojiPreviewUrl, emojiSearchText, renderEmojiPng } from '../lib/emoji'
import {
  EMOJI_CATEGORIES,
  EMOJI_ITEMS,
  type EmojiCategoryKey,
  type EmojiItem
} from '../lib/emojiCatalog'
import {
  AI_KITCHEN_PRESETS,
  buildKitchenPrompt,
  findEmojiById,
  readKitchenPrefs,
  saveKitchenPrefs,
  type AiKitchenPreset
} from '../lib/aiKitchen'

type Props = {
  session: CloudSession | null
  status: AiStatus | null
  activeModel?: string
  onOpenEditor: (id: string) => void
  onHistoryChanged: () => void | Promise<void>
  onUsageChanged?: () => void
}

type KitchenResult = {
  blob: Blob
  url: string
  backgroundRemoved: boolean
  rawBlob: Blob
  savedId?: string
}

const PAGE_SIZE = 120
const KITCHEN_TAG = 'Emoji厨房'
const SEARCH_ITEMS = EMOJI_ITEMS.map((item) => ({ item, text: emojiSearchText(item) }))

function kitchenFileName(a: EmojiItem, b: EmojiItem, index: number): string {
  const clean = (value: string): string => value.replace(/[\\/:*?"<>|\s]+/g, '').slice(0, 10)
  return `Emoji厨房_${clean(a.label)}${clean(b.label)}_${index + 1}.png`
}

// Emoji 厨房：选两个 Twemoji 贴纸（主角 + 搭配 / 道具），AI 用一个改图请求把它们融合成新贴纸
export default function AiKitchenPanel({
  session,
  status,
  activeModel,
  onOpenEditor,
  onHistoryChanged,
  onUsageChanged
}: Props) {
  const saveExport = useLibrary((state) => state.saveExport)
  const addTag = useLibrary((state) => state.addTag)
  const notify = useLibrary((state) => state.notify)

  const [prefs] = useState(() => readKitchenPrefs())
  const [aId, setAId] = useState(prefs.aId)
  const [bId, setBId] = useState(prefs.bId)
  const [idea, setIdea] = useState(prefs.idea)
  const [count, setCount] = useState(prefs.count)

  const [pickerSlot, setPickerSlot] = useState<'a' | 'b' | null>(null)
  const [pickerQuery, setPickerQuery] = useState('')
  const [pickerCategory, setPickerCategory] = useState<'all' | EmojiCategoryKey>('all')
  const [pickerVisible, setPickerVisible] = useState(PAGE_SIZE)

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [progress, setProgress] = useState('')
  const [elapsedSec, setElapsedSec] = useState(0)
  const [results, setResults] = useState<KitchenResult[]>([])
  const [savingIndex, setSavingIndex] = useState<number | null>(null)
  const [savingAll, setSavingAll] = useState(false)
  const [zoomedUrl, setZoomedUrl] = useState<string | null>(null)

  const abortRef = useRef<AbortController | null>(null)
  const resultsRef = useRef<KitchenResult[]>([])

  const emojiA = findEmojiById(aId) ?? EMOJI_ITEMS[0]
  const emojiB = findEmojiById(bId) ?? EMOJI_ITEMS[1] ?? EMOJI_ITEMS[0]

  const editUnsupported = !status || status.capabilities.edit === false
  const maxRefs = status?.features?.maxRefImages ?? 2
  const refsUnsupported = maxRefs < 2
  const editSlow = status?.features?.editSlow ?? false
  const canGenerate = Boolean(session && status && !editUnsupported && !refsUnsupported && !busy)

  // 记住上次的选择，下次打开 / 刷新后还在
  useEffect(() => {
    saveKitchenPrefs({ aId, bId, idea, count })
  }, [aId, bId, idea, count])

  useEffect(() => {
    resultsRef.current = results
  }, [results])

  // 离开页签 / 卸载时取消请求并释放结果 URL
  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      for (const item of resultsRef.current) URL.revokeObjectURL(item.url)
    }
  }, [])

  // 生成中的已用时计时
  useEffect(() => {
    if (!busy) return
    const timer = window.setInterval(() => setElapsedSec((value) => value + 1), 1000)
    return () => window.clearInterval(timer)
  }, [busy])

  // 放大查看时 Esc 关闭
  useEffect(() => {
    if (!zoomedUrl) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setZoomedUrl(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [zoomedUrl])

  const filtered = useMemo(() => {
    const tokens = pickerQuery.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (tokens.length > 0) {
      return SEARCH_ITEMS.filter(({ text }) => tokens.every((token) => text.includes(token))).map(
        ({ item }) => item
      )
    }
    if (pickerCategory === 'all') return EMOJI_ITEMS
    return EMOJI_ITEMS.filter((item) => item.category === pickerCategory)
  }, [pickerQuery, pickerCategory])

  const visibleEmojis = filtered.slice(0, pickerVisible)

  function openPicker(slot: 'a' | 'b'): void {
    if (busy) return
    setPickerSlot(slot)
    setPickerQuery('')
    setPickerCategory('all')
    setPickerVisible(PAGE_SIZE)
  }

  function chooseEmoji(item: EmojiItem): void {
    if (pickerSlot === 'a') setAId(item.id)
    else if (pickerSlot === 'b') setBId(item.id)
    setPickerSlot(null)
  }

  function applyPreset(preset: AiKitchenPreset): void {
    if (busy) return
    setAId(preset.emojiA)
    setBId(preset.emojiB)
    setIdea(preset.idea)
    setPickerSlot(null)
    setError('')
  }

  function clearResults(): void {
    for (const item of resultsRef.current) URL.revokeObjectURL(item.url)
    resultsRef.current = []
    setResults([])
    setError('')
    setProgress('')
  }

  async function archiveKitchen(
    result: { provider: string; model: string; seed: number; durationMs: number },
    prompt: string,
    items: KitchenResult[]
  ): Promise<void> {
    try {
      const rawBlobs = items.map((item) => item.rawBlob)
      const thumbs = await Promise.all(rawBlobs.map((blob) => makeThumbDataUrl(blob, 160)))
      const item: AiHistoryMeta = {
        id: crypto.randomUUID(),
        createdAt: Date.now(),
        mode: 'edit',
        prompt: `[Emoji厨房] ${prompt}`,
        styleId: 'auto',
        negative: AI_DEFAULT_NEGATIVE,
        meta: {
          model: result.model,
          provider: result.provider,
          seed: result.seed,
          durationMs: result.durationMs
        },
        count: rawBlobs.length,
        thumbs
      }
      await addAiHistory(item, rawBlobs)
      await onHistoryChanged()
    } catch {
      // 历史归档失败不影响当前结果
    }
  }

  async function handleGenerate(): Promise<void> {
    if (busy || !canGenerate || !session || !status) return
    clearResults()
    const controller = new AbortController()
    abortRef.current = controller
    setBusy(true)
    setElapsedSec(0)
    setProgress('正在渲染 Emoji 素材…')
    const prompt = buildKitchenPrompt(emojiA, emojiB, idea)
    try {
      const [blobA, blobB] = await Promise.all([
        renderEmojiPng(emojiA, { size: 512, background: 'white' }),
        renderEmojiPng(emojiB, { size: 512, background: 'white' })
      ])
      const [refA, refB] = await Promise.all([
        blobToReferenceDataUrl(blobA, 512),
        blobToReferenceDataUrl(blobB, 512)
      ])
      if (controller.signal.aborted) throw new Error('已取消生成')
      setProgress('AI 正在融合两个元素…')
      const result = await editAiImages(
        session,
        {
          prompt,
          negative: AI_DEFAULT_NEGATIVE,
          count,
          provider: status.provider,
          model: activeModel,
          images: [refA, refB]
        },
        controller.signal
      )
      if (controller.signal.aborted) throw new Error('已取消生成')
      setProgress('正在去白底 / 描边…')
      const processed = await Promise.all(
        result.blobs.map(async (rawBlob) => ({
          rawBlob,
          ...(await processAiImage(rawBlob, {
            removeBackground: true,
            outline: 'white',
            outputSpec: 'square512'
          }))
        }))
      )
      if (controller.signal.aborted) throw new Error('已取消生成')
      const items: KitchenResult[] = processed.map((entry) => ({
        blob: entry.blob,
        url: URL.createObjectURL(entry.blob),
        backgroundRemoved: entry.backgroundRemoved,
        rawBlob: entry.rawBlob
      }))
      resultsRef.current = items
      setResults(items)
      setProgress('')
      onUsageChanged?.()
      void archiveKitchen(result, prompt, items)
    } catch (generateError) {
      const message = generateError instanceof Error ? generateError.message : '生成失败'
      if (message === '已取消生成') {
        setProgress('已取消生成（若为云端服务，已发出的请求可能仍会完成并计费）')
      } else {
        setError(message)
        setProgress('')
      }
    } finally {
      abortRef.current = null
      setBusy(false)
    }
  }

  async function saveOne(index: number): Promise<string | null> {
    const item = results[index]
    if (!item) return null
    if (item.savedId) return item.savedId
    const id = await saveExport(item.blob, kitchenFileName(emojiA, emojiB, index))
    await addTag(id, 'AI')
    await addTag(id, KITCHEN_TAG)
    setResults((previous) =>
      previous.map((entry, current) => (current === index ? { ...entry, savedId: id } : entry))
    )
    return id
  }

  async function handleSaveOne(index: number): Promise<void> {
    if (savingIndex !== null || savingAll || busy) return
    setError('')
    setSavingIndex(index)
    try {
      await saveOne(index)
      notify('已存入图库（标签：AI / Emoji厨房）')
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : '保存失败')
    } finally {
      setSavingIndex(null)
    }
  }

  async function handleSaveAll(): Promise<void> {
    if (savingIndex !== null || savingAll || busy) return
    const pending = results
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => !item.savedId)
    if (pending.length === 0) return
    setError('')
    setSavingAll(true)
    let saved = 0
    try {
      for (const { index } of pending) {
        try {
          await saveOne(index)
          saved += 1
        } catch {
          // 单张失败继续保存其余
        }
      }
      notify(saved > 0 ? `已入库 ${saved} 张 Emoji 厨房结果` : '保存失败，请重试')
    } finally {
      setSavingAll(false)
    }
  }

  async function handleEdit(index: number): Promise<void> {
    if (savingIndex !== null || savingAll || busy) return
    const existing = results[index]?.savedId
    if (existing) {
      onOpenEditor(existing)
      return
    }
    setError('')
    setSavingIndex(index)
    try {
      const id = await saveOne(index)
      if (id) onOpenEditor(id)
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : '保存失败')
    } finally {
      setSavingIndex(null)
    }
  }

  return (
    <section className="settings-section ai-kitchen">
      <div className="ai-result-head">
        <h5>
          <Sparkles size={13} /> Emoji 厨房
        </h5>
        <span className="ai-kitchen-sub">
          {status ? `${status.label} · ${status.model}` : '正在读取服务状态…'}
        </span>
      </div>
      <p className="ai-ref-hint">
        选「主角」和「搭配」（Emoji 或道具），AI 会把两者融合成一个新的 Q 版贴纸，自动去白底 / 白描边 /
        512 方形；结果自动存进「历史生成」，入库时打上 AI 与 Emoji厨房 标签。
      </p>

      {!session && <div className="ai-error">请先登录云端账号再使用 AI 工坊。</div>}
      {status && editUnsupported && (
        <div className="ai-error">
          当前 AI 服务不支持参考图编辑，Emoji 厨房不可用；请切到火山方舟 / 硅基流动 / 本地 ComfyUI（需配好编辑工作流）或演示模式。
        </div>
      )}
      {status && !editUnsupported && refsUnsupported && (
        <div className="ai-error">
          当前服务商最多支持 {maxRefs} 张参考图，Emoji 厨房需要 2 张，请换一个服务商。
        </div>
      )}

      <div className="ai-kitchen-presets">
        <span className="ai-kitchen-presets-label">灵感：</span>
        {AI_KITCHEN_PRESETS.map((preset) => {
          const pa = findEmojiById(preset.emojiA)
          const pb = findEmojiById(preset.emojiB)
          const active = aId === preset.emojiA && bId === preset.emojiB && idea === preset.idea
          return (
            <button
              key={preset.id}
              type="button"
              className={`new-canvas-chip ${active ? 'active' : ''}`}
              disabled={busy}
              title={preset.idea}
              onClick={() => applyPreset(preset)}
            >
              {pa?.emoji ?? ''}
              {pb?.emoji ?? ''} {preset.label}
            </button>
          )
        })}
      </div>

      <div className="ai-kitchen-slots">
        <button
          type="button"
          className={`ai-kitchen-slot ${pickerSlot === 'a' ? 'active' : ''}`}
          disabled={busy}
          title="点击更换主角"
          onClick={() => openPicker('a')}
        >
          <span className="ai-kitchen-slot-label">主角（图1）</span>
          <img src={emojiPreviewUrl(emojiA)} alt={emojiA.label} draggable={false} />
          <strong>
            {emojiA.emoji} {emojiA.label}
          </strong>
          <span className="ai-kitchen-slot-hint">点击更换</span>
        </button>
        <span className="ai-kitchen-plus" aria-hidden="true">
          ＋
        </span>
        <button
          type="button"
          className={`ai-kitchen-slot ${pickerSlot === 'b' ? 'active' : ''}`}
          disabled={busy}
          title="点击更换搭配 / 道具"
          onClick={() => openPicker('b')}
        >
          <span className="ai-kitchen-slot-label">搭配（图2）</span>
          <img src={emojiPreviewUrl(emojiB)} alt={emojiB.label} draggable={false} />
          <strong>
            {emojiB.emoji} {emojiB.label}
          </strong>
          <span className="ai-kitchen-slot-hint">点击更换</span>
        </button>
      </div>

      {pickerSlot && (
        <div className="ai-kitchen-picker">
          <div className="ai-kitchen-picker-head">
            <strong>选一个 Emoji 作为「{pickerSlot === 'a' ? '主角' : '搭配'}」</strong>
            <button
              type="button"
              className="icon-button"
              title="收起"
              onClick={() => setPickerSlot(null)}
            >
              <X size={14} />
            </button>
          </div>
          <div className="ai-kitchen-picker-bar">
            <div className="ai-kitchen-search">
              <Search size={13} />
              <input
                value={pickerQuery}
                onChange={(event) => {
                  setPickerQuery(event.target.value)
                  setPickerVisible(PAGE_SIZE)
                }}
                placeholder="搜索：猫 / 奶茶 / 生气 / 摸鱼…"
                autoFocus
              />
            </div>
            <select
              className="ai-kitchen-category"
              value={pickerCategory}
              onChange={(event) => {
                setPickerCategory(event.target.value as 'all' | EmojiCategoryKey)
                setPickerVisible(PAGE_SIZE)
              }}
            >
              {EMOJI_CATEGORIES.map((category) => (
                <option key={category.key} value={category.key}>
                  {category.label}
                </option>
              ))}
            </select>
          </div>
          {visibleEmojis.length === 0 ? (
            <p className="ai-ref-hint">没有匹配的 Emoji，换个关键词试试。</p>
          ) : (
            <div className="ai-kitchen-emoji-grid">
              {visibleEmojis.map((item) => {
                const selected = pickerSlot === 'a' ? item.id === aId : item.id === bId
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`ai-kitchen-emoji ${selected ? 'active' : ''}`}
                    title={`${item.label}（${item.keywords.slice(0, 3).join(' / ')}）`}
                    onClick={() => chooseEmoji(item)}
                  >
                    <img src={emojiPreviewUrl(item)} alt={item.label} draggable={false} />
                    <span>{item.label}</span>
                  </button>
                )
              })}
            </div>
          )}
          {visibleEmojis.length < filtered.length && (
            <button
              type="button"
              className="filter-btn ai-kitchen-more"
              onClick={() => setPickerVisible((value) => value + PAGE_SIZE)}
            >
              加载更多（还有 {filtered.length - visibleEmojis.length} 个）
            </button>
          )}
        </div>
      )}

      <div className="ai-kitchen-idea-row">
        <input
          className="ai-kitchen-idea"
          value={idea}
          onChange={(event) => setIdea(event.target.value)}
          maxLength={120}
          disabled={busy}
          placeholder="想要什么效果（可选），如：猫猫抱着奶茶一脸满足"
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              void handleGenerate()
            }
          }}
        />
      </div>

      <div className="ai-kitchen-options">
        <label className="batch-field">
          张数
          <select
            value={count}
            onChange={(event) => setCount(Number(event.target.value))}
            disabled={busy}
          >
            <option value={1}>1 张</option>
            <option value={2}>2 张</option>
            <option value={4} disabled={editSlow}>
              4 张{editSlow ? '（改图较慢）' : ''}
            </option>
          </select>
        </label>
        <span className="ai-ref-hint ai-kitchen-tip">
          图1 = 主角，图2 = 搭配；自动去白底 + 白描边 + 512×512。
        </span>
      </div>
      {editSlow && (
        <p className="ai-ref-hint">当前服务商改图较慢（分钟级），建议先选 1 张试效果。</p>
      )}

      <div className="ai-studio-actions">
        {busy && (
          <button
            className="filter-btn"
            type="button"
            title="取消只断开本地连接；若云端请求已发出，可能仍会完成并计费"
            onClick={() => abortRef.current?.abort()}
          >
            取消生成
          </button>
        )}
        <button
          className="primary"
          type="button"
          onClick={() => void handleGenerate()}
          disabled={!canGenerate}
        >
          {busy ? (
            <>
              <Loader2 size={14} className="ai-spin" />
              {progress || '生成中…'}
              {elapsedSec > 0 ? ` ${elapsedSec}s` : ''}
            </>
          ) : (
            <>
              <Sparkles size={14} />
              {results.length > 0 ? '再融合一组' : '开始融合'}
            </>
          )}
        </button>
      </div>

      {error && <div className="ai-error">{error}</div>}
      {!busy && progress && <p className="ai-ref-hint">{progress}</p>}

      {results.length > 0 && (
        <>
          <div className="ai-result-head ai-kitchen-result-head">
            <h5>融合结果（{results.length} 张）</h5>
            {results.some((item) => !item.savedId) && (
              <button
                className="filter-btn"
                type="button"
                disabled={busy || savingIndex !== null || savingAll}
                onClick={() => void handleSaveAll()}
              >
                <Save size={13} />
                {savingAll ? '保存中…' : '全部入库'}
              </button>
            )}
          </div>
          <div className="ai-studio-grid">
            {results.map((item, index) => (
              <div className={`ai-studio-card ${item.savedId ? 'saved' : ''}`} key={item.url}>
                <div className="ai-preview-wrap">
                  <button
                    type="button"
                    className="ai-studio-preview ai-preview-zoom"
                    title="点击放大查看"
                    onClick={() => setZoomedUrl(item.url)}
                  >
                    <img src={item.url} alt={`Emoji 厨房结果 ${index + 1}`} />
                  </button>
                </div>
                {!item.backgroundRemoved && (
                  <span
                    className="ai-bg-warn"
                    title="四边主色洪泛没有识别到纯色背景，已保留原图（描边也未生效）"
                  >
                    未识别到纯色背景，去底未生效
                  </span>
                )}
                <div className="ai-studio-card-actions">
                  {item.savedId ? (
                    <span className="ai-saved">
                      <Check size={13} />
                      已入库
                    </span>
                  ) : (
                    <button
                      className="filter-btn"
                      type="button"
                      disabled={savingIndex !== null || savingAll || busy}
                      onClick={() => void handleSaveOne(index)}
                    >
                      <Save size={13} />
                      {savingIndex === index ? '保存中…' : '入库'}
                    </button>
                  )}
                  <button
                    className="filter-btn"
                    type="button"
                    disabled={savingIndex !== null || savingAll || busy}
                    title="入库并打开编辑器加文字 / 贴纸"
                    onClick={() => void handleEdit(index)}
                  >
                    <Pencil size={13} />
                    进编辑器
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {zoomedUrl && (
        <div
          className="ai-zoom-overlay"
          role="dialog"
          aria-label="放大查看"
          onClick={() => setZoomedUrl(null)}
        >
          <img src={zoomedUrl} alt="放大预览" onClick={(event) => event.stopPropagation()} />
          <span className="ai-zoom-hint">Emoji 厨房结果 · 点击任意处或按 Esc 关闭</span>
        </div>
      )}
    </section>
  )
}
