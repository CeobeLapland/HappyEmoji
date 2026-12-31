import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  Columns2,
  Image as ImageIcon,
  Loader2,
  Pencil,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
  ZoomIn
} from 'lucide-react'
import { readCloudSession } from '../lib/cloud'
import {
  blobToReferenceDataUrl,
  dataUrlToBlob,
  editAiImages,
  fetchAiStatus,
  generateAiImages,
  type AiStatus
} from '../lib/ai'
import {
  AI_DEFAULT_NEGATIVE,
  AI_EDIT_PLAYS,
  AI_EXAMPLES,
  AI_MOODS,
  AI_STYLES,
  aiStyleLabel,
  composeAiPrompt,
  type AiEditPlay
} from '../lib/aiPresets'
import {
  addAiCard,
  readAiCards,
  removeAiCard,
  renameAiCard,
  type AiCharacterCard
} from '../lib/aiCards'
import {
  readAiLimits,
  readAiModelPreference,
  readAiProviderPreference,
  saveAiModelPreference,
  saveAiProviderPreference,
  type AiLimits
} from '../lib/aiSettings'
import {
  readCustomPrompts,
  removeCustomPrompt,
  saveCustomPrompt,
  type AiCustomPrompt
} from '../lib/aiCustomPrompts'
import {
  makeThumbDataUrl,
  processAiImage,
  type AiOutline,
  type AiOutputSpec
} from '../lib/aiPost'
import { useLibrary } from '../lib/library'
import { getOriginal } from '../lib/db'
import {
  addAiHistory,
  clearAiDraft,
  clearAiHistory,
  readAiDraft,
  readAiHistoryBlobs,
  readAiHistoryList,
  removeAiHistory,
  updateAiHistory,
  writeAiDraftBlobs,
  writeAiDraftMeta,
  type AiBatchRow,
  type AiDraftBlobs,
  type AiDraftMeta,
  type AiHistoryMeta
} from '../lib/aiDraft'
import AiGalleryPicker from './AiGalleryPicker'
import AiCardsPanel from './AiCardsPanel'
import AiHistoryPanel from './AiHistoryPanel'
import AiKitchenPanel from './AiKitchenPanel'
import type { Asset } from '../lib/types'

type Props = {
  onClose: () => void
  onOpenProfile: () => void
  onOpenEditor: (id: string) => void
  embedded?: boolean
  // 图库快捷入口：带着这些图库资产直接进入「参考图改图」（最多 2 张）
  initialRefAssetIds?: string[]
  onInitialRefsConsumed?: () => void
}

type Preview = { blob: Blob; url: string; backgroundRemoved: boolean }

type BatchMeta = {
  model: string
  provider: string
  seed: number
  durationMs: number
}

type SizeChoice = 'auto' | '512' | '768' | '1024'

type Mode = 't2i' | 'edit'

type RefImage = { id: string; blob: Blob; url: string; name: string }

const MAX_REF_IMAGES = 2
const MAX_COMPARE = 4
const BATCH_MAX = 20
const BATCH_MOOD_LABELS = ['开心', '无语', '震惊', '生气', '委屈', '摸鱼中', '收到', '谢谢', '晚安']
const AI_ASPECT_CHOICES = ['auto', '1:1', '3:4', '4:3', '2:3', '3:2', '9:16', '16:9']

type BatchItemStatus = 'pending' | 'running' | 'done' | 'failed' | 'cancelled'

type BatchItem = {
  key: string
  label: string
  prompt: string
  status: BatchItemStatus
  error?: string
  previewBlob?: Blob
  previewUrl?: string
  rawUrl?: string
  backgroundRemoved?: boolean
  savedId?: string
}

function batchStamp(): string {
  const date = new Date()
  const mm = `${date.getMonth() + 1}`.padStart(2, '0')
  const dd = `${date.getDate()}`.padStart(2, '0')
  const hh = `${date.getHours()}`.padStart(2, '0')
  const mi = `${date.getMinutes()}`.padStart(2, '0')
  return `${mm}${dd}_${hh}${mi}`
}

type CompareItem = { id: string; url: string; label: string; revoke?: boolean }

function parseTags(value: string): string[] {
  return Array.from(
    new Set(
      value
        .split(/[,，;；\s]+/)
        .map((item) => item.trim().slice(0, 20))
        .filter((item) => item && item !== 'AI')
    )
  ).slice(0, 8)
}


