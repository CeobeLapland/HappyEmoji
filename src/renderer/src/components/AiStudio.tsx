import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import {
  ArrowLeft,
  ArrowRight,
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
  AI_EDIT_PRESETS,
  AI_EXAMPLES,
  AI_MOODS,
  AI_STYLES,
  aiStyleLabel,
  composeAiPrompt
} from '../lib/aiPresets'
import {
  addAiCard,
  readAiCards,
  removeAiCard,
  renameAiCard,
  type AiCharacterCard
} from '../lib/aiCards'
import { readAiLimits, type AiLimits } from '../lib/aiSettings'
import { makeThumbDataUrl, processAiImage, type AiOutline } from '../lib/aiPost'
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
  type AiDraftBlobs,
  type AiDraftMeta,
  type AiHistoryMeta
} from '../lib/aiDraft'
import AiGalleryPicker from './AiGalleryPicker'
import AiCardsPanel from './AiCardsPanel'
import AiHistoryPanel from './AiHistoryPanel'
import type { Asset } from '../lib/types'

type Props = {
  onClose: () => void
  onOpenProfile: () => void
  onOpenEditor: (id: string) => void
  embedded?: boolean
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

function refRoleLabel(index: number): string {
  if (index === 0) return '底图 / 模板'
  if (index === 1) return '角色'
  return '参考'
}

function aiFileName(prefix: string, text: string, label: string, index: number): string {
  const head = prefix.replace(/[\\/:*?"<>|\s]+/g, '').slice(0, 10) || 'AI'
  const clean = text.replace(/[\\/:*?"<>|\s]+/g, '').slice(0, 12)
  return `${head}_${clean || label}_${index + 1}.png`
}

export default function AiStudio({ onClose, onOpenProfile, onOpenEditor, embedded = false }: Props) {
  const saveExport = useLibrary((state) => state.saveExport)
  const addTag = useLibrary((state) => state.addTag)
  const notify = useLibrary((state) => state.notify)
  const assets = useLibrary((state) => state.assets)
  const collections = useLibrary((state) => state.collections)
  const addAssetsToCollection = useLibrary((state) => state.addAssetsToCollection)
  const batchAddTag = useLibrary((state) => state.batchAddTag)
  const session = useMemo(() => readCloudSession(), [])

  const [status, setStatus] = useState<AiStatus | null>(null)
  const [statusLoading, setStatusLoading] = useState(false)
  const [statusError, setStatusError] = useState('')

  // 按 provider 能力显隐参数（旧版服务端没有 features 时用默认值）
  const maxRefImages = status?.features?.maxRefImages ?? MAX_REF_IMAGES
  const supportsSize = status?.features?.supportsSize ?? true
  const supportsNegative = status?.features?.supportsNegative ?? true
  const editSlow = status?.features?.editSlow ?? false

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
  const [outputSize, setOutputSize] = useState<240 | 512>(512)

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
  const [compareItems, setCompareItems] = useState<CompareItem[]>([])
  const [compareOpen, setCompareOpen] = useState(false)
  const [tab, setTab] = useState<'generate' | 'cards' | 'history'>('generate')
  const [history, setHistory] = useState<AiHistoryMeta[]>([])
  const [regenIndex, setRegenIndex] = useState<number | null>(null)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [cardMenuId, setCardMenuId] = useState<string | null>(null)
  const [cardNameDraft, setCardNameDraft] = useState<string | null>(null)
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [overIndex, setOverIndex] = useState<number | null>(null)
  const [saveCollectionId, setSaveCollectionId] = useState('')
  const [namePrefix, setNamePrefix] = useState('AI')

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

  async function loadStatus(silent = false): Promise<void> {
    if (!session) return
    if (!silent) {
      setStatusLoading(true)
      setStatusError('')
    }
    try {
      setStatus(await fetchAiStatus(session))
    } catch (loadError) {
      if (!silent) {
        setStatusError(loadError instanceof Error ? loadError.message : '读取 AI 服务状态失败')
      }
    } finally {
      if (!silent) setStatusLoading(false)
    }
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
        if (saved.tab === 'cards' || saved.tab === 'history') setTab(saved.tab)
        setPrompt(typeof saved.prompt === 'string' ? saved.prompt : '')
        setStyleId(typeof saved.styleId === 'string' && saved.styleId ? saved.styleId : 'auto')
        setCount([1, 2, 4].includes(saved.count) ? saved.count : 4)
        setEditCount([1, 2, 4].includes(saved.editCount) ? saved.editCount : 1)
        setSizeChoice(saved.sizeChoice ?? 'auto')
        setSeedInput(typeof saved.seedInput === 'string' ? saved.seedInput : '')
        setNegative(typeof saved.negative === 'string' ? saved.negative : '')
        setRemoveBackground(saved.removeBackground !== false)
        setOutline(saved.outline === 'none' || saved.outline === 'black' ? saved.outline : 'white')
        setOutputSize(saved.outputSize === 240 ? 240 : 512)
        setSaveCollectionId(typeof saved.saveCollectionId === 'string' ? saved.saveCollectionId : '')
        setNamePrefix(
          typeof saved.namePrefix === 'string' && saved.namePrefix ? saved.namePrefix : 'AI'
        )
        setExtraTags(typeof saved.extraTags === 'string' ? saved.extraTags : '')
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
      outputSize,
      resultMeta: meta,
      savedIds,
      hasResult: rawBlobs.length > 0,
      saveCollectionId,
      namePrefix: namePrefix.trim() || 'AI',
      extraTags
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
    outputSize,
    meta,
    savedIds,
    rawBlobs.length,
    saveCollectionId,
    namePrefix,
    extraTags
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
      if (busy) return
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
      if (mode !== 'edit') {
        setMode('edit')
        clearResults()
      }
      setTab('generate')
      addRefFiles(files)
    }
    window.addEventListener('paste', handlePaste)
    return () => window.removeEventListener('paste', handlePaste)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, mode, refImages, maxRefImages, status])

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
    refImagesRef.current = refImages
  }, [refImages])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      for (const item of refImagesRef.current) URL.revokeObjectURL(item.url)
      for (const url of rawUrlsRef.current) URL.revokeObjectURL(url)
      for (const item of compareRef.current) {
        if (item.revoke) URL.revokeObjectURL(item.url)
      }
    }
  }, [])

  useEffect(() => {
    compareRef.current = compareItems
  }, [compareItems])

  // 原始图或后处理选项变化时重新生成预览（去白底 / 描边 / 输出尺寸）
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
          const processed = await processAiImage(blob, { removeBackground, outline, outputSize })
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
  }, [rawBlobs, removeBackground, outline, outputSize])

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

  function applyEditPreset(presetPrompt: string): void {
    setPrompt((previous) => {
      const next = previous.trim() ? `${previous.trim()}；${presetPrompt}` : presetPrompt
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
    if (busy) return
    const files = all.filter((file) => file.type.startsWith('image/'))
    if (files.length === 0) {
      setError('只支持拖入图片文件（PNG / JPG / WebP）')
      return
    }
    if (status?.capabilities.edit === false) {
      setError('当前 AI 服务不支持参考图编辑，无法添加参考图')
      return
    }
    if (mode !== 'edit') {
      setMode('edit')
      clearResults()
    }
    setTab('generate')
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
    setOutputSize(512)
    setSaveCollectionId('')
    setNamePrefix('AI')
    setExtraTags('')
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
    if (!session || busy) return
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
                seed: seedValue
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
  async function archiveBatch(blobs: Blob[], resultMeta: BatchMeta, text: string): Promise<void> {
    try {
      const thumbs = await Promise.all(blobs.map((blob) => makeThumbDataUrl(blob, 160)))
      const item: AiHistoryMeta = {
        id: crypto.randomUUID(),
        createdAt: Date.now(),
        mode,
        prompt: text,
        styleId,
        negative,
        meta: resultMeta,
        count: blobs.length,
        thumbs
      }
      setHistory(await addAiHistory(item, blobs))
    } catch {
      // 历史归档失败不影响当前结果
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
    setSavedIds({})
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
    setHistory(
      await updateAiHistory(item.id, { count: nextBlobs.length, thumbs: nextThumbs }, nextBlobs)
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
              images: await Promise.all(refImages.map((item) => blobToReferenceDataUrl(item.blob)))
            })
          : await generateAiImages(session, {
              prompt: composeAiPrompt(text, styleId),
              negative: negative.trim() || AI_DEFAULT_NEGATIVE,
              count: 1,
              size: sizeChoice === 'auto' ? undefined : Number(sizeChoice)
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
      regenIndex === null &&
      status.online !== false &&
      (mode === 't2i' || refImages.length > 0)
  )
  const currentCount = mode === 'edit' ? editCount : count
  const maxPrompt = status?.limits.maxPrompt ?? 1000
  const hasDraftContent = Boolean(
    prompt.trim() || negative.trim() || seedInput.trim() || refImages.length > 0 || rawBlobs.length > 0
  )
  const savedCount = Object.keys(savedIds).length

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
                  <span className={`ai-badge ${status.provider === 'mock' ? 'mock' : ''}`}>
                    {status.label}
                  </span>
                  <span className="ai-model">{status.model}</span>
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
                disabled={busy}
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
                disabled={busy || status?.capabilities.edit === false}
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
                className={tab === 'cards' ? 'active' : ''}
                type="button"
                disabled={busy}
                title="管理角色卡：改名、删除、一键带进参考图改图"
                onClick={() => setTab('cards')}
              >
                角色卡{cards.length > 0 ? `（${cards.length}）` : ''}
              </button>
              <button
                className={tab === 'history' ? 'active' : ''}
                type="button"
                disabled={busy}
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
                onClear={() => void handleClearHistory()}
                onZoom={openZoom}
              />
            )}

            {tab === 'generate' && (
              <>
            {mode === 'edit' && (
              <section className="settings-section">
                <div className="ai-result-head">
                  <h5>
                    参考图（最多 {maxRefImages} 张
                    {maxRefImages >= 2 ? '：图1 底图/模板，图2 角色' : ''}）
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
                            <strong>图{index + 1}</strong> · {refRoleLabel(index)}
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
                    ? '例如：把表情改成震惊，保持角色和画风不变；或「把图1的角色换成图2的角色，保留构图」'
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
                <div className="ai-moods">
                  <span>常用指令：</span>
                  {AI_EDIT_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      className="new-canvas-chip"
                      type="button"
                      disabled={busy}
                      title={preset.prompt}
                      onClick={() => applyEditPreset(preset.prompt)}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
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
                <label className="batch-field">
                  输出
                  <select
                    value={outputSize}
                    onChange={(event) => setOutputSize(Number(event.target.value) as 240 | 512)}
                    disabled={busy}
                  >
                    <option value={512}>512×512</option>
                    <option value={240}>240 微信</option>
                  </select>
                </label>
                <label className="video-gif-check">
                  <input
                    type="checkbox"
                    checked={removeBackground}
                    onChange={(event) => setRemoveBackground(event.target.checked)}
                    disabled={busy}
                  />
                  自动去白底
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