function aiFileName(prefix: string, text: string, label: string, index: number): string {
  const head = prefix.replace(/[\\/:*?"<>|\s]+/g, '').slice(0, 10) || 'AI'
  const clean = text.replace(/[\\/:*?"<>|\s]+/g, '').slice(0, 12)
  return `${head}_${clean || label}_${index + 1}.png`
}

export default function AiStudio({
  onClose,
  onOpenProfile,
  onOpenEditor,
  embedded = false,
  initialRefAssetIds,
  onInitialRefsConsumed
}: Props) {
  const saveExport = useLibrary((state) => state.saveExport)
  const addTag = useLibrary((state) => state.addTag)
  const notify = useLibrary((state) => state.notify)
  const assets = useLibrary((state) => state.assets)
  const collections = useLibrary((state) => state.collections)
  const addAssetsToCollection = useLibrary((state) => state.addAssetsToCollection)
  const batchAddTag = useLibrary((state) => state.batchAddTag)
  const createCollection = useLibrary((state) => state.createCollection)
  const session = useMemo(() => readCloudSession(), [])

  const [status, setStatus] = useState<AiStatus | null>(null)
  const [statusLoading, setStatusLoading] = useState(false)
  const [statusError, setStatusError] = useState('')
  // 本机选择的 AI 服务商（空 = 跟随服务端默认 AI_PROVIDER）
  const [providerPref, setProviderPref] = useState(() => readAiProviderPreference())
  const [modelPref, setModelPref] = useState(() => {
    const provider = readAiProviderPreference()
    return provider ? readAiModelPreference(provider) : ''
  })

  // 按 provider 能力显隐参数（旧版服务端没有 features 时用默认值）
  const maxRefImages = status?.features?.maxRefImages ?? MAX_REF_IMAGES
  const supportsSize = status?.features?.supportsSize ?? true
  const supportsNegative = status?.features?.supportsNegative ?? true
  const editSlow = status?.features?.editSlow ?? false
  const supportsAspect = status?.features?.supportsAspect ?? false
  const supportsTransparent = status?.features?.supportsTransparent ?? false
  const activeModel = status?.models && status.models.length > 0 ? status.model : undefined

  const [mode, setMode] = useState<Mode>('t2i')
  const [prompt, setPrompt] = useState('')
  const [styleId, setStyleId] = useState('auto')
  const [count, setCount] = useState(4)
  const [editCount, setEditCount] = useState(1)
  const [sizeChoice, setSizeChoice] = useState<SizeChoice>('auto')
  const [seedInput, setSeedInput] = useState('')
  const [negative, setNegative] = useState('')

  const [removeBackground, setRemoveBackground] = useState(true)
  const [outline, setOutline] = useState<AiOutline>('white')
  const [outputSpec, setOutputSpec] = useState<AiOutputSpec>('original')
  const [customWidthInput, setCustomWidthInput] = useState('512')
  const [customHeightInput, setCustomHeightInput] = useState('512')
  const [aspectChoice, setAspectChoice] = useState('auto')
  const [transparentBackground, setTransparentBackground] = useState(false)

  const [refImages, setRefImages] = useState<RefImage[]>([])
  const [cards, setCards] = useState<AiCharacterCard[]>(() => readAiCards())

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [progress, setProgress] = useState('')
  const [meta, setMeta] = useState<BatchMeta | null>(null)
  const [rawBlobs, setRawBlobs] = useState<Blob[]>([])
  const [rawUrls, setRawUrls] = useState<string[]>([])
  const [previews, setPreviews] = useState<Preview[]>([])
  const [processing, setProcessing] = useState(false)
  const [savedIds, setSavedIds] = useState<Record<number, string>>({})
  const [savingIndex, setSavingIndex] = useState<number | null>(null)
  const [showRaw, setShowRaw] = useState(false)
  const [zoom, setZoom] = useState<{ url: string; label: string } | null>(null)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [aiLimits] = useState<AiLimits>(readAiLimits)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [draftReady, setDraftReady] = useState(false)
  const [extraTags, setExtraTags] = useState('')
  const [editPlayId, setEditPlayId] = useState('free')
  const editPlay = AI_EDIT_PLAYS.find((play) => play.id === editPlayId) ?? AI_EDIT_PLAYS[0]
  const [compareItems, setCompareItems] = useState<CompareItem[]>([])
  const [compareOpen, setCompareOpen] = useState(false)
  const [tab, setTab] = useState<'generate' | 'cards' | 'history' | 'batch' | 'kitchen'>(
    'generate'
  )
  const [batchMode, setBatchMode] = useState<'edit' | 't2i'>('edit')
  const [batchBase, setBatchBase] = useState('')
  const [batchRows, setBatchRows] = useState<AiBatchRow[]>([])
  const [batchAutoSave, setBatchAutoSave] = useState(true)
  const [batchCollectionName, setBatchCollectionName] = useState('')
  const [batchRunning, setBatchRunning] = useState(false)
  const [batchElapsed, setBatchElapsed] = useState(0)
  const [batchItems, setBatchItems] = useState<BatchItem[]>([])
  const [batchError, setBatchError] = useState('')
  const [batchSaving, setBatchSaving] = useState(false)
  const [history, setHistory] = useState<AiHistoryMeta[]>([])
  const [regenIndex, setRegenIndex] = useState<number | null>(null)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [cardMenuId, setCardMenuId] = useState<string | null>(null)
  const [cardNameDraft, setCardNameDraft] = useState<string | null>(null)
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [overIndex, setOverIndex] = useState<number | null>(null)
  const [saveCollectionId, setSaveCollectionId] = useState('')
  const [namePrefix, setNamePrefix] = useState('AI')
  const [customPrompts, setCustomPrompts] = useState<AiCustomPrompt[]>(() => readCustomPrompts())
  const [customManagerOpen, setCustomManagerOpen] = useState(false)
  const [editingCustomId, setEditingCustomId] = useState<string | null>(null)
  const [editCustomLabel, setEditCustomLabel] = useState('')
  const [editCustomPrompt, setEditCustomPrompt] = useState('')
  const [historySavingId, setHistorySavingId] = useState<string | null>(null)

  const abortRef = useRef<AbortController | null>(null)
  const processToken = useRef(0)
  const refInputRef = useRef<HTMLInputElement>(null)
  const replaceInputRef = useRef<HTMLInputElement>(null)
  const replaceIndexRef = useRef<number | null>(null)
  const refImagesRef = useRef<RefImage[]>([])
  const rawUrlsRef = useRef<string[]>([])
  const draftMetaRef = useRef<AiDraftMeta | null>(null)
  const draftBlobsRef = useRef<AiDraftBlobs | null>(null)
  const compareRef = useRef<CompareItem[]>([])
  const batchAbortRef = useRef<AbortController | null>(null)
  const batchItemsRef = useRef<BatchItem[]>([])
  const batchCollectionRef = useRef<string | null>(null)

  async function loadStatus(
    silent = false,
    providerOverride?: string,
    modelOverride?: string
  ): Promise<void> {
    if (!session) return
    if (!silent) {
      setStatusLoading(true)
      setStatusError('')
    }
    try {
      const requested = providerOverride ?? providerPref
      const requestedModel = modelOverride ?? modelPref
      setStatus(
        await fetchAiStatus(session, requested || undefined, requestedModel || undefined)
      )
    } catch (loadError) {
      if (!silent) {
        setStatusError(loadError instanceof Error ? loadError.message : '读取 AI 服务状态失败')
      }
    } finally {
      if (!silent) setStatusLoading(false)
    }
  }

  function handleProviderChange(nextValue: string): void {
    if (busy || batchRunning) return
    const next = saveAiProviderPreference(nextValue)
    setProviderPref(next)
    const savedModel = next ? readAiModelPreference(next) : ''
    setModelPref(savedModel)
    const label = next
      ? status?.providers?.find((item) => item.id === next)?.label ?? next
      : '跟随服务端默认'
    setStatusError('')
    notify(`AI 服务商：${label}`)
    void loadStatus(false, next, savedModel || undefined)
  }

  function handleModelChange(nextModel: string): void {
    if (busy || batchRunning || !status) return
    setModelPref(saveAiModelPreference(status.provider, nextModel))
    setStatusError('')
    notify(`模型：${nextModel}`)
    void loadStatus(false, providerPref, nextModel)
  }

  useEffect(() => {
    void loadStatus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 挂载时恢复上次草稿（提示词 / 选项 / 参考图 / 未保存候选）与最近生成
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const [draft, storedHistory] = await Promise.all([readAiDraft(), readAiHistoryList()])
        if (cancelled) return
        if (storedHistory.length > 0) setHistory(storedHistory)
        if (!draft) return
        const { meta: saved, blobs } = draft
        setMode(saved.mode === 'edit' ? 'edit' : 't2i')
        if (
          saved.tab === 'cards' ||
          saved.tab === 'history' ||
          saved.tab === 'batch' ||
          saved.tab === 'kitchen'
        ) {
          setTab(saved.tab)
        }
        setPrompt(typeof saved.prompt === 'string' ? saved.prompt : '')
        setStyleId(typeof saved.styleId === 'string' && saved.styleId ? saved.styleId : 'auto')
        setCount([1, 2, 4].includes(saved.count) ? saved.count : 4)
        setEditCount([1, 2, 4].includes(saved.editCount) ? saved.editCount : 1)
        setSizeChoice(saved.sizeChoice ?? 'auto')
        setSeedInput(typeof saved.seedInput === 'string' ? saved.seedInput : '')
        setNegative(typeof saved.negative === 'string' ? saved.negative : '')
        setRemoveBackground(saved.removeBackground !== false)
        setOutline(saved.outline === 'none' || saved.outline === 'black' ? saved.outline : 'white')
        setOutputSpec(
          saved.outputSpec === 'square512' ||
            saved.outputSpec === 'square240' ||
            saved.outputSpec === 'custom'
            ? saved.outputSpec
            : saved.outputSize
              ? saved.outputSize === 240
                ? 'square240'
                : 'square512'
              : 'original'
        )
        setCustomWidthInput(
          typeof saved.customWidth === 'number' && Number.isFinite(saved.customWidth)
            ? String(saved.customWidth)
            : '512'
        )
        setCustomHeightInput(
          typeof saved.customHeight === 'number' && Number.isFinite(saved.customHeight)
            ? String(saved.customHeight)
            : '512'
        )
        if (typeof saved.aspectChoice === 'string' && AI_ASPECT_CHOICES.includes(saved.aspectChoice)) {
          setAspectChoice(saved.aspectChoice)
        }
        setTransparentBackground(saved.transparentBackground === true)
        setSaveCollectionId(typeof saved.saveCollectionId === 'string' ? saved.saveCollectionId : '')
        setNamePrefix(
          typeof saved.namePrefix === 'string' && saved.namePrefix ? saved.namePrefix : 'AI'
        )
        setExtraTags(typeof saved.extraTags === 'string' ? saved.extraTags : '')
        if (
          typeof saved.editPlayId === 'string' &&
          AI_EDIT_PLAYS.some((play) => play.id === saved.editPlayId)
        ) {
          setEditPlayId(saved.editPlayId)
        }
        const savedBatch = saved.batch
        if (savedBatch && typeof savedBatch === 'object') {
          if (savedBatch.mode === 't2i' || savedBatch.mode === 'edit') setBatchMode(savedBatch.mode)
          if (typeof savedBatch.base === 'string') setBatchBase(savedBatch.base)
          if (Array.isArray(savedBatch.rows)) {
            setBatchRows(
              savedBatch.rows
                .filter(
                  (row): row is AiBatchRow =>
                    Boolean(row) && typeof (row as AiBatchRow).prompt === 'string'
                )
                .map((row) => ({
                  label: typeof row.label === 'string' ? row.label.slice(0, 16) : '',
                  prompt: typeof row.prompt === 'string' ? row.prompt.slice(0, 300) : ''
                }))
                .slice(0, BATCH_MAX)
            )
          }
          if (typeof savedBatch.autoSave === 'boolean') setBatchAutoSave(savedBatch.autoSave)
          if (typeof savedBatch.collectionName === 'string') {
            setBatchCollectionName(savedBatch.collectionName.slice(0, 24))
          }
        }
        if (typeof saved.negative === 'string' && saved.negative.trim()) setAdvancedOpen(true)
        if (typeof saved.seedInput === 'string' && saved.seedInput.trim()) setAdvancedOpen(true)
        const restoredRefs: RefImage[] = blobs.refs
          .slice(0, MAX_REF_IMAGES)
          .map((item) => ({
            id: crypto.randomUUID(),
            blob: item.blob,
            url: URL.createObjectURL(item.blob),
            name: item.name || '参考图'
          }))
        if (restoredRefs.length > 0) setRefImages(restoredRefs)
        if (saved.hasResult && blobs.rawBlobs.length > 0) {
          setRawBlobs(blobs.rawBlobs)
          replaceRawUrls(blobs.rawBlobs.map((blob) => URL.createObjectURL(blob)))
          setMeta(saved.resultMeta ?? null)
          setSavedIds(saved.savedIds ?? {})
        }
      } finally {
        if (!cancelled) setDraftReady(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // 图库快捷入口：草稿恢复完成后，把图库里的图片填进参考图并切到「参考图改图」
  const quickRefsHandledRef = useRef(false)
  useEffect(() => {
    if (!draftReady || quickRefsHandledRef.current) return
    const ids = (initialRefAssetIds ?? []).filter(Boolean)
    if (ids.length === 0) return
    quickRefsHandledRef.current = true
    void (async () => {
      try {
        const loaded: RefImage[] = []
        for (const [index, id] of ids.slice(0, MAX_REF_IMAGES).entries()) {
          const blob = await getOriginal(id)
          if (!blob) continue
          const asset = assets.find((item) => item.id === id)
          loaded.push({
            id: crypto.randomUUID(),
            blob,
            url: URL.createObjectURL(blob),
            name: asset?.name || `图库图片 ${index + 1}`
          })
        }
        if (loaded.length === 0) {
          setError('图库图片读取失败，请重试')
          onInitialRefsConsumed?.()
          return
        }
        setRefImages((previous) => {
          for (const item of previous) URL.revokeObjectURL(item.url)
          return loaded
        })
        setMode('edit')
        setTab('generate')
        setEditPlayId('free')
        clearResults()
        notify(
          `已把 ${loaded.length} 张图库图片放进参考图，写一句指令或点「改图玩法」开始改图`
        )
        onInitialRefsConsumed?.()
      } catch {
        setError('图库图片读取失败，请重试')
        onInitialRefsConsumed?.()
      }
    })()
  }, [draftReady, initialRefAssetIds, onInitialRefsConsumed, assets, notify])

  // 草稿自动保存：小字段防抖 350ms，图片单独一个效果（只有参考图 / 候选变了才写）
  useEffect(() => {
    if (!draftReady) return
    const next: AiDraftMeta = {
      v: 1,
      updatedAt: Date.now(),
      mode,
      tab,
      prompt,
      styleId,
      count,
      editCount,
      sizeChoice,
      seedInput,
      negative,
      removeBackground,
      outline,
      outputSpec,
      customWidth: Number(customWidthInput) || 512,
      customHeight: Number(customHeightInput) || 512,
      aspectChoice,
      transparentBackground,
      resultMeta: meta,
      savedIds,
      hasResult: rawBlobs.length > 0,
      saveCollectionId,
      namePrefix: namePrefix.trim() || 'AI',
      extraTags,
      editPlayId,
      batch: {
        mode: batchMode,
        base: batchBase,
        rows: batchRows,
        autoSave: batchAutoSave,
        collectionName: batchCollectionName
      }
    }
    draftMetaRef.current = next
    const timer = window.setTimeout(() => {
      void writeAiDraftMeta(next)
    }, 350)
    return () => window.clearTimeout(timer)
  }, [
    draftReady,
    tab,
    mode,
    prompt,
    styleId,
    count,
    editCount,
    sizeChoice,
    seedInput,
    negative,
    removeBackground,
    outline,
    outputSpec,
    customWidthInput,
    customHeightInput,
    aspectChoice,
    transparentBackground,
    meta,
    savedIds,
    rawBlobs.length,
    saveCollectionId,
    namePrefix,
    extraTags,
    editPlayId,
    batchMode,
    batchBase,
    batchRows,
    batchAutoSave,
    batchCollectionName
  ])

  useEffect(() => {
    if (!draftReady) return
    const next: AiDraftBlobs = {
      refs: refImages.map((item) => ({ name: item.name, blob: item.blob })),
      rawBlobs
    }
    draftBlobsRef.current = next
    const timer = window.setTimeout(() => {
      void writeAiDraftBlobs(next)
    }, 450)
    return () => window.clearTimeout(timer)
  }, [draftReady, refImages, rawBlobs])

  // 卸载时把最新草稿立刻写下去（防抖计时器来不及跑）
  useEffect(() => {
    return () => {
      if (draftMetaRef.current) void writeAiDraftMeta(draftMetaRef.current)
      if (draftBlobsRef.current) void writeAiDraftBlobs(draftBlobsRef.current)
    }
  }, [])

  // 剪贴板贴图当参考图（Ctrl+V / 截图直接粘）；非改图模式会自动切到改图
  useEffect(() => {
    function handlePaste(event: ClipboardEvent): void {
      if (busy || batchRunning) return
      const itemFiles = Array.from(event.clipboardData?.items ?? [])
        .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
        .map((item) => item.getAsFile())
        .filter((file): file is File => Boolean(file))
      const files =
        itemFiles.length > 0
          ? itemFiles
          : Array.from(event.clipboardData?.files ?? []).filter((file) =>
              file.type.startsWith('image/')
            )
      if (files.length === 0) return
      event.preventDefault()
      if (status?.capabilities.edit === false) {
        setError('当前 AI 服务不支持参考图编辑，无法添加参考图')
        return
      }
      if (tab === 'batch') {
        setBatchMode('edit')
        setMode('edit')
      } else {
        if (mode !== 'edit') {
          setMode('edit')
          clearResults()
        }
        setTab('generate')
      }
      addRefFiles(files)
    }
    window.addEventListener('paste', handlePaste)
    return () => window.removeEventListener('paste', handlePaste)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, batchRunning, mode, refImages, maxRefImages, status, tab])

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Escape') return
      if (pickerOpen) {
        setPickerOpen(false)
        return
      }
      if (cardMenuId) {
        setCardMenuId(null)
        return
      }
      if (compareOpen) {
        setCompareOpen(false)
        return
      }
      if (zoom) {
        setZoom(null)
        return
      }
      if (!busy) onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [busy, cardMenuId, compareOpen, onClose, pickerOpen, zoom])

  useEffect(() => {
    if (!busy) return
    setElapsedSec(0)
    const timer = window.setInterval(() => setElapsedSec((value) => value + 1), 1000)
    return () => window.clearInterval(timer)
  }, [busy])

  useEffect(() => {
    if (!batchRunning) return
    setBatchElapsed(0)
    const timer = window.setInterval(() => setBatchElapsed((value) => value + 1), 1000)
    return () => window.clearInterval(timer)
  }, [batchRunning])

  useEffect(() => {
    refImagesRef.current = refImages
  }, [refImages])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      batchAbortRef.current?.abort()
      for (const item of refImagesRef.current) URL.revokeObjectURL(item.url)
      for (const url of rawUrlsRef.current) URL.revokeObjectURL(url)
      for (const item of compareRef.current) {
        if (item.revoke) URL.revokeObjectURL(item.url)
      }
      for (const item of batchItemsRef.current) {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl)
        if (item.rawUrl) URL.revokeObjectURL(item.rawUrl)
      }
    }
  }, [])

  useEffect(() => {
    compareRef.current = compareItems
  }, [compareItems])

  useEffect(() => {
    batchItemsRef.current = batchItems
  }, [batchItems])

  // 原始图或后处理选项变化时重新生成预览（去白底 / 描边 / 输出规格）
  useEffect(() => {
    if (rawBlobs.length === 0) {
      setPreviews([])
      setProcessing(false)
      return
    }
    const token = ++processToken.current
    let cancelled = false
    const createdUrls: string[] = []
    setPreviews([])
    setProcessing(true)
    void (async () => {
      try {
        const results: Array<{ blob: Blob; backgroundRemoved: boolean }> = []
        for (const blob of rawBlobs) {
          const processed = await processAiImage(blob, {
            removeBackground,
            outline,
            outputSpec,
            customWidth: Number(customWidthInput) || 512,
            customHeight: Number(customHeightInput) || 512
          })
          if (cancelled) break
          results.push(processed)
        }
        if (cancelled || token !== processToken.current) return
        const next = results.map((item) => {
          const url = URL.createObjectURL(item.blob)
          createdUrls.push(url)
          return { blob: item.blob, url, backgroundRemoved: item.backgroundRemoved }
        })
        setPreviews(next)
      } catch (processError) {
        if (!cancelled) {
          setError(processError instanceof Error ? processError.message : '后处理失败')
        }
      } finally {
        if (!cancelled && token === processToken.current) setProcessing(false)
      }
    })()
    return () => {
      cancelled = true
      for (const url of createdUrls) URL.revokeObjectURL(url)
    }
  }, [rawBlobs, removeBackground, outline, outputSpec, customWidthInput, customHeightInput])

  function replaceRawUrls(urls: string[]): void {
    for (const url of rawUrlsRef.current) URL.revokeObjectURL(url)
    rawUrlsRef.current = urls
    setRawUrls(urls)
    resetCompare()
  }

  function resetCompare(): void {
    for (const item of compareRef.current) {
      if (item.revoke) URL.revokeObjectURL(item.url)
    }
    compareRef.current = []
    setCompareItems([])
    setCompareOpen(false)
  }

  function removeCompare(id: string): void {
    setCompareItems((previous) => {
      const target = previous.find((item) => item.id === id)
      if (target?.revoke) URL.revokeObjectURL(target.url)
      return previous.filter((item) => item.id !== id)
    })
  }

  function toggleCompareCurrent(index: number): void {
    const preview = previews[index]
    if (!preview) return
    const id = `cur:${index}`
    setCompareItems((previous) => {
      const existing = previous.find((item) => item.id === id)
      if (existing) {
        if (existing.revoke) URL.revokeObjectURL(existing.url)
        return previous.filter((item) => item.id !== id)
      }
      if (previous.length >= MAX_COMPARE) {
        notify(`最多同时对比 ${MAX_COMPARE} 张，先移除一张再添加`)
        return previous
      }
      return [
        ...previous,
        { id, url: URL.createObjectURL(preview.blob), label: `候选 ${index + 1}`, revoke: true }
      ]
    })
  }

  async function toggleCompareHistory(item: AiHistoryMeta, index: number): Promise<void> {
    const id = `hist:${item.id}:${index}`
    if (compareRef.current.some((entry) => entry.id === id)) {
      removeCompare(id)
      return
    }
    if (compareRef.current.length >= MAX_COMPARE) {
      notify(`最多同时对比 ${MAX_COMPARE} 张，先移除一张再添加`)
      return
    }
    const blobs = await readAiHistoryBlobs(item.id)
    const blob = blobs[index]
    if (!blob) {
      setError('这组历史的原图已不在本机')
      return
    }
    const url = URL.createObjectURL(blob)
    if (compareRef.current.some((entry) => entry.id === id) || compareRef.current.length >= MAX_COMPARE) {
      URL.revokeObjectURL(url)
      return
    }
    setCompareItems((previous) => [
      ...previous,
      {
        id,
        url,
        label: `历史 · ${item.prompt.slice(0, 10) || '无描述'} #${index + 1}`,
        revoke: true
      }
    ])
  }

  function clearResults(): void {
    setError('')
    setProgress('')
    setMeta(null)
    setSavedIds({})
    setRawBlobs([])
    setPreviews([])
    replaceRawUrls([])
    setShowRaw(false)
    setZoom(null)
  }

  function switchMode(next: Mode): void {
    if (busy || next === mode) return
    if (next === 'edit' && status?.capabilities.edit === false) return
    setMode(next)
    clearResults()
  }

  function applyMood(moodPrompt: string): void {
    setPrompt((previous) => {
      let next: string
      if (mode === 'edit') {
        next = previous.trim()
          ? `${previous.trim()}；${moodPrompt}`
          : `把表情改成：${moodPrompt}，保持角色设计、姿势和画风不变`
      } else {
        next = previous.trim() ? `${previous.trim()}，${moodPrompt}` : moodPrompt
      }
      return next.slice(0, status?.limits.maxPrompt ?? 1000)
    })
  }

  function selectEditPlay(play: AiEditPlay): void {
    if (busy) return
    setEditPlayId(play.id)
    if (!play.prompt) return
    setPrompt((previous) => {
      const current = previous.trim()
      if (current.includes(play.prompt)) return previous
      const templates = AI_EDIT_PLAYS.map((item) => item.prompt).filter(Boolean)
      // 当前指令正好是另一个玩法的模板时直接替换，避免叠两套模板
      if (templates.includes(current)) return play.prompt
      const next = current ? `${current}；${play.prompt}` : play.prompt
      return next.slice(0, status?.limits.maxPrompt ?? 1000)
    })
  }

  function addRefFiles(files: FileList | File[]): void {
    const list = Array.from(files).filter((file) => file.type.startsWith('image/'))
    if (list.length === 0) {
      setError('请选择 PNG / JPG / WebP 图片')
      return
    }
    const remaining = maxRefImages - refImages.length
    if (remaining <= 0) {
      setError(`最多放 ${maxRefImages} 张参考图`)
      return
    }
    const accepted = list.slice(0, remaining)
    const next = accepted.map((file) => ({
      id: crypto.randomUUID(),
      blob: file,
      url: URL.createObjectURL(file),
      name: file.name
    }))
    setRefImages((previous) => [...previous, ...next])
    setError(list.length > remaining ? `最多放 ${maxRefImages} 张参考图，多出来的已忽略` : '')
  }

  function handleRefInput(event: ChangeEvent<HTMLInputElement>): void {
    if (event.target.files) addRefFiles(event.target.files)
    event.target.value = ''
  }

  function handleRefDrop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault()
    event.stopPropagation()
    if (busy) return
    if (event.dataTransfer.files?.length) addRefFiles(event.dataTransfer.files)
  }

  // 整页拖放：拖到页面任意位置都能加参考图（可以连续拖第二张、第三张），非改图模式自动切换
  function handleRootDrop(event: DragEvent<HTMLDivElement>): void {
    const all = Array.from(event.dataTransfer.files ?? [])
    if (all.length === 0) return
    // 先 preventDefault：Electron 里文件拖到窗口上不拦会直接导航到该文件
    event.preventDefault()
    if (busy || batchRunning) return
    const files = all.filter((file) => file.type.startsWith('image/'))
    if (files.length === 0) {
      setError('只支持拖入图片文件（PNG / JPG / WebP）')
      return
    }
    if (status?.capabilities.edit === false) {
      setError('当前 AI 服务不支持参考图编辑，无法添加参考图')
      return
    }
    if (tab === 'batch') {
      setBatchMode('edit')
      setMode('edit')
    } else {
      if (mode !== 'edit') {
        setMode('edit')
        clearResults()
      }
      setTab('generate')
    }
    addRefFiles(files)
  }

  async function handlePickGallery(picked: Asset[]): Promise<void> {
    const slots = Math.max(0, maxRefImages - refImages.length)
    const chosen = picked.slice(0, slots)
    const loaded: RefImage[] = []
    for (const asset of chosen) {
      try {
        const blob = await getOriginal(asset.id)
        if (blob) {
          loaded.push({
            id: crypto.randomUUID(),
            blob,
            url: URL.createObjectURL(blob),
            name: asset.name
          })
        }
      } catch {
        // 单张读取失败时跳过
      }
    }
    if (loaded.length === 0) {
      setPickerOpen(false)
      setError('图库图片读取失败，请换一张试试')
      return
    }
    setRefImages((previous) => [...previous, ...loaded].slice(0, maxRefImages))
    setPickerOpen(false)
    setError(picked.length > chosen.length ? `参考图最多 ${maxRefImages} 张，多出来的已忽略` : '')
  }

  function handleClearDraft(): void {
    if (busy) return
    if (
      !window.confirm('清空描述、参考图与未保存的候选？已入库的图不受影响。')
    ) {
      return
    }
    for (const item of refImages) URL.revokeObjectURL(item.url)
    setRefImages([])
    setPrompt('')
    setStyleId('auto')
    setCount(4)
    setEditCount(1)
    setSizeChoice('auto')
    setSeedInput('')
    setNegative('')
    setRemoveBackground(true)
    setOutline('white')
    setOutputSpec('original')
    setCustomWidthInput('512')
    setCustomHeightInput('512')
    setAspectChoice('auto')
    setTransparentBackground(false)
    setSaveCollectionId('')
    setNamePrefix('AI')
    setExtraTags('')
    setEditPlayId('free')
    resetBatchResults()
    setBatchMode('edit')
    setBatchBase('')
    setBatchRows([])
    setBatchAutoSave(true)
    setBatchCollectionName('')
    setBatchError('')
    setAdvancedOpen(false)
    setCardNameDraft(null)
    setCardMenuId(null)
    setTab('generate')
    setMode('t2i')
    clearResults()
    void clearAiDraft()
    notify('已清空 AI 工坊草稿（历史生成不受影响）')
  }

  function moveRef(from: number, to: number): void {
    setRefImages((previous) => {
      if (from === to || from < 0 || to < 0 || from >= previous.length || to >= previous.length) {
        return previous
      }
      const next = [...previous]
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)
      return next
    })
  }

  function openReplace(index: number): void {
    if (busy) return
    replaceIndexRef.current = index
    replaceInputRef.current?.click()
  }

  function handleReplaceInput(event: ChangeEvent<HTMLInputElement>): void {
    const index = replaceIndexRef.current
    replaceIndexRef.current = null
    const file = event.target.files?.[0]
    event.target.value = ''
    if (index === null || !file) return
    if (!file.type.startsWith('image/')) {
      setError('请选择 PNG / JPG / WebP 图片')
      return
    }
    setRefImages((previous) =>
      previous.map((item, current) => {
        if (current !== index) return item
        URL.revokeObjectURL(item.url)
        return { id: item.id, blob: file, url: URL.createObjectURL(file), name: file.name }
      })
    )
    setError('')
  }

  function removeRef(id: string): void {
    setRefImages((previous) => {
      const target = previous.find((item) => item.id === id)
      if (target) URL.revokeObjectURL(target.url)
      return previous.filter((item) => item.id !== id)
    })
  }

  function applyCard(card: AiCharacterCard, scope: 'image' | 'prompt' | 'all'): void {
    if (busy) return
    try {
      const blob = dataUrlToBlob(card.image)
      for (const item of refImages) URL.revokeObjectURL(item.url)
      setMode('edit')
      setTab('generate')
      setRefImages([
        {
          id: crypto.randomUUID(),
          blob,
          url: URL.createObjectURL(blob),
          name: card.name
        }
      ])
      if (scope !== 'image') setPrompt(card.prompt)
      if (scope === 'all') setSeedInput(card.seed)
      setCardMenuId(null)
      clearResults()
    } catch {
      setError('角色卡图片读取失败，请删除后重新保存')
    }
  }

  // 把角色卡放进图2（保留现有图1，用于模板换角色 / 双图融合）
  function applyCardAsSecond(card: AiCharacterCard): void {
    if (busy) return
    if (refImages.length === 0) {
      setCardMenuId(null)
      setError('先把图1（模板 / 主体）放好，再用角色卡填图2')
      return
    }
    try {
      const blob = dataUrlToBlob(card.image)
      const existing = refImages[0]
      for (const item of refImages.slice(1)) URL.revokeObjectURL(item.url)
      setMode('edit')
      setTab('generate')
      setRefImages([
        existing,
        {
          id: crypto.randomUUID(),
          blob,
          url: URL.createObjectURL(blob),
          name: card.name
        }
      ])
      setCardMenuId(null)
      clearResults()
      notify(`已把「${card.name}」放到图2（${editPlay.refLabels[1] ?? '角色'}）`)
    } catch {
      setError('角色卡图片读取失败，请删除后重新保存')
    }
  }

  async function handleSaveCard(): Promise<void> {
    const ref = refImages[0]
    if (!ref) return
    if (aiLimits.cardsLimit > 0 && cards.length >= aiLimits.cardsLimit) {
      setCardNameDraft(null)
      setError(`角色卡已达上限 ${aiLimits.cardsLimit} 张，可在「设置 → AI 工坊」调高上限`)
      return
    }
    try {
      const image = await blobToReferenceDataUrl(ref.blob, 512)
      const name = (cardNameDraft?.trim() || prompt.trim() || '角色卡').slice(0, 24)
      setCards(addAiCard({ name, image, prompt: prompt.trim(), seed: seedInput.trim() }))
      setCardNameDraft(null)
      notify(`已把图1存为角色卡「${name}」`)
    } catch {
      setError('保存角色卡失败')
    }
  }

  async function handleGenerate(): Promise<void> {
    if (!session || busy || batchRunning) return
    const text = prompt.trim()
    if (!text) {
      setError(mode === 'edit' ? '先写一句修改指令，比如「把表情改成震惊」' : '先写一句表情描述，比如「无语的猫猫」')
      return
    }
    if (mode === 'edit' && refImages.length === 0) {
      setError('先添加一张参考图（也可以点上面的角色卡）')
      return
    }
    let seedValue: number | undefined
    if (seedInput.trim()) {
      const parsed = Number(seedInput.trim())
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 2147483647) {
        setError('种子需要是 0–2147483647 的整数')
        return
      }
      seedValue = parsed
    }

    const targetCount = mode === 'edit' ? editCount : count
    setError('')
    setSavedIds({})
    setMeta(null)
    setRawBlobs([])
    setPreviews([])
    replaceRawUrls([])
    setShowRaw(false)
    setZoom(null)
    setBusy(true)
    setProgress(mode === 'edit' ? `正在改图（${targetCount} 张）…` : `正在生成 ${targetCount} 张候选…`)
    const controller = new AbortController()
    abortRef.current = controller
    try {
      const result =
        mode === 'edit'
          ? await editAiImages(
              session,
              {
                prompt: text,
                negative: negative.trim() || AI_DEFAULT_NEGATIVE,
                count: targetCount,
                size: sizeChoice === 'auto' ? undefined : Number(sizeChoice),
                seed: seedValue,
                provider: status?.provider,
                aspect: aspectChoice === 'auto' ? undefined : aspectChoice,
                transparent: supportsTransparent && transparentBackground ? true : undefined,
                model: activeModel,
                images: await Promise.all(
                  refImages.map((item) => blobToReferenceDataUrl(item.blob))
                )
              },
              controller.signal
            )
          : await generateAiImages(
              session,
              {
                prompt: composeAiPrompt(text, styleId),
                negative: negative.trim() || AI_DEFAULT_NEGATIVE,
                count,
                size: sizeChoice === 'auto' ? undefined : Number(sizeChoice),
                seed: seedValue,
                provider: status?.provider,
                aspect: aspectChoice === 'auto' ? undefined : aspectChoice,
                transparent: supportsTransparent && transparentBackground ? true : undefined,
                model: activeModel
              },
              controller.signal
            )
      const resultMeta: BatchMeta = {
        model: result.model,
        provider: result.provider,
        seed: result.seed,
        durationMs: result.durationMs
      }
      setRawBlobs(result.blobs)
      replaceRawUrls(result.blobs.map((blob) => URL.createObjectURL(blob)))
      setMeta(resultMeta)
      setProgress(
        mode === 'edit'
          ? `已生成 ${result.blobs.length} 张改图`
          : `已生成 ${result.blobs.length} 张`
      )
      // 整组存进「历史生成」（缩略图异步做，不挡当前结果展示）
      void archiveBatch(result.blobs, resultMeta, text)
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
      void loadStatus(true)
    }
  }

  async function saveCandidate(index: number): Promise<string | null> {
    const preview = previews[index]
    if (!preview) return null
    if (savedIds[index]) return savedIds[index]
    const id = await saveExport(
      preview.blob,
      aiFileName(
        namePrefix.trim() || 'AI',
        prompt.trim(),
        mode === 'edit' ? '改图' : aiStyleLabel(styleId),
        index
      )
    )
    await addTag(id, 'AI')
    for (const tag of parseTags(extraTags)) await addTag(id, tag)
    if (saveCollectionId && collections.some((item) => item.id === saveCollectionId)) {
      await addAssetsToCollection([id], saveCollectionId)
    }
    setSavedIds((previous) => ({ ...previous, [index]: id }))
    return id
  }

  async function handleSaveOne(index: number): Promise<void> {
    if (savingIndex !== null) return
    setError('')
    setSavingIndex(index)
    try {
      await saveCandidate(index)
      notify('已存入图库并打上「AI」标签')
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : '保存失败')
    } finally {
      setSavingIndex(null)
    }
  }

  function batchRowForMood(mood: { label: string; prompt: string }): AiBatchRow {
    return {
      label: mood.label,
      prompt:
        batchMode === 'edit'
          ? `把表情改成：${mood.prompt}，保持角色设计、姿势和画风不变`
          : mood.prompt
    }
  }

  function toggleBatchMood(mood: { label: string; prompt: string }): void {
    if (batchRunning) return
    setBatchRows((previous) => {
      if (previous.some((row) => row.label === mood.label)) {
        return previous.filter((row) => row.label !== mood.label)
      }
      if (previous.length >= BATCH_MAX) {
        notify(`批量条目最多 ${BATCH_MAX} 条，先删几条再加`)
        return previous
      }
      return [...previous, batchRowForMood(mood)]
    })
  }

  function applyBatchMoodPreset(): void {
    if (batchRunning) return
    setBatchRows(
      AI_MOODS.filter((mood) => BATCH_MOOD_LABELS.includes(mood.label)).map((mood) =>
        batchRowForMood(mood)
      )
    )
  }

  function updateBatchRow(index: number, patch: Partial<AiBatchRow>): void {
    setBatchRows((previous) =>
      previous.map((row, current) => (current === index ? { ...row, ...patch } : row))
    )
  }

  function removeBatchRow(index: number): void {
    if (batchRunning) return
    setBatchRows((previous) => previous.filter((_, current) => current !== index))
  }

  function resetBatchResults(): void {
    for (const item of batchItemsRef.current) {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl)
      if (item.rawUrl) URL.revokeObjectURL(item.rawUrl)
    }
    batchItemsRef.current = []
    batchCollectionRef.current = null
    setBatchItems([])
    setBatchError('')
    setBatchSaving(false)
  }

  async function ensureBatchCollection(): Promise<string | null> {
    if (batchCollectionRef.current) return batchCollectionRef.current
    const name = batchCollectionName.trim() || `AI批量_${batchStamp()}`
    try {
      const id = await createCollection(name)
      if (id) batchCollectionRef.current = id
      return id
    } catch {
      return null
    }
  }

  async function saveBatchEntry(index: number, label: string, blob: Blob, promptText: string): Promise<string | null> {
    const collectionId = await ensureBatchCollection()
    const id = await saveExport(
      blob,
      aiFileName(namePrefix.trim() || 'AI', label || promptText, '批量', index)
    )
    await addTag(id, 'AI')
    for (const tag of parseTags(extraTags)) await addTag(id, tag)
    if (collectionId) await addAssetsToCollection([id], collectionId)
    return id
  }

  async function handleSaveOneBatch(index: number): Promise<void> {
    if (batchSaving || batchRunning) return
    const item = batchItems[index]
    if (!item || item.status !== 'done' || !item.previewBlob || item.savedId) return
    setBatchSaving(true)
    setBatchError('')
    try {
      const id = await saveBatchEntry(index, item.label, item.previewBlob, item.prompt)
      if (id) {
        setBatchItems((previous) =>
          previous.map((entry, current) => (current === index ? { ...entry, savedId: id } : entry))
        )
      }
      notify('已存入图库并加入批量合集')
    } catch (saveError) {
      setBatchError(saveError instanceof Error ? saveError.message : '入库失败')
    } finally {
      setBatchSaving(false)
    }
  }

  async function handleSaveAllBatch(): Promise<void> {
    if (batchSaving || batchRunning) return
    const entries = batchItems
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item.status === 'done' && !item.savedId && item.previewBlob)
    if (entries.length === 0) return
    setBatchSaving(true)
    setBatchError('')
    let saved = 0
    try {
      for (const { item, index } of entries) {
        const id = await saveBatchEntry(index, item.label, item.previewBlob as Blob, item.prompt)
        if (id) {
          saved += 1
          setBatchItems((previous) =>
            previous.map((entry, current) =>
              current === index ? { ...entry, savedId: id } : entry
            )
          )
        }
      }
      notify(saved > 0 ? `已入库 ${saved} 张批量结果` : '这些结果已经入库过了')
    } catch (saveError) {
      setBatchError(saveError instanceof Error ? saveError.message : '入库失败')
    } finally {
      setBatchSaving(false)
    }
  }

  async function handleRunBatch(): Promise<void> {
    if (batchRunning || batchSaving || busy || !session || !status) return
    const rows = batchRows
      .map((row) => ({ label: row.label.trim(), prompt: row.prompt.trim() }))
      .filter((row) => row.prompt)
    if (rows.length === 0) {
      setBatchError('至少添加一条有指令 / 变化词的条目（可以点「9 表情预设」）')
      return
    }
    if (batchMode === 'edit') {
      if (status.capabilities.edit === false) {
        setBatchError('当前 AI 服务不支持参考图编辑')
        return
      }
      if (refImages.length === 0) {
        setBatchError('参考图改图批量需要先放参考图（拖入 / Ctrl+V / 从图库选）')
        return
      }
    }
    setBatchError('')
    resetBatchResults()
    const initial: BatchItem[] = rows.map((row, index) => ({
      key: `${Date.now()}-${index}`,
      label: row.label || `第 ${index + 1} 张`,
      prompt: row.prompt,
      status: 'pending'
    }))
    setBatchItems(initial)
    setBatchRunning(true)
    const controller = new AbortController()
    batchAbortRef.current = controller
    const startedAt = Date.now()
    const doneEntries: Array<{ index: number; label: string; prompt: string; previewBlob: Blob; rawBlob: Blob }> = []
    let lastMeta: BatchMeta | null = null
    const updateItem = (index: number, patch: Partial<BatchItem>): void => {
      setBatchItems((previous) =>
        previous.map((item, current) => (current === index ? { ...item, ...patch } : item))
      )
    }
    try {
      let baseSeed: number | undefined
      if (seedInput.trim()) {
        const parsed = Number(seedInput.trim())
        if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 2147483647) baseSeed = parsed
      }
      const editRefs =
        batchMode === 'edit'
          ? await Promise.all(refImages.map((item) => blobToReferenceDataUrl(item.blob)))
          : []
      const common = batchBase.trim()
      for (let index = 0; index < rows.length; index += 1) {
        if (controller.signal.aborted) break
        const row = rows[index]
        updateItem(index, { status: 'running' })
        try {
          const result =
            batchMode === 'edit'
              ? await editAiImages(
                  session,
                  {
                    prompt: common ? `${row.prompt}；${common}` : row.prompt,
                    negative: negative.trim() || AI_DEFAULT_NEGATIVE,
                    count: 1,
                    size: sizeChoice === 'auto' ? undefined : Number(sizeChoice),
                    seed: baseSeed === undefined ? undefined : baseSeed + index,
                    provider: status.provider,
                    aspect: aspectChoice === 'auto' ? undefined : aspectChoice,
                    transparent: supportsTransparent && transparentBackground ? true : undefined,
                    model: activeModel,
                    images: editRefs
                  },
                  controller.signal
                )
              : await generateAiImages(
                  session,
                  {
                    prompt: composeAiPrompt(common ? `${common}，${row.prompt}` : row.prompt, styleId),
                    negative: negative.trim() || AI_DEFAULT_NEGATIVE,
                    count: 1,
                    size: sizeChoice === 'auto' ? undefined : Number(sizeChoice),
                    seed: baseSeed === undefined ? undefined : baseSeed + index,
                    provider: status.provider,
                    aspect: aspectChoice === 'auto' ? undefined : aspectChoice,
                    transparent: supportsTransparent && transparentBackground ? true : undefined,
                    model: activeModel
                  },
                  controller.signal
                )
          const rawBlob = result.blobs[0]
          if (!rawBlob) throw new Error('AI 没有返回图片')
          const processed = await processAiImage(rawBlob, {
            removeBackground,
            outline,
            outputSpec,
            customWidth: Number(customWidthInput) || 512,
            customHeight: Number(customHeightInput) || 512
          })
          const rawUrl = URL.createObjectURL(rawBlob)
          const previewUrl = URL.createObjectURL(processed.blob)
          lastMeta = {
            model: result.model,
            provider: result.provider,
            seed: result.seed,
            durationMs: result.durationMs
          }
          doneEntries.push({
            index,
            label: row.label || `第 ${index + 1} 张`,
            prompt: row.prompt,
            previewBlob: processed.blob,
            rawBlob
          })
          updateItem(index, {
            status: 'done',
            previewBlob: processed.blob,
            previewUrl,
            rawUrl,
            backgroundRemoved: processed.backgroundRemoved
          })
        } catch (itemError) {
          if (controller.signal.aborted) {
            updateItem(index, { status: 'cancelled' })
            break
          }
          updateItem(index, {
            status: 'failed',
            error: itemError instanceof Error ? itemError.message : '生成失败'
          })
        }
      }
      void loadStatus(true)
    } finally {
      if (controller.signal.aborted) {
        setBatchItems((previous) =>
          previous.map((item) =>
            item.status === 'pending' || item.status === 'running'
              ? { ...item, status: 'cancelled' as BatchItemStatus }
              : item
          )
        )
      }
      batchAbortRef.current = null
      setBatchRunning(false)
    }
    const elapsed = Date.now() - startedAt
    let archivedId: string | null = null
    if (doneEntries.length > 0) {
      const labelSummary = rows
        .map((row) => row.label || '未命名')
        .join('、')
        .slice(0, 20)
      archivedId = await archiveBatch(
        doneEntries.map((entry) => entry.rawBlob),
        lastMeta ?? {
          model: status.model,
          provider: status.provider,
          seed: 0,
          durationMs: elapsed
        },
        `批量生成 · ${labelSummary}（${doneEntries.length}/${rows.length} 张）`,
        { mode: batchMode, styleId, negative }
      )
    }
    if (batchAutoSave && doneEntries.length > 0) {
      setBatchSaving(true)
      let saved = 0
      const savedByHistoryIndex: Record<number, string> = {}
      try {
        for (let entryIndex = 0; entryIndex < doneEntries.length; entryIndex += 1) {
          const entry = doneEntries[entryIndex]
          try {
            const id = await saveBatchEntry(entry.index, entry.label, entry.previewBlob, entry.prompt)
            if (id) {
              saved += 1
              savedByHistoryIndex[entryIndex] = id
              setBatchItems((previous) =>
                previous.map((item, current) =>
                  current === entry.index ? { ...item, savedId: id } : item
                )
              )
            }
          } catch {
            // 单张入库失败不影响其它
          }
        }
        // 自动入库的结果同步回历史：历史页直接显示「已入库 / 保存剩余」
        if (archivedId && Object.keys(savedByHistoryIndex).length > 0) {
          setHistory(await updateAiHistory(archivedId, { savedIds: savedByHistoryIndex }))
        }
      } finally {
        setBatchSaving(false)
      }
      notify(
        saved > 0
          ? `批量生成完成：${doneEntries.length} / ${rows.length} 张，已入库 ${saved} 张并建好合集`
          : `批量生成完成：${doneEntries.length} / ${rows.length} 张（自动入库没有成功，可手动入库）`
      )
    } else if (doneEntries.length > 0) {
      notify(`批量生成完成：${doneEntries.length} / ${rows.length} 张（未自动入库，可点「全部入库」）`)
    } else if (!controller.signal.aborted) {
      setBatchError('这一批没有成功的图片，看看卡片上的失败原因')
    }
  }

  // 把批量条目里这一行收藏为自定义指令（「我的指令」）
  function handleBookmarkRow(index: number): void {
    const row = batchRows[index]
    if (!row || !row.prompt.trim()) return
    const prompt = row.prompt.trim()
    const existed = customPrompts.some((item) => item.prompt === prompt)
    const next = saveCustomPrompt({ label: row.label, prompt })
    setCustomPrompts(next)
    const saved = next.find((item) => item.prompt === prompt)
    const label = saved?.label ?? prompt.slice(0, 12)
    notify(
      existed
        ? `已更新指令「${label}」`
        : `已收藏指令「${label}」，可在「我的指令」里一键添加`
    )
  }

  function addCustomPromptRow(item: AiCustomPrompt): void {
    if (batchRunning) return
    if (batchRows.some((row) => row.prompt.trim() === item.prompt)) {
      notify(`「${item.label}」已经在批量条目里了`)
      return
    }
    if (batchRows.length >= BATCH_MAX) {
      notify(`批量条目最多 ${BATCH_MAX} 条，先删几条再加`)
      return
    }
    setBatchRows((previous) => [...previous, { label: item.label, prompt: item.prompt }])
  }

  function startEditCustom(item: AiCustomPrompt): void {
    setEditingCustomId(item.id)
    setEditCustomLabel(item.label)
    setEditCustomPrompt(item.prompt)
  }

  function saveEditCustom(): void {
    if (!editingCustomId) return
    if (!editCustomPrompt.trim()) {
      notify('指令内容不能为空')
      return
    }
    setCustomPrompts(
      saveCustomPrompt({ id: editingCustomId, label: editCustomLabel, prompt: editCustomPrompt })
    )
    setEditingCustomId(null)
    notify('已更新自定义指令')
  }

  function handleDeleteCustom(item: AiCustomPrompt): void {
    if (!window.confirm(`删除自定义指令「${item.label}」？批量条目里已添加的不受影响。`)) return
    const next = removeCustomPrompt(item.id)
    setCustomPrompts(next)
    if (editingCustomId === item.id) setEditingCustomId(null)
    if (next.length === 0) setCustomManagerOpen(false)
    notify('已删除自定义指令')
  }

  // 「历史生成」里直接保存整组到图库（不用先载入）；已入库的索引跳过,结果写回历史 meta
  async function handleSaveHistoryGroup(item: AiHistoryMeta): Promise<void> {
    if (busy || historySavingId) return
    setHistorySavingId(item.id)
    try {
      const blobs = await readAiHistoryBlobs(item.id)
      if (blobs.length === 0) {
        setError('这组历史的图片已不在本机（可能已被删除）')
        setHistory(await readAiHistoryList())
        return
      }
      const saved: Record<number, string> = { ...(item.savedIds ?? {}) }
      let added = 0
      for (let index = 0; index < blobs.length; index += 1) {
        if (saved[index]) continue
        const id = await saveExport(
          blobs[index],
          aiFileName(
            namePrefix.trim() || 'AI',
            item.prompt || '历史生成',
            item.mode === 'edit' ? '改图' : aiStyleLabel(item.styleId),
            index
          )
        )
        if (id) {
          await addTag(id, 'AI')
          saved[index] = id
          added += 1
          setHistory(await updateAiHistory(item.id, { savedIds: saved }))
        }
      }
      notify(
        added > 0
          ? `已把 ${added} 张历史图存入图库（自动打 AI 标签）`
          : '这一组的图都已经入库过了'
      )
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : '保存失败')
    } finally {
      setHistorySavingId(null)
    }
  }

  async function handleApplySaveOptions(): Promise<void> {
    if (busy || savingIndex !== null) return
    const ids = Object.values(savedIds).filter(Boolean)
    if (ids.length === 0) return
    const tags = parseTags(extraTags)
    const collectionValid =
      Boolean(saveCollectionId) && collections.some((item) => item.id === saveCollectionId)
    if (!collectionValid && tags.length === 0) {
      setError('先选一个入库合集或填至少一个附加标签，再点「应用到已入库」')
      return
    }
    setError('')
    setSavingIndex(-1)
    try {
      if (collectionValid) await addAssetsToCollection(ids, saveCollectionId)
      for (const tag of tags) await batchAddTag(ids, tag)
      notify(`已更新 ${ids.length} 张已入库图片的合集 / 标签`)
    } catch (optionsError) {
      setError(optionsError instanceof Error ? optionsError.message : '应用入库设置失败')
    } finally {
      setSavingIndex(null)
    }
  }

  async function handleSaveAll(): Promise<void> {
    if (savingIndex !== null || previews.length === 0) return
    setError('')
    setSavingIndex(-1)
    try {
      let saved = 0
      for (let index = 0; index < previews.length; index += 1) {
        if (savedIds[index]) continue
        await saveCandidate(index)
        saved += 1
      }
      notify(saved > 0 ? `已入库 ${saved} 张 AI 表情` : '这些候选已经入库过了')
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : '保存失败')
    } finally {
      setSavingIndex(null)
    }
  }

  async function handleEdit(index: number): Promise<void> {
    if (savingIndex !== null) return
    setError('')
    setSavingIndex(index)
    try {
      const id = await saveCandidate(index)
      if (id) onOpenEditor(id)
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : '保存失败')
    } finally {
      setSavingIndex(null)
    }
  }

  // 每组生成结果归档到「历史生成」：先做小缩略图，再把原图 + 元信息写进本机 IndexedDB
  async function archiveBatch(
    blobs: Blob[],
    resultMeta: BatchMeta,
    text: string,
    options?: { mode?: 't2i' | 'edit'; styleId?: string; negative?: string }
  ): Promise<string | null> {
    try {
      const thumbs = await Promise.all(blobs.map((blob) => makeThumbDataUrl(blob, 160)))
      const item: AiHistoryMeta = {
        id: crypto.randomUUID(),
        createdAt: Date.now(),
        mode: options?.mode ?? mode,
        prompt: text,
        styleId: options?.styleId ?? styleId,
        negative: options?.negative ?? negative,
        meta: resultMeta,
        count: blobs.length,
        thumbs
      }
      setHistory(await addAiHistory(item, blobs))
      return item.id
    } catch {
      // 历史归档失败不影响当前结果
      return null
    }
  }

  async function handleLoadHistory(item: AiHistoryMeta): Promise<void> {
    if (busy) return
    const blobs = await readAiHistoryBlobs(item.id)
    if (blobs.length === 0) {
      setError('这组历史的图片已不在本机（可能已被删除）')
      setHistory(await readAiHistoryList())
      return
    }
    setError('')
    setShowRaw(false)
    setZoom(null)
    setSavedIds(item.savedIds ? { ...item.savedIds } : {})
    setMeta(item.meta ?? null)
    setMode(item.mode === 'edit' ? 'edit' : 't2i')
    setTab('generate')
    setPrompt(item.prompt ?? '')
    setStyleId(item.styleId || 'auto')
    setNegative(item.negative ?? '')
    setRawBlobs(blobs)
    replaceRawUrls(blobs.map((blob) => URL.createObjectURL(blob)))
    setProgress(`已载入历史生成（${blobs.length} 张），可继续入库 / 重生成 / 继续改`)
  }

  async function handleDeleteHistoryItem(item: AiHistoryMeta): Promise<void> {
    if (!window.confirm(`删除这组历史生成（${item.count} 张）？已入库到图库的图不受影响。`)) return
    setHistory(await removeAiHistory(item.id))
  }

  async function handleDeleteHistoryImage(item: AiHistoryMeta, index: number): Promise<void> {
    if (busy) return
    const blobs = await readAiHistoryBlobs(item.id)
    const nextBlobs = blobs.filter((_, current) => current !== index)
    if (nextBlobs.length === 0) {
      setHistory(await removeAiHistory(item.id))
      return
    }
    const nextThumbs = item.thumbs.filter((_, current) => current !== index)
    const nextSaved: Record<number, string> = {}
    for (const [key, value] of Object.entries(item.savedIds ?? {})) {
      const current = Number(key)
      if (current < index) nextSaved[current] = value
      else if (current > index) nextSaved[current - 1] = value
    }
    setHistory(
      await updateAiHistory(
        item.id,
        { count: nextBlobs.length, thumbs: nextThumbs, savedIds: nextSaved },
        nextBlobs
      )
    )
  }

  async function handleClearHistory(): Promise<void> {
    if (history.length === 0) return
    if (!window.confirm('清空所有历史生成？已入库到图库的图不受影响。')) return
    await clearAiHistory()
    setHistory([])
  }

  // 用当前描述 / 选项 / 参考图只重生成这一张（随机种子），替换对应候选
  async function handleRegen(index: number): Promise<void> {
    if (busy || regenIndex !== null || !session || !status) return
    if (!rawBlobs[index]) return
    const text = prompt.trim()
    if (!text) {
      setError(mode === 'edit' ? '指令为空，无法重新生成' : '描述为空，无法重新生成')
      return
    }
    if (mode === 'edit' && refImages.length === 0) {
      setError('参考图已移除，无法单独重生成；请重新添加参考图')
      return
    }
    setError('')
    setRegenIndex(index)
    try {
      const result =
        mode === 'edit'
          ? await editAiImages(session, {
              prompt: text,
              negative: negative.trim() || AI_DEFAULT_NEGATIVE,
              count: 1,
              size: sizeChoice === 'auto' ? undefined : Number(sizeChoice),
              provider: status.provider,
              aspect: aspectChoice === 'auto' ? undefined : aspectChoice,
              transparent: supportsTransparent && transparentBackground ? true : undefined,
              model: activeModel,
              images: await Promise.all(refImages.map((item) => blobToReferenceDataUrl(item.blob)))
            })
          : await generateAiImages(session, {
              prompt: composeAiPrompt(text, styleId),
              negative: negative.trim() || AI_DEFAULT_NEGATIVE,
              count: 1,
              size: sizeChoice === 'auto' ? undefined : Number(sizeChoice),
              provider: status.provider,
              aspect: aspectChoice === 'auto' ? undefined : aspectChoice,
              transparent: supportsTransparent && transparentBackground ? true : undefined,
              model: activeModel
            })
      const fresh = result.blobs[0]
      if (!fresh) throw new Error('AI 没有返回图片')
      const nextBlobs = rawBlobs.map((blob, current) => (current === index ? fresh : blob))
      setRawBlobs(nextBlobs)
      replaceRawUrls(nextBlobs.map((blob) => URL.createObjectURL(blob)))
      setSavedIds((previous) => {
        const next = { ...previous }
        delete next[index]
        return next
      })
      setMeta({ model: result.model, provider: result.provider, seed: result.seed, durationMs: result.durationMs })
      setProgress(`已重新生成候选 ${index + 1}`)
      void loadStatus(true)
    } catch (regenError) {
      setError(regenError instanceof Error ? regenError.message : '重新生成失败')
    } finally {
      setRegenIndex(null)
    }
  }

  function handleDiscard(index: number): void {
    if (busy || regenIndex !== null) return
    if (!rawBlobs[index]) return
    const nextBlobs = rawBlobs.filter((_, current) => current !== index)
    const nextSaved: Record<number, string> = {}
    for (const [key, value] of Object.entries(savedIds)) {
      const current = Number(key)
      if (current < index) nextSaved[current] = value
      else if (current > index) nextSaved[current - 1] = value
    }
    setRawBlobs(nextBlobs)
    replaceRawUrls(nextBlobs.map((blob) => URL.createObjectURL(blob)))
    setSavedIds(nextSaved)
    if (nextBlobs.length === 0) {
      setMeta(null)
      setProgress('')
    } else {
      setProgress(`已丢弃候选 ${index + 1}，还剩 ${nextBlobs.length} 张`)
    }
  }

  // 把某张候选的原始生成图设为新的参考图 1，继续下一轮修改（改图迭代）
  function handleContinueEdit(index: number): void {
    const blob = rawBlobs[index]
    if (busy || regenIndex !== null || !blob) return
    for (const item of refImages) URL.revokeObjectURL(item.url)
    setMode('edit')
    setTab('generate')
    setRefImages([
      {
        id: crypto.randomUUID(),
        blob,
        url: URL.createObjectURL(blob),
        name: `候选 ${index + 1}`
      }
    ])
    clearResults()
    notify(`已把候选 ${index + 1} 设为参考图 1，写一句新指令再点「开始改图」`)
  }

  function openZoom(url: string, label: string): void {
    setZoom({ url, label })
  }

  const canGenerate = Boolean(
    session &&
      status &&
      prompt.trim() &&
      !busy &&
      !batchRunning &&
      regenIndex === null &&
      status.online !== false &&
      (mode === 't2i' || refImages.length > 0)
  )
  const currentCount = mode === 'edit' ? editCount : count
  const maxPrompt = status?.limits.maxPrompt ?? 1000
  const hasDraftContent = Boolean(
    prompt.trim() ||
      negative.trim() ||
      seedInput.trim() ||
      refImages.length > 0 ||
      rawBlobs.length > 0 ||
      batchRows.length > 0 ||
      batchBase.trim()
  )
  const savedCount = Object.keys(savedIds).length
  const validBatchRows = batchRows.filter((row) => row.prompt.trim())
  const canRunBatch = Boolean(
    session &&
      status &&
      !batchRunning &&
      !batchSaving &&
      !busy &&
      status.online !== false &&
      validBatchRows.length > 0 &&
      (batchMode === 't2i' || (refImages.length > 0 && status.capabilities.edit !== false))
  )

  return (
    <div
      className={embedded ? 'page-embed' : 'settings-overlay'}
      onDragOver={(event) => {
        if (Array.from(event.dataTransfer.types).includes('Files')) event.preventDefault()
      }}
      onDrop={handleRootDrop}
      onMouseDown={
        embedded
          ? undefined
          : (event) => {
              if (event.target === event.currentTarget && !busy) onClose()
            }
      }
    >
      <div className="settings-panel ai-studio-panel">
        <div className="settings-head">
          <div>
            <h2>AI 表情工坊</h2>
            <p>描述一句生成新表情，或上传参考图用一句话改图；自动去白底、裁边、描边后入库。</p>
          </div>
          <div className="ai-head-actions">
            {hasDraftContent && !busy && (
              <button
                className="filter-btn ai-clear-draft"
                type="button"
                title="清空描述、参考图与未保存的候选，并删除本机草稿（已入库的图不受影响）"
                onClick={handleClearDraft}
              >
                清空草稿
              </button>
            )}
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

        {!session ? (
          <div className="ai-studio-empty">
            <Sparkles size={26} />
            <strong>先在「我的」登录云端账号</strong>
            <span>AI 工坊由服务端代理生成（本地 ComfyUI 或云端 API），需要一个登录账号。</span>
            <button className="primary" type="button" onClick={onOpenProfile}>
              去登录
            </button>
          </div>
        ) : statusError ? (
          <div className="ai-studio-empty">
            <strong>读取 AI 服务状态失败</strong>
            <span>{statusError}</span>
            <div className="ai-studio-empty-actions">
              <button className="filter-btn" type="button" onClick={() => void loadStatus()}>
                <RefreshCw size={13} />
                重试
              </button>
              <button className="filter-btn" type="button" onClick={onOpenProfile}>
                去「我的」检查账号
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="ai-studio-status">
              {statusLoading ? (
                <span>正在检测 AI 服务…</span>
              ) : status ? (
                <>
                  {status.providers && status.providers.length > 0 ? (
                    <select
                      className={`ai-provider-select ${status.provider === 'mock' ? 'mock' : ''}`}
                      value={providerPref}
                      disabled={busy || batchRunning}
                      aria-label="AI 服务商"
                      title="选择 AI 服务商（保存为这台设备的偏好；标「未配置」的需要先在服务端 .env 配置对应 Key / 模型）"
                      onChange={(event) => handleProviderChange(event.target.value)}
                    >
                      <option value="">
                        跟随服务端默认
                        {status.providers.find((item) => item.default)
                          ? `（${status.providers.find((item) => item.default)?.label}）`
                          : ''}
                      </option>
                      {status.providers.map((item) => (
                        <option key={item.id} value={item.id} disabled={!item.configured}>
                          {item.label}
                          {item.configured ? '' : '（未配置）'}
                          {item.default ? ' · 默认' : ''}
                        </option>
                      ))}
                      {providerPref &&
                        !status.providers.some((item) => item.id === providerPref) && (
                          <option value={providerPref}>{providerPref}（服务端未提供）</option>
                        )}
                    </select>
                  ) : (
                    <span className={`ai-badge ${status.provider === 'mock' ? 'mock' : ''}`}>
                      {status.label}
                    </span>
                  )}
                  {status.models && status.models.length > 1 ? (
                    <select
                      className="ai-model-select"
                      value={status.models.includes(status.model) ? status.model : status.models[0]}
                      disabled={busy || batchRunning}
                      aria-label="模型"
                      title="选择当前服务商的模型（保存在本机；需要服务端已配置该模型，方舟还需账号已开通对应模型）"
                      onChange={(event) => handleModelChange(event.target.value)}
                    >
                      {status.models.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="ai-model">{status.model}</span>
                  )}
                  {status.keySource === 'user' && (
                    <span
                      className="ai-user-key"
                      title="当前服务商使用的是你在「设置 → AI 工坊」里填写的 API Key"
                    >
                      自有 Key
                    </span>
                  )}
                  {status.notice && (
                    <span className="ai-notice" title={status.notice}>
                      {status.notice}
                    </span>
                  )}
                  {status.online === true && <span className="ai-online">已连接</span>}
                  {status.online === false && (
                    <span className="ai-offline">
                      {status.detail || 'AI 服务不可用'}
                      <button type="button" onClick={() => void loadStatus()}>
                        重新检测
                      </button>
                    </span>
                  )}
                  {status.online === true && status.detail && (
                    <span className="ai-detail" title={status.detail}>
                      {status.detail}
                    </span>
                  )}
                  <span
                    className="ai-limit"
                    title={
                      status.usage
                        ? `本小时已用 ${status.usage.used} 次，约 ${new Date(status.usage.resetAt).toLocaleTimeString()} 恢复额度`
                        : undefined
                    }
                  >
                    每小时 {status.limits.rateLimitPerHour} 次
                    {status.usage ? ` · 剩余 ${status.usage.remaining} 次` : ''}
                  </span>
                </>
              ) : null}
            </div>

            <div className="ai-mode-tabs" role="tablist">
              <button
                className={tab === 'generate' && mode === 't2i' ? 'active' : ''}
                type="button"
                disabled={busy || batchRunning}
                onClick={() => {
                  setTab('generate')
                  switchMode('t2i')
                }}
              >
                文生表情
              </button>
              <button
                className={tab === 'generate' && mode === 'edit' ? 'active' : ''}
                type="button"
                disabled={busy || batchRunning || status?.capabilities.edit === false}
                title={
                  status?.capabilities.edit === false
                    ? status.provider === 'comfyui'
                      ? '服务端未配置参考图编辑工作流'
                      : '当前 AI 服务不支持参考图编辑'
                    : '上传参考图，用一句话改表情 / 换风格 / 换角色'
                }
                onClick={() => {
                  setTab('generate')
                  switchMode('edit')
                }}
              >
                参考图改图
              </button>
              <button
                className={tab === 'batch' ? 'active' : ''}
                type="button"
                disabled={busy || batchRunning}
                title="批量生成：固定参考图 / 描述，按多个情绪或指令各生成一张，可自动入库并建合集"
                onClick={() => setTab('batch')}
              >
                批量生成
              </button>
              <button
                className={tab === 'kitchen' ? 'active' : ''}
                type="button"
                disabled={busy || batchRunning || status?.capabilities.edit === false}
                title={
                  status?.capabilities.edit === false
                    ? '当前 AI 服务不支持参考图编辑，Emoji 厨房不可用'
                    : 'Emoji 厨房：选两个 Emoji（或 Emoji + 道具），AI 融合成一个新贴纸'
                }
                onClick={() => setTab('kitchen')}
              >
                Emoji 厨房
              </button>
              <button
                className={tab === 'cards' ? 'active' : ''}
                type="button"
                disabled={busy || batchRunning}
                title="管理角色卡：改名、删除、一键带进参考图改图"
                onClick={() => setTab('cards')}
              >
                角色卡{cards.length > 0 ? `（${cards.length}）` : ''}
              </button>
              <button
                className={tab === 'history' ? 'active' : ''}
                type="button"
                disabled={busy || batchRunning}
                title="所有生成过的图片存档（本机，可手动删）"
                onClick={() => setTab('history')}
              >
                历史生成{history.length > 0 ? `（${history.length}）` : ''}
              </button>
              {status && status.capabilities.edit === false && (
                <span className="ai-mode-hint">
                  {status.provider === 'comfyui'
                    ? '当前服务未配置参考图编辑工作流'
                    : '当前 AI 服务不支持参考图编辑'}
                </span>
              )}
            </div>

            {tab === 'kitchen' && (
              <AiKitchenPanel
                session={session}
                status={status}
                activeModel={activeModel}
                onOpenEditor={onOpenEditor}
                onHistoryChanged={async () => {
                  setHistory(await readAiHistoryList())
                }}
                onUsageChanged={() => void loadStatus(true)}
              />
            )}

            {tab === 'cards' && (
              <AiCardsPanel
                cards={cards}
                maxCards={aiLimits.cardsLimit}
                busy={busy}
                onApply={applyCard}
                onRename={(id, name) => setCards(renameAiCard(id, name))}
                onDelete={(id) => setCards(removeAiCard(id))}
                onGoEdit={() => {
                  setTab('generate')
                  switchMode('edit')
                }}
              />
            )}

            {tab === 'history' && (
              <AiHistoryPanel
                items={history}
                maxItems={aiLimits.historyLimit}
                busy={busy}
                onLoad={(item) => void handleLoadHistory(item)}
                onDelete={(item) => void handleDeleteHistoryItem(item)}
                onDeleteImage={(item, index) => void handleDeleteHistoryImage(item, index)}
                onCompare={(item, index) => void toggleCompareHistory(item, index)}
                onSave={(item) => void handleSaveHistoryGroup(item)}
                savingId={historySavingId}
                onClear={() => void handleClearHistory()}
                onZoom={openZoom}
              />
            )}

            {tab === 'batch' && (
              <>
                <section className="settings-section">
                  <h5>批量生成</h5>
                  <div className="ai-moods">
                    <span>来源：</span>
                    <button
                      className={`new-canvas-chip ${batchMode === 'edit' ? 'active' : ''}`}
                      type="button"
                      disabled={batchRunning}
                      title="固定参考图，每条指令各生成一张（角色表情包套图）"
                      onClick={() => setBatchMode('edit')}
                    >
                      参考图改图
                    </button>
                    <button
                      className={`new-canvas-chip ${batchMode === 't2i' ? 'active' : ''}`}
                      type="button"
                      disabled={batchRunning}
                      title="固定描述与风格，每条变化词各生成一张"
                      onClick={() => setBatchMode('t2i')}
                    >
                      文生表情
                    </button>
                  </div>
                  {batchMode === 'edit' && (
                    <div className="ai-batch-refs">
                      {refImages.length === 0 ? (
                        <div className="ai-batch-ref-empty">
                          <span>还没有参考图：直接拖图片进来 / Ctrl+V 粘贴，或</span>
                          <div className="ai-ref-actions">
                            <button
                              className="filter-btn"
                              type="button"
                              disabled={batchRunning}
                              onClick={() => refInputRef.current?.click()}
                            >
                              <Upload size={12} />
                              添加参考图
                            </button>
                            <button
                              className="filter-btn"
                              type="button"
                              disabled={batchRunning || assets.length === 0}
                              onClick={() => setPickerOpen(true)}
                            >
                              <ImageIcon size={12} />
                              从图库选
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="ai-batch-ref-thumbs">
                            {refImages.map((item, index) => (
                              <span
                                className="ai-batch-ref-thumb"
                                key={item.id}
                                title={`图${index + 1} · ${item.name}`}
                              >
                                <img src={item.url} alt={item.name} draggable={false} />
                                <button
                                  type="button"
                                  disabled={batchRunning}
                                  title="移除参考图"
                                  onClick={() => removeRef(item.id)}
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                          <div className="ai-batch-ref-actions">
                            <span>
                              已放 {refImages.length} 张（和「参考图改图」共用参考图，替换 / 排序 / 角色卡在那里操作）
                            </span>
                            <button
                              className="filter-btn"
                              type="button"
                              disabled={batchRunning || refImages.length >= maxRefImages}
                              onClick={() => refInputRef.current?.click()}
                            >
                              <Upload size={12} />
                              添加
                            </button>
                            <button
                              className="filter-btn"
                              type="button"
                              disabled={
                                batchRunning ||
                                refImages.length >= maxRefImages ||
                                assets.length === 0
                              }
                              onClick={() => setPickerOpen(true)}
                            >
                              <ImageIcon size={12} />
                              从图库选
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                  <textarea
                    className="ai-prompt"
                    rows={2}
                    maxLength={maxPrompt}
                    value={batchBase}
                    disabled={batchRunning}
                    onChange={(event) => setBatchBase(event.target.value)}
                    placeholder={
                      batchMode === 'edit'
                        ? '共同要求（可选，追加到每条指令后面）：例如 保持贴纸风格、纯白背景、不要文字'
                        : '基础描述（可选，每条都会带上）：例如 一只橘猫 / 一个打工人'
                    }
                  />
                </section>

                <section className="settings-section">
                  <div className="ai-result-head">
                    <h5>
                      批量条目（共 {validBatchRows.length} 张，最多 {BATCH_MAX} 条）
                    </h5>
                    <div className="ai-ref-actions">
                      <button
                        className="filter-btn"
                        type="button"
                        disabled={batchRunning}
                        title="套用 9 个常用情绪：开心 / 无语 / 震惊 / 生气 / 委屈 / 摸鱼中 / 收到 / 谢谢 / 晚安"
                        onClick={applyBatchMoodPreset}
                      >
                        9 表情预设
                      </button>
                      <button
                        className="filter-btn"
                        type="button"
                        disabled={batchRunning || batchRows.length === 0}
                        onClick={() => setBatchRows([])}
                      >
                        清空条目
                      </button>
                    </div>
                  </div>
                  <div className="ai-moods ai-plays">
                    <span>点情绪添加：</span>
                    {AI_MOODS.map((mood) => {
                      const exists = batchRows.some((row) => row.label === mood.label)
                      return (
                        <button
                          key={mood.label}
                          className={`new-canvas-chip ${exists ? 'active' : ''}`}
                          type="button"
                          disabled={batchRunning}
                          title={
                            exists
                              ? `移除「${mood.label}」条目`
                              : batchMode === 'edit'
                                ? `添加一条「${mood.label}」`
                                : `添加变化词「${mood.prompt}」`
                          }
                          onClick={() => toggleBatchMood(mood)}
                        >
                          {mood.label}
                        </button>
                      )
                    })}
                  </div>
                  <div className="ai-moods ai-custom-row">
                    <span>我的指令：</span>
                    {customPrompts.length === 0 ? (
                      <span className="ai-custom-empty">
                        暂无，想复用某条就在下面点它右侧的书签图标收藏
                      </span>
                    ) : (
                      <>
                        {customPrompts.map((item) => {
                          const inRows = batchRows.some((row) => row.prompt.trim() === item.prompt)
                          return (
                            <button
                              key={item.id}
                              className={`new-canvas-chip ${inRows ? 'active' : ''}`}
                              type="button"
                              disabled={batchRunning}
                              title={
                                inRows
                                  ? `已在批量条目里：${item.prompt}`
                                  : `点一下加进批量条目：${item.prompt}`
                              }
                              onClick={() => addCustomPromptRow(item)}
                            >
                              {item.label}
                            </button>
                          )
                        })}
                        <button
                          className="filter-btn ai-custom-manage-btn"
                          type="button"
                          title="管理自定义指令：改名称 / 改指令 / 删除"
                          onClick={() => {
                            setCustomManagerOpen((open) => !open)
                            setEditingCustomId(null)
                          }}
                        >
                          {customManagerOpen ? '收起管理' : `管理（${customPrompts.length}）`}
                        </button>
                      </>
                    )}
                  </div>
                  {customManagerOpen && customPrompts.length > 0 && (
                    <div className="ai-custom-manager">
                      {customPrompts.map((item) =>
                        editingCustomId === item.id ? (
                          <div className="ai-batch-row" key={item.id}>
                            <input
                              className="ai-batch-label"
                              value={editCustomLabel}
                              maxLength={16}
                              placeholder="名称"
                              autoFocus
                              disabled={batchRunning}
                              onChange={(event) => setEditCustomLabel(event.target.value)}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') saveEditCustom()
                                if (event.key === 'Escape') {
                                  event.stopPropagation()
                                  setEditingCustomId(null)
                                }
                              }}
                            />
                            <input
                              className="ai-batch-prompt"
                              value={editCustomPrompt}
                              maxLength={300}
                              placeholder="指令内容"
                              disabled={batchRunning}
                              onChange={(event) => setEditCustomPrompt(event.target.value)}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') saveEditCustom()
                                if (event.key === 'Escape') {
                                  event.stopPropagation()
                                  setEditingCustomId(null)
                                }
                              }}
                            />
                            <button
                              className="filter-btn ai-custom-item-btn"
                              type="button"
                              disabled={batchRunning}
                              onClick={saveEditCustom}
                            >
                              保存
                            </button>
                            <button
                              className="filter-btn ai-custom-item-btn"
                              type="button"
                              disabled={batchRunning}
                              onClick={() => setEditingCustomId(null)}
                            >
                              取消
                            </button>
                          </div>
                        ) : (
                          <div className="ai-custom-item" key={item.id}>
                            <span className="ai-custom-item-label" title={item.label}>
                              {item.label}
                            </span>
                            <span className="ai-custom-item-prompt" title={item.prompt}>
                              {item.prompt}
                            </span>
                            <button
                              className="filter-btn ai-custom-item-btn"
                              type="button"
                              disabled={batchRunning || batchRows.length >= BATCH_MAX}
                              title="加进批量条目"
                              onClick={() => addCustomPromptRow(item)}
                            >
                              ＋添加
                            </button>
                            <button
                              className="filter-btn ai-custom-item-btn"
                              type="button"
                              disabled={batchRunning}
                              title="编辑名称 / 指令"
                              onClick={() => startEditCustom(item)}
                            >
                              <Pencil size={11} />
                            </button>
                            <button
                              className="filter-btn ai-custom-item-btn ai-custom-danger"
                              type="button"
                              disabled={batchRunning}
                              title="删除这条自定义指令"
                              onClick={() => handleDeleteCustom(item)}
                            >
                              <Trash2 size={11} />
                            </button>
                          </div>
                        )
                      )}
                      <p className="ai-ref-hint">
                        这些指令只存在本机；在批量条目右侧点书签图标可继续收藏。删除指令不会影响已经加进批量条目的条目。
                      </p>
                    </div>
                  )}
                  {batchRows.length > 0 && (
                    <div className="ai-batch-rows">
                      {batchRows.map((row, index) => {
                        const trimmedPrompt = row.prompt.trim()
                        const bookmarked =
                          Boolean(trimmedPrompt) &&
                          customPrompts.some((item) => item.prompt === trimmedPrompt)
                        return (
                        <div className="ai-batch-row" key={index}>
                          <span className="ai-batch-row-index">{index + 1}</span>
                          <input
                            className="ai-batch-label"
                            value={row.label}
                            maxLength={16}
                            placeholder="名称"
                            disabled={batchRunning}
                            onChange={(event) =>
                              updateBatchRow(index, { label: event.target.value })
                            }
                          />
                          <input
                            className="ai-batch-prompt"
                            value={row.prompt}
                            maxLength={300}
                            placeholder={
                              batchMode === 'edit'
                                ? '这条的改图指令，例如：把表情改成：开心地笑，保持角色设计、姿势和画风不变'
                                : '这条的变化词，例如：开心地笑'
                            }
                            disabled={batchRunning}
                            onChange={(event) =>
                              updateBatchRow(index, { prompt: event.target.value })
                            }
                          />
                          <button
                            type="button"
                            className={`ai-batch-bookmark ${bookmarked ? 'active' : ''}`}
                            disabled={batchRunning || !trimmedPrompt}
                            title={
                              !trimmedPrompt
                                ? '先写指令内容再收藏'
                                : bookmarked
                                  ? `已在「我的指令」里${row.label.trim() ? `（${row.label.trim()}）` : ''}；改了名称 / 指令后再点可更新`
                                  : '收藏到「我的指令」，下次一键添加'
                            }
                            onClick={() => handleBookmarkRow(index)}
                          >
                            {bookmarked ? <BookmarkCheck size={13} /> : <BookmarkPlus size={13} />}
                          </button>
                          <button
                            type="button"
                            className="ai-batch-remove"
                            disabled={batchRunning}
                            title="删除这一条"
                            onClick={() => removeBatchRow(index)}
                          >
                            <X size={12} />
                          </button>
                        </div>
                        )
                      })}
                    </div>
                  )}
                  <button
                    className="filter-btn ai-batch-add"
                    type="button"
                    disabled={batchRunning || batchRows.length >= BATCH_MAX}
                    onClick={() =>
                      setBatchRows((previous) => [...previous, { label: '', prompt: '' }])
                    }
                  >
                    ＋ 添加一条自定义
                  </button>
                </section>

                <section className="settings-section">
                  <h5>批量选项</h5>
                  <div className="ai-options-row">
                    <label className="video-gif-check">
                      <input
                        type="checkbox"
                        checked={batchAutoSave}
                        disabled={batchRunning}
                        onChange={(event) => setBatchAutoSave(event.target.checked)}
                      />
                      完成后自动入库并新建合集
                    </label>
                    <label className="batch-field">
                      合集名称
                      <input
                        className="ai-tags-input"
                        value={batchCollectionName}
                        maxLength={24}
                        placeholder={batchAutoSave ? '留空自动起名 AI批量_MMDD_HHmm' : '自动入库时使用'}
                        disabled={batchRunning || !batchAutoSave}
                        onChange={(event) => setBatchCollectionName(event.target.value)}
                      />
                    </label>
                  </div>
                  <p className="ai-ref-hint">
                    后处理沿用「生成与后处理」里的 输出规格 / 画面比例 / 透明背景直出 / 自动去白底 / 描边；每一条等于一次单独调用（按张计费，改图慢时一张约 1–3 分钟，逐张串行），可随时取消，已完成的会保留并归档到「历史生成」。
                  </p>
                </section>

                <div className="ai-studio-actions">
                  {batchRunning && (
                    <button
                      className="filter-btn"
                      type="button"
                      title="取消后停止后续条目；已发出的当前请求可能仍会计费"
                      onClick={() => batchAbortRef.current?.abort()}
                    >
                      取消批量
                    </button>
                  )}
                  <button
                    className="primary"
                    type="button"
                    disabled={!canRunBatch}
                    onClick={() => void handleRunBatch()}
                  >
                    {batchRunning ? (
                      <>
                        <Loader2 size={14} className="ai-spin" />
                        生成中{' '}
                        {batchItems.filter(
                          (item) => item.status === 'done' || item.status === 'failed'
                        ).length}
                        /{batchItems.length} · 已用时 {batchElapsed} 秒
                      </>
                    ) : (
                      <>
                        <Wand2 size={14} />
                        开始批量生成
                        {validBatchRows.length > 0 ? `（${validBatchRows.length} 张）` : ''}
                      </>
                    )}
                  </button>
                </div>

                {batchError && <div className="ai-error">{batchError}</div>}

                {batchItems.length > 0 && (
                  <section className="settings-section">
                    <div className="ai-result-head">
                      <div className="ai-result-head-left">
                        <h5>批量结果</h5>
                        <span className="ai-meta">
                          完成{' '}
                          {batchItems.filter((item) => item.status === 'done').length} /{' '}
                          {batchItems.length}
                          {batchSaving ? ' · 入库中…' : ''}
                        </span>
                      </div>
                      {!batchRunning &&
                        batchItems.some((item) => item.status === 'done' && !item.savedId) && (
                          <button
                            className="filter-btn"
                            type="button"
                            disabled={batchSaving}
                            onClick={() => void handleSaveAllBatch()}
                          >
                            <Save size={13} />
                            {batchSaving ? '入库中…' : '全部入库'}
                          </button>
                        )}
                    </div>
                    <div className="ai-studio-grid">
                      {batchItems.map((item, index) => (
                        <div
                          className={`ai-studio-card ${item.savedId ? 'saved' : ''}`}
                          key={item.key}
                        >
                          {item.status === 'done' && item.previewUrl ? (
                            <>
                              <div className="ai-preview-wrap">
                                <button
                                  type="button"
                                  className="ai-studio-preview ai-preview-zoom"
                                  title="点击放大查看"
                                  onClick={() =>
                                    openZoom(item.previewUrl as string, item.label)
                                  }
                                >
                                  <img src={item.previewUrl} alt={item.label} />
                                </button>
                              </div>
                              {removeBackground && item.backgroundRemoved === false && (
                                <span className="ai-bg-warn">未识别到纯色背景，去底未生效</span>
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
                                    disabled={batchSaving || batchRunning}
                                    onClick={() => void handleSaveOneBatch(index)}
                                  >
                                    <Save size={13} />
                                    入库
                                  </button>
                                )}
                                <span className="ai-batch-item-label" title={item.label}>
                                  {item.label}
                                </span>
                              </div>
                            </>
                          ) : item.status === 'failed' ? (
                            <div className="ai-studio-card placeholder ai-batch-failed">
                              <strong>{item.label}</strong>
                              <span>失败：{item.error || '生成失败'}</span>
                            </div>
                          ) : item.status === 'cancelled' ? (
                            <div className="ai-studio-card placeholder">
                              <span>{item.label} · 已取消未生成</span>
                            </div>
                          ) : (
                            <div className="ai-studio-card placeholder">
                              <Loader2 size={18} className="ai-spin" />
                              <span>{item.label}</span>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </>
            )}

            {tab === 'generate' && (
              <>
            {mode === 'edit' && (
              <section className="settings-section">
                <div className="ai-result-head">
                  <h5>
                    参考图（最多 {maxRefImages} 张
                    {maxRefImages >= 2
                      ? `：图1 ${editPlay.refLabels[0] ?? '底图'}，图2 ${editPlay.refLabels[1] ?? '角色'}`
                      : ''}）
                  </h5>
                  <div className="ai-ref-actions">
                    <button
                      className="filter-btn"
                      type="button"
                      disabled={busy || refImages.length >= maxRefImages || assets.length === 0}
                      title={
                        assets.length === 0
                          ? '图库还没有图片'
                          : '从图库挑一张 / 多张作为参考图（可搜索、按标签筛选、多选）'
                      }
                      onClick={() => setPickerOpen(true)}
                    >
                      <ImageIcon size={13} />
                      从图库选
                    </button>
                    <button
                      className="filter-btn"
                      type="button"
                      disabled={busy || refImages.length >= maxRefImages}
                      onClick={() => refInputRef.current?.click()}
                    >
                      <Upload size={13} />
                      添加参考图
                    </button>
                  </div>
                </div>
                <input
                  ref={refInputRef}
                  className="ai-hidden-input"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/*"
                  multiple
                  hidden
                  style={{ display: 'none' }}
                  onChange={handleRefInput}
                />
                <input
                  ref={replaceInputRef}
                  className="ai-hidden-input"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/*"
                  hidden
                  style={{ display: 'none' }}
                  onChange={handleReplaceInput}
                />
                {refImages.length > 0 ? (
                  <div className="ai-ref-row">
                    {refImages.map((item, index) => (
                      <div
                        className={`ai-ref-item ${dragIndex === index ? 'dragging' : ''} ${
                          overIndex === index && dragIndex !== null && dragIndex !== index
                            ? 'drag-over'
                            : ''
                        }`}
                        key={item.id}
                        draggable={!busy}
                        onDragStart={(event) => {
                          setDragIndex(index)
                          event.dataTransfer.effectAllowed = 'move'
                          event.dataTransfer.setData('text/plain', String(index))
                        }}
                        onDragEnd={() => {
                          setDragIndex(null)
                          setOverIndex(null)
                        }}
                        onDragOver={(event) => {
                          if (dragIndex === null) return
                          event.preventDefault()
                          event.stopPropagation()
                          setOverIndex(index)
                        }}
                        onDrop={(event) => {
                          if (dragIndex === null) return
                          event.preventDefault()
                          event.stopPropagation()
                          if (dragIndex !== index) moveRef(dragIndex, index)
                          setDragIndex(null)
                          setOverIndex(null)
                        }}
                      >
                        <div className="ai-ref-thumb-wrap">
                          <button
                            type="button"
                            className="ai-ref-thumb ai-ref-thumb-btn"
                            disabled={busy}
                            title="点击替换这张参考图"
                            onClick={() => openReplace(index)}
                          >
                            <img src={item.url} alt={item.name} draggable={false} />
                          </button>
                          <span className="ai-ref-order" title={`参考图顺序：图${index + 1}`}>
                            {index + 1}
                          </span>
                          <button
                            type="button"
                            className="ai-ref-zoom"
                            disabled={busy}
                            title="放大查看这张参考图"
                            onClick={() =>
                              openZoom(item.url, `参考图 ${index + 1} · ${item.name}`)
                            }
                          >
                            <ZoomIn size={11} />
                          </button>
                        </div>
                        <div className="ai-ref-body">
                          <span className="ai-ref-label" title={`${item.name}（拖动卡片可调整顺序）`}>
                            <strong>图{index + 1}</strong> · {editPlay.refLabels[index] ?? '参考'}
                          </span>
                          <span className="ai-ref-name" title={item.name}>
                            {item.name}
                          </span>
                          <span className="ai-ref-move">
                            <button
                              type="button"
                              disabled={busy || index === 0}
                              title="往前移"
                              onClick={() => moveRef(index, index - 1)}
                            >
                              <ArrowLeft size={11} />
                            </button>
                            <button
                              type="button"
                              disabled={busy || index === refImages.length - 1}
                              title="往后移"
                              onClick={() => moveRef(index, index + 1)}
                            >
                              <ArrowRight size={11} />
                            </button>
                          </span>
                        </div>
                        <button
                          className="ai-ref-remove"
                          type="button"
                          disabled={busy}
                          title="移除参考图"
                          onClick={() => removeRef(item.id)}
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div
                    className="ai-ref-empty"
                    role="button"
                    tabIndex={0}
                    onClick={() => refInputRef.current?.click()}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        refInputRef.current?.click()
                      }
                    }}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={handleRefDrop}
                  >
                    <Upload size={20} />
                    <span>点这里选参考图，或把图片拖进来，也可以直接 Ctrl+V 粘贴（PNG / JPG / WebP，一次可加多张）</span>
                  </div>
                )}
                <p className="ai-ref-hint">
                  支持连续拖入、Ctrl+V 粘贴、从图库选（动图取首帧）；缩略图角上的放大镜可放大看、点图替换；拖动卡片或按 ← → 调整图1/图2 顺序，右上角 ✕ 移除。
                </p>
                {cards.length > 0 && (
                  <div className="ai-cards">
                    <span>角色卡：</span>
                    {cards.map((card) => (
                      <span className="ai-card-chip" key={card.id}>
                        <button
                          type="button"
                          className="ai-card-load"
                          disabled={busy}
                          title={`${card.name}${card.prompt ? ` · ${card.prompt}` : ''}（点开选择怎么用）`}
                          onClick={() =>
                            setCardMenuId((previous) => (previous === card.id ? null : card.id))
                          }
                        >
                          <img src={card.image} alt={card.name} />
                          <span>{card.name}</span>
                        </button>
                        <button
                          type="button"
                          className="ai-card-del"
                          disabled={busy}
                          title="删除角色卡"
                          onClick={() => {
                            if (window.confirm(`删除角色卡「${card.name}」？`)) {
                              setCards(removeAiCard(card.id))
                              if (cardMenuId === card.id) setCardMenuId(null)
                            }
                          }}
                        >
                          <X size={10} />
                        </button>
                        {cardMenuId === card.id && (
                          <div className="ai-card-menu" role="menu">
                            <button type="button" onClick={() => applyCard(card, 'image')}>
                              只用参考图
                            </button>
                            <button type="button" onClick={() => applyCard(card, 'prompt')}>
                              参考图 + 指令
                            </button>
                            <button type="button" onClick={() => applyCard(card, 'all')}>
                              参考图 + 指令 + 种子
                            </button>
                            {refImages.length >= 1 && maxRefImages >= 2 && (
                              <button type="button" onClick={() => applyCardAsSecond(card)}>
                                作为图2（{editPlay.refLabels[1] ?? '角色'}）
                              </button>
                            )}
                          </div>
                        )}
                      </span>
                    ))}
                  </div>
                )}
                {refImages.length > 0 &&
                  (cardNameDraft === null ? (
                    <button
                      className="filter-btn ai-save-card"
                      type="button"
                      disabled={busy}
                      onClick={() => setCardNameDraft((prompt.trim() || '角色卡').slice(0, 12))}
                    >
                      <Save size={13} />
                      把图1存为角色卡
                    </button>
                  ) : (
                    <div className="ai-card-save-row">
                      <input
                        className="ai-card-name-input"
                        value={cardNameDraft}
                        maxLength={24}
                        placeholder="角色卡名称（最多 24 字）"
                        autoFocus
                        disabled={busy}
                        onChange={(event) => setCardNameDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') void handleSaveCard()
                          if (event.key === 'Escape') {
                            event.stopPropagation()
                            setCardNameDraft(null)
                          }
                        }}
                      />
                      <button
                        className="filter-btn"
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSaveCard()}
                      >
                        保存
                      </button>
                      <button
                        className="filter-btn"
                        type="button"
                        disabled={busy}
                        onClick={() => setCardNameDraft(null)}
                      >
                        取消
                      </button>
                    </div>
                  ))}
              </section>
            )}

            <section className="settings-section">
              <h5>{mode === 'edit' ? '修改指令' : '描述'}</h5>
              <textarea
                className="ai-prompt"
                rows={3}
                maxLength={maxPrompt}
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder={
                  mode === 'edit'
                    ? editPlay.placeholder
                    : '例如：一只无语的猫猫，翻白眼；中文描述直接写，也可以点下面的情绪快捷词'
                }
                disabled={busy}
              />
              {mode === 't2i' && !prompt.trim() && (
                <div className="ai-moods ai-examples">
                  <span>试试：</span>
                  {AI_EXAMPLES.map((example) => (
                    <button
                      key={example.label}
                      className="new-canvas-chip"
                      type="button"
                      disabled={busy}
                      title={`填入：${example.text}`}
                      onClick={() => {
                        setPrompt(example.text)
                        setStyleId(example.styleId)
                      }}
                    >
                      {example.label}
                    </button>
                  ))}
                </div>
              )}
              <div className="ai-moods">
                <span>{mode === 'edit' ? '情绪改图：' : '情绪快捷：'}</span>
                {AI_MOODS.map((mood) => (
                  <button
                    key={mood.label}
                    className="new-canvas-chip"
                    type="button"
                    disabled={busy}
                    title={mood.prompt}
                    onClick={() => applyMood(mood.prompt)}
                  >
                    {mood.label}
                  </button>
                ))}
              </div>
              {mode === 'edit' && (
                <>
                  <div className="ai-moods ai-plays">
                    <span>改图玩法：</span>
                    {AI_EDIT_PLAYS.map((play) => (
                      <button
                        key={play.id}
                        className={`new-canvas-chip ${editPlayId === play.id ? 'active' : ''}`}
                        type="button"
                        disabled={busy}
                        title={`${play.label}${play.minRefs > 1 ? `（需要 ${play.minRefs} 张参考图）` : ''}：${play.placeholder}`}
                        onClick={() => selectEditPlay(play)}
                      >
                        {play.label}
                      </button>
                    ))}
                  </div>
                  {editPlay.minRefs > refImages.length && (
                    <div className="ai-play-hint">
                      <span>
                        「{editPlay.label.replace(' · 2图', '')}」需要至少 {editPlay.minRefs} 张参考图（
                        {editPlay.refLabels
                          .slice(0, editPlay.minRefs)
                          .map((label, i) => `图${i + 1} ${label}`)
                          .join('、')}
                        ），现在有 {refImages.length} 张，再拖入 / 从图库选
                        {cards.length > 0 && editPlay.minRefs > 1
                          ? '；也可点角色卡 →「作为图2」'
                          : ''}
                        。
                      </span>
                      {refImages.length < maxRefImages && (
                        <button
                          className="filter-btn"
                          type="button"
                          disabled={busy}
                          onClick={() => setPickerOpen(true)}
                        >
                          <ImageIcon size={12} />
                          从图库选
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
              {mode === 't2i' && (
                <div className="ai-style-row">
                  <span>风格：</span>
                  <div className="new-canvas-chips">
                    {AI_STYLES.map((style) => (
                      <button
                        key={style.id}
                        className={`new-canvas-chip ${styleId === style.id ? 'active' : ''}`}
                        type="button"
                        disabled={busy}
                        title={style.prompt || '不追加风格词'}
                        onClick={() => setStyleId(style.id)}
                      >
                        {style.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>

            <section className="settings-section">
              <h5>生成与后处理</h5>
              <div className="ai-options-row">
                <label className="batch-field">
                  张数
                  <select
                    value={currentCount}
                    onChange={(event) => {
                      const value = Number(event.target.value)
                      if (mode === 'edit') setEditCount(value)
                      else setCount(value)
                    }}
                    disabled={busy}
                  >
                    <option value={1}>1 张</option>
                    <option value={2}>2 张</option>
                    <option value={4} disabled={mode === 'edit' && editSlow}>
                      4 张{mode === 'edit' && editSlow ? '（改图较慢）' : ''}
                    </option>
                  </select>
                </label>
                <label
                  className="batch-field"
                  title="输出规格：去底 / 描边后最终导出的图片尺寸。模型生成的图可能是任意比例，这里决定保存 / 入库的成品规格"
                >
                  输出规格
                  <select
                    value={outputSpec}
                    onChange={(event) => setOutputSpec(event.target.value as AiOutputSpec)}
                    disabled={busy}
                  >
                    <option value="original">原始比例 · 长边 512</option>
                    <option value="square512">正方形 512×512</option>
                    <option value="square240">正方形 240 微信</option>
                    <option value="custom">自定义尺寸…</option>
                  </select>
                </label>
                {outputSpec === 'custom' && (
                  <span
                    className="ai-custom-size"
                    title="自定义输出宽高（16–2048），主体按比例居中，不会拉伸"
                  >
                    宽
                    <input
                      type="number"
                      min={16}
                      max={2048}
                      step={1}
                      value={customWidthInput}
                      disabled={busy}
                      aria-label="输出宽度"
                      onChange={(event) => setCustomWidthInput(event.target.value)}
                    />
                    × 高
                    <input
                      type="number"
                      min={16}
                      max={2048}
                      step={1}
                      value={customHeightInput}
                      disabled={busy}
                      aria-label="输出高度"
                      onChange={(event) => setCustomHeightInput(event.target.value)}
                    />
                  </span>
                )}
                {supportsAspect && (
                  <label
                    className="batch-field"
                    title="让模型按这个画面比例生成（3:4 竖版、16:9 横版等），配合输出规格「原始比例」就能保留形状；只有部分云端模型支持"
                  >
                    画面比例
                    <select
                      value={aspectChoice}
                      onChange={(event) => setAspectChoice(event.target.value)}
                      disabled={busy}
                    >
                      <option value="auto">自动</option>
                      <option value="1:1">1:1 方</option>
                      <option value="3:4">3:4 竖</option>
                      <option value="4:3">4:3 横</option>
                      <option value="2:3">2:3 竖</option>
                      <option value="3:2">3:2 横</option>
                      <option value="9:16">9:16 竖</option>
                      <option value="16:9">16:9 横</option>
                    </select>
                  </label>
                )}
                {supportsTransparent && (
                  <label
                    className="video-gif-check"
                    title="让模型直接生成透明底 PNG（Seedream 5.5 的原生 RGBA 输出）；开启后「自动去白底」变成对透明底做裁边 / 描边，不再依赖洪泛抠图"
                  >
                    <input
                      type="checkbox"
                      checked={transparentBackground}
                      onChange={(event) => setTransparentBackground(event.target.checked)}
                      disabled={busy}
                    />
                    透明背景直出
                  </label>
                )}
                <label
                  className="video-gif-check"
                  title={
                    transparentBackground && supportsTransparent
                      ? '对透明底做裁边、居中排版与描边（关掉则把透明图按输出规格原样缩放）'
                      : '自动去掉四边纯色背景（四边洪泛），方便做贴纸'
                  }
                >
                  <input
                    type="checkbox"
                    checked={removeBackground}
                    onChange={(event) => setRemoveBackground(event.target.checked)}
                    disabled={busy}
                  />
                  {transparentBackground && supportsTransparent ? '透明底裁边 / 描边' : '自动去白底'}
                </label>
                {removeBackground && (
                  <label className="batch-field">
                    描边
                    <select
                      value={outline}
                      onChange={(event) => setOutline(event.target.value as AiOutline)}
                      disabled={busy}
                    >
                      <option value="white">白边</option>
                      <option value="black">黑边</option>
                      <option value="none">无</option>
                    </select>
                  </label>
                )}
                <button
                  className="ai-advanced-toggle"
                  type="button"
                  aria-expanded={advancedOpen}
                  onClick={() => setAdvancedOpen((value) => !value)}
                >
                  {advancedOpen ? '收起高级' : '高级选项'}
                  {!advancedOpen && (seedInput.trim() || negative.trim()) ? ' · 已填' : ''}
                </button>
              </div>
              {advancedOpen && (
                <>
                  <div className="ai-options-row ai-advanced-row">
                    {supportsSize ? (
                      <label className="batch-field">
                        生成尺寸
                        <select
                          value={sizeChoice}
                          onChange={(event) => setSizeChoice(event.target.value as SizeChoice)}
                          disabled={busy}
                        >
                          <option value="auto">自动</option>
                          <option value="512">512</option>
                          <option value="768">768</option>
                          <option value="1024">1024</option>
                        </select>
                      </label>
                    ) : (
                      <span
                        className="ai-fixed-note"
                        title="当前模型使用自己的推荐尺寸（编辑模型输出尺寸跟随参考图），尺寸选项不生效"
                      >
                        生成尺寸：由模型决定
                      </span>
                    )}
                    <label className="batch-field">
                      种子
                      <input
                        type="number"
                        min={0}
                        step={1}
                        className="ai-seed-input"
                        placeholder="随机"
                        value={seedInput}
                        onChange={(event) => setSeedInput(event.target.value)}
                        disabled={busy}
                        title="固定种子后同样指令更容易得到一致的角色；留空随机"
                      />
                    </label>
                  </div>
                  {mode === 't2i' && supportsNegative && (
                    <input
                      className="ai-negative"
                      value={negative}
                      onChange={(event) => setNegative(event.target.value)}
                      maxLength={500}
                      placeholder={`负面词（可选，留空用默认：${AI_DEFAULT_NEGATIVE.slice(0, 36)}…）`}
                      disabled={busy}
                    />
                  )}
                </>
              )}
            </section>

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
                  </>
                ) : (
                  <>
                    <Wand2 size={14} />
                    {mode === 'edit'
                      ? rawBlobs.length > 0
                        ? '再改一组'
                        : '开始改图'
                      : rawBlobs.length > 0
                        ? '再生成一组'
                        : '生成表情'}
                  </>
                )}
              </button>
            </div>

            {error && <div className="ai-error">{error}</div>}

            {(busy || previews.length > 0 || processing) && (
              <section className="settings-section ai-result-section">
                <div className="ai-result-head">
                  <div className="ai-result-head-left">
                    <h5>{mode === 'edit' ? '改图候选' : '候选'}</h5>
                    {previews.length > 0 && rawUrls.length > 0 && !busy && (
                      <div className="ai-view-toggle" role="group" aria-label="切换查看原图或成品">
                        <button
                          type="button"
                          className={showRaw ? '' : 'active'}
                          onClick={() => setShowRaw(false)}
                        >
                          成品
                        </button>
                        <button
                          type="button"
                          className={showRaw ? 'active' : ''}
                          onClick={() => setShowRaw(true)}
                        >
                          原图
                        </button>
                      </div>
                    )}
                  </div>
                  {previews.length > 0 && !busy && (
                    <button
                      className="filter-btn"
                      type="button"
                      disabled={savingIndex !== null || processing || regenIndex !== null}
                      onClick={() => void handleSaveAll()}
                    >
                      <Save size={13} />
                      {savingIndex === -1 ? '入库中…' : '全部入库'}
                    </button>
                  )}
                </div>

                {previews.length > 0 && !busy && (
                  <div className="ai-save-options">
                    <label className="batch-field">
                      入库合集
                      <select
                        value={saveCollectionId}
                        onChange={(event) => setSaveCollectionId(event.target.value)}
                        disabled={busy}
                      >
                        <option value="">不加入合集</option>
                        {collections.map((collection) => (
                          <option key={collection.id} value={collection.id}>
                            {collection.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="batch-field">
                      名称前缀
                      <input
                        className="ai-prefix-input"
                        value={namePrefix}
                        maxLength={10}
                        placeholder="AI"
                        disabled={busy}
                        title="入库文件名：前缀_描述前12字_序号.png（统一打「AI」标签）"
                        onChange={(event) => setNamePrefix(event.target.value)}
                      />
                    </label>
                    <label className="batch-field">
                      附加标签
                      <input
                        className="ai-tags-input"
                        value={extraTags}
                        maxLength={100}
                        placeholder="空格或逗号分隔，如 猫猫 摸鱼"
                        disabled={busy}
                        title="保存时除「AI」外再追加的标签；改完可点右侧按钮批量应用到已入库的图"
                        onChange={(event) => setExtraTags(event.target.value)}
                      />
                    </label>
                    {savedCount > 0 && (
                      <button
                        className="filter-btn"
                        type="button"
                        disabled={busy || savingIndex !== null || processing || regenIndex !== null}
                        title="把上面的入库合集与附加标签应用到已入库的这几张图（批量改合集 / 追加标签）"
                        onClick={() => void handleApplySaveOptions()}
                      >
                        应用到已入库（{savedCount}）
                      </button>
                    )}
                  </div>
                )}

                {busy ? (
                  <>
                    <div className="ai-studio-grid">
                      {Array.from({ length: currentCount }, (_, index) => (
                        <div className="ai-studio-card placeholder" key={`loading-${index}`}>
                          <Loader2 size={20} className="ai-spin" />
                          <span>已用时 {elapsedSec} 秒</span>
                        </div>
                      ))}
                    </div>
                    {editSlow && mode === 'edit' && (
                      <p className="ai-processing">
                        云端改图较慢（单张可能 1–3 分钟）。可随时点「取消生成」，但注意已发出的请求可能仍会完成并计费。
                      </p>
                    )}
                  </>
                ) : previews.length > 0 && showRaw ? (
                  <div className="ai-studio-grid">
                    {rawUrls.map((url, index) => (
                      <div className="ai-studio-card" key={url}>
                        <button
                          type="button"
                          className="ai-studio-preview ai-preview-zoom"
                          title="点击放大查看"
                          onClick={() => openZoom(url, `原图 ${index + 1}`)}
                        >
                          <img src={url} alt={`原图 ${index + 1}`} />
                        </button>
                        <span className="ai-meta ai-raw-note">生成原图（未去底 / 未描边 / 未缩放）</span>
                      </div>
                    ))}
                  </div>
                ) : previews.length > 0 ? (
                  <div className="ai-studio-grid">
                    {previews.map((preview, index) => (
                      <div
                        className={`ai-studio-card ${savedIds[index] ? 'saved' : ''}`}
                        key={preview.url}
                      >
                        <div className="ai-preview-wrap">
                          <button
                            type="button"
                            className="ai-studio-preview ai-preview-zoom"
                            title="点击放大查看"
                            onClick={() => openZoom(preview.url, `候选 ${index + 1}`)}
                          >
                            <img src={preview.url} alt={`候选 ${index + 1}`} />
                          </button>
                          {regenIndex === index && (
                            <span className="ai-regen-mask" aria-hidden="true">
                              <Loader2 size={20} className="ai-spin" />
                            </span>
                          )}
                          <div className="ai-candidate-tools">
                            <button
                              type="button"
                              className={`ai-candidate-tool ${
                                compareItems.some((entry) => entry.id === `cur:${index}`)
                                  ? 'active'
                                  : ''
                              }`}
                              disabled={regenIndex !== null || savingIndex !== null || processing}
                              title="加入 / 移出对比托盘（可和历史生成里的图并排对比）"
                              onClick={() => toggleCompareCurrent(index)}
                            >
                              <Columns2 size={12} />
                            </button>
                            <button
                              type="button"
                              className="ai-candidate-tool"
                              disabled={regenIndex !== null || savingIndex !== null || processing}
                              title="用当前描述和选项重新生成这一张"
                              onClick={() => void handleRegen(index)}
                            >
                              <RefreshCw size={12} />
                            </button>
                            <button
                              type="button"
                              className="ai-candidate-tool"
                              disabled={regenIndex !== null || savingIndex !== null}
                              title="丢弃这一张（已入库的图不受影响）"
                              onClick={() => handleDiscard(index)}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                        {removeBackground && !preview.backgroundRemoved && (
                          <span
                            className="ai-bg-warn"
                            title="四边主色洪泛没有识别到纯色背景，已保留原图（描边也未生效）。可关掉「自动去白底」改到编辑器手工处理"
                          >
                            未识别到纯色背景，去底未生效
                          </span>
                        )}
                        <div className="ai-studio-card-actions">
                          {savedIds[index] ? (
                            <span className="ai-saved">
                              <Check size={13} />
                              已入库
                            </span>
                          ) : (
                            <button
                              className="filter-btn"
                              type="button"
                              disabled={savingIndex !== null || processing || regenIndex !== null}
                              onClick={() => void handleSaveOne(index)}
                            >
                              <Save size={13} />
                              {savingIndex === index ? '保存中…' : '入库'}
                            </button>
                          )}
                          <button
                            className="filter-btn"
                            type="button"
                            disabled={savingIndex !== null || processing || regenIndex !== null}
                            title="入库并打开编辑器加文字 / 贴纸"
                            onClick={() => void handleEdit(index)}
                          >
                            <Pencil size={13} />
                            进编辑器
                          </button>
                          {status?.capabilities.edit !== false && (
                            <button
                              className="filter-btn"
                              type="button"
                              disabled={
                                savingIndex !== null || processing || busy || regenIndex !== null
                              }
                              title="把这张设为参考图 1，继续下一轮修改"
                              onClick={() => handleContinueEdit(index)}
                            >
                              <Wand2 size={13} />
                              继续改
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="ai-processing">正在后处理（去白底 / 描边）…</p>
                )}

                {processing && !busy && previews.length > 0 && (
                  <p className="ai-processing">正在重新处理后处理选项…</p>
                )}
                {progress && !busy && (
                  <p className="ai-meta">
                    {progress}
                    {meta
                      ? ` · ${(meta.durationMs / 1000).toFixed(1)} 秒 · ${meta.model} · seed ${meta.seed}`
                      : ''}
                  </p>
                )}
              </section>
            )}

              </>
            )}

            {compareItems.length > 0 && (
              <div className="ai-compare-bar">
                <span className="ai-compare-count">
                  对比（{compareItems.length}/{MAX_COMPARE}）
                </span>
                <div className="ai-compare-thumbs">
                  {compareItems.map((item) => (
                    <span className="ai-compare-chip" key={item.id} title={item.label}>
                      <img src={item.url} alt={item.label} />
                      <button
                        type="button"
                        title={`移除 ${item.label}`}
                        onClick={() => removeCompare(item.id)}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <button
                  className="primary ai-compare-open"
                  type="button"
                  disabled={compareItems.length < 2}
                  title={
                    compareItems.length < 2
                      ? '至少加入 2 张才能并排对比（候选卡右上角 / 历史缩略图上的「对比」）'
                      : '并排对比选中的图片'
                  }
                  onClick={() => setCompareOpen(true)}
                >
                  并排对比
                </button>
                <button className="filter-btn" type="button" onClick={resetCompare}>
                  清空
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {zoom && (
        <div
          className="ai-zoom-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={zoom.label}
          onClick={() => setZoom(null)}
        >
          <img src={zoom.url} alt={zoom.label} />
          <span className="ai-zoom-hint">{zoom.label} · 点击任意处或按 Esc 关闭</span>
        </div>
      )}

      {compareOpen && compareItems.length > 1 && (
        <div
          className="ai-compare-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="并排对比"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setCompareOpen(false)
          }}
        >
          <div className="ai-compare-panel">
            <div className="ai-compare-head">
              <h4>并排对比（{compareItems.length} 张）</h4>
              <button
                className="icon-button"
                type="button"
                title="关闭对比"
                onClick={() => setCompareOpen(false)}
              >
                <X size={16} />
              </button>
            </div>
            <div className="ai-compare-grid">
              {compareItems.map((item) => (
                <figure className="ai-compare-cell" key={item.id}>
                  <img src={item.url} alt={item.label} />
                  <figcaption>
                    <span title={item.label}>{item.label}</span>
                    <button
                      type="button"
                      className="filter-btn"
                      onClick={() => removeCompare(item.id)}
                    >
                      移除
                    </button>
                  </figcaption>
                </figure>
              ))}
            </div>
            <p className="ai-compare-hint">
              候选卡右上角或历史缩略图上的「对比」都能继续加图（最多 {MAX_COMPARE} 张）；点空白或按 Esc 关闭。
            </p>
          </div>
        </div>
      )}

      {pickerOpen && (
        <AiGalleryPicker
          assets={assets}
          maxSelect={Math.max(1, maxRefImages - refImages.length)}
          onPick={handlePickGallery}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </div>
  )
}
