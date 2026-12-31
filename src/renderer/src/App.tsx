import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type MouseEvent,
  type PointerEvent
} from 'react'
import { CircleUserRound, CircleHelp, CircleDashed, ClipboardPaste, ChevronLeft, ChevronRight, Columns3, Compass, Copy, Eye, FilePlus2, Film, FolderOpen, Grid3X3, History, Image as ImageIcon, LayoutGrid, List as ListIcon, Layers, Pencil, RotateCcw, Save, ScanText, Search, Settings, Share2, Sparkles, Star, Sticker, Tag, Trash2, X, Activity, BookOpen } from 'lucide-react'
import { App as CapacitorApp } from '@capacitor/app'
import AiStudio from './components/AiStudio'
import AssetGrid from './components/AssetGrid'
import AssetList, { type ManualDropTarget } from './components/AssetList'
import AssetMenu from './components/AssetMenu'
import BatchBar from './components/BatchBar'
import CommunityPage from './components/CommunityPage'
import Editor from './components/Editor'
import EmojiStudio from './components/EmojiStudio'
import HealthPanel from './components/HealthPanel'
import NewCanvasDialog from './components/NewCanvasDialog'
import OcrDialog from './components/OcrDialog'
import PixelStudio from './components/PixelStudio'
import ProfilePage from './components/ProfilePage'
import QuickPreview from './components/QuickPreview'
import SettingsPanel from './components/SettingsPanel'
import SidebarCollections from './components/SidebarCollections'
import SimilarAssets from './components/SimilarAssets'
import HelpPage from './components/HelpPage'
import SimilarFinder from './components/SimilarFinder'
import VideoGifDialog from './components/VideoGifDialog'
import WikiPage, { type WikiLaunch } from './components/WikiPage'
import WindowTitleBar from './components/WindowTitleBar'
import { applyMetadataPatch, createBackup, createManifest } from './lib/backup'
import { maybeAutoBackup } from './lib/autoBackup'
import { getOriginal } from './lib/db'
import { ASSET_DRAG_TYPE, MANUAL_ORDER_DRAG_TYPE, beginNativeAssetDrag, endNativeAssetDrag, hasAssetDrag, hasDraggableAsset, hasFrameDrag, hasManualOrderDrag, readAssetDragIds } from './lib/drag'
import {
  defaultSortDir,
  readGridLayoutMode,
  readSort,
  readSortDir,
  readTileSize,
  rememberGridLayoutMode,
  rememberSort,
  rememberSortDir,
  rememberTileSize,
  SORT_OPTIONS,
  sortAssets,
  TILE_PRESET_SM,
  TILE_PRESET_XL,
  TILE_SIZE_MAX,
  TILE_SIZE_MIN,
  type GridLayoutMode,
  type SortDir,
  type SortKey
} from './lib/grid'
import { useLibrary } from './lib/library'
import {
  insertManualOrder as insertManualOrderList,
  swapManualOrder as swapManualOrderList
} from './lib/manualOrder'
import { startRealtime, stopRealtime, subscribeRealtime } from './lib/realtime'
import {
  clearSearchHistory,
  formatHotkey,
  LIST_COLUMN_OPTIONS,
  readAutoCollectGallery,
  readCollectionTreeMode,
  readGalleryScanAt,
  readGalleryScope,
  readHiddenListColumns,
  readLibraryViewMode,
  readPaneWidth,
  readSearchHistory,
  readShowCardName,
  rememberSearch,
  saveAutoCollectGallery,
  saveCollectionTreeMode,
  saveGalleryScope,
  saveGalleryScanAt,
  saveHiddenListColumns,
  saveLibraryViewMode,
  savePaneWidth,
  saveShowCardName,
  type CollectionTreeMode,
  type GalleryScope,
  type LibraryViewMode,
  type ListColumnKey
} from './lib/prefs'
import { matchesSearchFilters, matchesSearchTokens, parseSearchQuery } from './lib/search'
import { buildCollectionTree, collectionSubtreeIds } from './lib/collectionTree'
import { DUPLICATE_DISTANCE, groupSimilarAssets } from './lib/similar'
import { tagCandidates } from './lib/ocr'
import { blobToReferenceDataUrl, captionAiImage, editAiImages, fetchAiStatus, type AiCaptionResponse } from './lib/ai'
import { AI_DEFAULT_NEGATIVE, AI_SWAP_TEXT_PROMPT } from './lib/aiPresets'
import { readAiModelPreference, readAiProviderPreference } from './lib/aiSettings'
import { readCloudSession } from './lib/cloud'
import {
  copyImageToClipboard,
  dragIconFromAsset,
  payloadFromAsset,
  savedMessage,
  savePayloadAs,
  shareDoneMessage,
  sharePayload,
  type SendPayload
} from './lib/send'
import type { Asset } from './lib/types'
import { isMobile, platform } from './platform'
import type { PickedImage } from '@shared/types'

const SIDEBAR_DEFAULT = 244
const SIDEBAR_MIN = 196
const SIDEBAR_MAX = 360
const DETAIL_DEFAULT = 330
const DETAIL_MIN = 270
const DETAIL_MAX = 480
const MAIN_MIN_WIDTH = 420

function clampPaneWidth(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

type ToolView = 'settings' | 'ai' | 'emoji' | 'health' | 'similar' | 'video-gif' | 'help'
type AppView = 'library' | 'trash' | 'profile' | 'community' | 'wiki' | ToolView
const TOOL_VIEWS: ToolView[] = ['settings', 'ai', 'emoji', 'health', 'similar', 'video-gif', 'help']

type SmartView = 'recent' | 'unused' | 'untagged' | 'duplicate' | 'unusedCollections'
const SMART_VIEWS: {
  key: SmartView
  label: string
  hint: string
  emptyTitle: string
  emptyDesc: string
}[] = [
  {
    key: 'recent',
    label: '最近使用',
    hint: '用过的表情，按最近使用排序',
    emptyTitle: '还没有使用记录',
    emptyDesc: '复制、保存或分享过的表情会出现在这里。'
  },
  {
    key: 'unused',
    label: '从未使用',
    hint: '还没有复制 / 保存 / 分享过的表情',
    emptyTitle: '全部都使用过',
    emptyDesc: '图库里的表情都至少用过一次。'
  },
  {
    key: 'untagged',
    label: '无标签',
    hint: '还没有标签的表情',
    emptyTitle: '全部都有标签',
    emptyDesc: '图库里的表情都已经打好标签了。'
  },
  {
    key: 'duplicate',
    label: '重复图',
    hint: '画面近似重复的表情（相似图整理同款阈值）',
    emptyTitle: '没有发现重复图',
    emptyDesc: '图库里的表情都各不相同，或者相似索引还在建立中。'
  },
  {
    key: 'unusedCollections',
    label: '未用过的合集',
    hint: '属于从未使用过的合集的全部表情',
    emptyTitle: '没有未用过的合集',
    emptyDesc: '所有合集里的表情都至少用过一次，或者当前还没有合集。'
  }
]
const PAGE_META: Record<ToolView, { title: string; subtitle: string }> = {
  settings: { title: '设置', subtitle: '外观、收集、编辑与本地数据' },
  ai: { title: 'AI 表情工坊', subtitle: '文生表情与参考图改图' },
  emoji: { title: 'Emoji 贴纸', subtitle: '把 Twemoji 表情转成透明 PNG 贴纸' },
  health: { title: '表情包体检', subtitle: '检查尺寸、体积、动图时长与标签' },
  similar: { title: '找相似', subtitle: '以图搜图与相似图整理' },
  'video-gif': { title: '视频转 GIF', subtitle: '视频与 Motion Photo 转 GIF' },
  help: { title: '使用说明', subtitle: '快速上手、快捷键与常见问题' }
}

function isToolView(value: AppView): value is ToolView {
  return (TOOL_VIEWS as string[]).includes(value)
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
  hasPrev: boolean
  hasNext: boolean
  onPrev: () => void
  onNext: () => void
  onClose: () => void
  onQuickPreview: () => void
  onEdit: (id: string) => void
  onEditWithText: (id: string, text: string) => void
  onSendToAi: (id: string) => void
  onPixelEdit: (id: string, quick?: boolean, animated?: boolean) => void
  onDelete: (id: string) => void
  onRestore: (id: string) => void
  onOpenAsset: (id: string) => void
}

function DetailPanel({
  asset,
  inTrash,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onClose,
  onQuickPreview,
  onEdit,
  onEditWithText,
  onSendToAi,
  onPixelEdit,
  onDelete,
  onRestore,
  onOpenAsset
}: DetailPanelProps) {
  const toggleFavorite = useLibrary((state) => state.toggleFavorite)
  const updateAsset = useLibrary((state) => state.updateAsset)
  const saveExport = useLibrary((state) => state.saveExport)
  const recordUsage = useLibrary((state) => state.recordUsage)
  const renameAsset = useLibrary((state) => state.renameAsset)
  const deleteAssets = useLibrary((state) => state.deleteAssets)
  const addTag = useLibrary((state) => state.addTag)
  const removeTag = useLibrary((state) => state.removeTag)
  const collections = useLibrary((state) => state.collections)
  const addAssetsToCollection = useLibrary((state) => state.addAssetsToCollection)
  const removeAssetFromCollection = useLibrary((state) => state.removeAssetFromCollection)
  const notify = useLibrary((state) => state.notify)

  const [name, setName] = useState(asset.name)
  const cancelNameRef = useRef(false)
  const dragPathRef = useRef<string | null>(null)
  const dragPayloadRef = useRef<SendPayload | null>(null)
  const dragIconRef = useRef<string | null>(null)
  const [note, setNote] = useState(asset.note ?? '')
  const noteRef = useRef<HTMLTextAreaElement>(null)
  const [tagDraft, setTagDraft] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [confirmPurge, setConfirmPurge] = useState(false)
  const [sendBusy, setSendBusy] = useState<'copy' | 'save' | 'share' | null>(null)
  const [ocrDialogOpen, setOcrDialogOpen] = useState(false)
  const cloudSession = useMemo(() => readCloudSession(), [asset.id])
  const [captionHint, setCaptionHint] = useState('')
  const [captionBusy, setCaptionBusy] = useState(false)
  const [captionError, setCaptionError] = useState('')
  const [captionResult, setCaptionResult] = useState<AiCaptionResponse | null>(null)
  const captionTicketRef = useRef(0)
  const [swapText, setSwapText] = useState('')
  const [swapBusy, setSwapBusy] = useState(false)
  const [swapError, setSwapError] = useState('')
  const [swapResult, setSwapResult] = useState<{
    blob: Blob
    url: string
    model: string
    durationMs: number
  } | null>(null)
  const [swapSaving, setSwapSaving] = useState(false)
  const swapTicketRef = useRef(0)
  const swapAbortRef = useRef<AbortController | null>(null)
  const swapResultRef = useRef<{
    blob: Blob
    url: string
    model: string
    durationMs: number
  } | null>(null)
  const previewUrl = useOriginalUrl(asset.id)
  const tags = asset.tags ?? []
  const ocrText = asset.ocrText
  const candidates = useMemo(
    () => (ocrText ? tagCandidates(ocrText).filter((tag) => !tags.includes(tag)) : []),
    [ocrText, tags]
  )
  const assetCollections = collections.filter((collection) =>
    (asset.collectionIds ?? []).includes(collection.id)
  )
  const availableCollections = collections.filter(
    (collection) => !(asset.collectionIds ?? []).includes(collection.id)
  )

  useEffect(() => {
    setName(asset.name)
    setNote(asset.note ?? '')
    setTagDraft('')
    setConfirmDelete(false)
    setConfirmPurge(false)
    setSendBusy(null)
    setOcrDialogOpen(false)
    captionTicketRef.current += 1
    setCaptionHint('')
    setCaptionBusy(false)
    setCaptionError('')
    setCaptionResult(null)
    swapTicketRef.current += 1
    swapAbortRef.current?.abort()
    swapAbortRef.current = null
    if (swapResultRef.current) URL.revokeObjectURL(swapResultRef.current.url)
    swapResultRef.current = null
    setSwapText('')
    setSwapBusy(false)
    setSwapError('')
    setSwapResult(null)
    setSwapSaving(false)
    dragPathRef.current = null
    dragPayloadRef.current = null
    dragIconRef.current = null
  }, [asset.id])

  useEffect(() => {
    setName(asset.name)
  }, [asset.name])

  useEffect(() => {
    if (noteRef.current && document.activeElement === noteRef.current) return
    setNote(asset.note ?? '')
  }, [asset.id, asset.note])

  useEffect(() => {
    if (!confirmDelete) return
    const timer = window.setTimeout(() => setConfirmDelete(false), 3000)
    return () => window.clearTimeout(timer)
  }, [confirmDelete])

  useEffect(() => {
    if (!confirmPurge) return
    const timer = window.setTimeout(() => setConfirmPurge(false), 3000)
    return () => window.clearTimeout(timer)
  }, [confirmPurge])

  useEffect(() => {
    swapResultRef.current = swapResult
  }, [swapResult])

  // 详情面板卸载（切换视图 / 关闭）时中止抹字请求并释放预览 URL
  useEffect(() => {
    return () => {
      swapAbortRef.current?.abort()
      if (swapResultRef.current) URL.revokeObjectURL(swapResultRef.current.url)
      swapResultRef.current = null
    }
  }, [])

  function commitName() {
    if (cancelNameRef.current) {
      cancelNameRef.current = false
      setName(asset.name)
      return
    }

    const value = name.trim().slice(0, 80)
    if (!value) {
      setName(asset.name)
      return
    }
    if (value !== asset.name) void renameAsset(asset.id, value)
    setName(value)
  }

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

  async function prepareDrag(): Promise<string | null> {
    if (dragPathRef.current) return dragPathRef.current
    try {
      const payload = await payloadFromAsset(asset)
      dragPayloadRef.current = payload
      if (!dragIconRef.current) {
        dragIconRef.current = (await dragIconFromAsset(asset)) ?? null
      }
      const path = await platform.prepareDrag(
        payload.data,
        payload.fileName,
        payload.mime
      )
      if (path) dragPathRef.current = path
      return path ?? null
    } catch {
      return null
    }
  }

  async function handleCopyImage() {
    if (sendBusy) return
    setSendBusy('copy')
    try {
      await copyImageToClipboard(await payloadFromAsset(asset))
      void recordUsage(asset.id)
      notify(
        asset.type === 'animated'
          ? '已复制首帧；动图建议用「分享」或「另存为」'
          : '已复制图片，去聊天窗口粘贴即可'
      )
    } catch {
      notify('复制失败，请重试')
    } finally {
      setSendBusy(null)
    }
  }

  async function handleSaveAs() {
    if (sendBusy) return
    setSendBusy('save')
    try {
      const path = await savePayloadAs(await payloadFromAsset(asset))
      notify(savedMessage(path))
      if (path) void recordUsage(asset.id)
    } catch {
      notify('保存失败，请重试')
    } finally {
      setSendBusy(null)
    }
  }

  async function handleShare() {
    if (sendBusy) return
    setSendBusy('share')
    try {
      await sharePayload(await payloadFromAsset(asset))
      void recordUsage(asset.id)
      notify(shareDoneMessage(asset.type === 'animated'))
    } catch {
      notify('分享失败，请重试')
    } finally {
      setSendBusy(null)
    }
  }

  async function handleCopyOcrText() {
    if (!ocrText) return
    try {
      await navigator.clipboard.writeText(ocrText)
      notify('已复制识别文字')
    } catch {
      notify('复制失败，请手动选择文字复制')
    }
  }

  function handleUseCandidates() {
    if (candidates.length === 0) return
    const next = Array.from(new Set([...tags, ...candidates]))
    void updateAsset(asset.id, { tags: next })
    notify(`已加入 ${next.length - tags.length} 个标签`)
  }

  function handleClearOcr() {
    void updateAsset(asset.id, { ocrText: '' })
    notify('已清除识别文字')
  }

  async function handleCaption() {
    if (captionBusy) return
    const session = readCloudSession()
    if (!session) {
      setCaptionError('请先登录云端账号后再使用 AI 配文')
      return
    }
    const ticket = ++captionTicketRef.current
    setCaptionBusy(true)
    setCaptionError('')
    try {
      const blob = await getOriginal(asset.id)
      if (!blob) throw new Error('原图读取失败')
      const image = await blobToReferenceDataUrl(blob, 768)
      const result = await captionAiImage(session, {
        image,
        hint: captionHint.trim() || undefined
      })
      if (ticket !== captionTicketRef.current) return
      setCaptionResult(result)
      if (result.title || result.captions.length > 0 || result.tags.length > 0) {
        const seconds = result.durationMs ? ` · ${(result.durationMs / 1000).toFixed(1)}s` : ''
        notify(`AI 配文完成（${result.label || result.provider}${seconds}）`)
      } else {
        setCaptionError('AI 没有返回可用内容，请换个补充说明再试')
      }
    } catch (error) {
      if (ticket !== captionTicketRef.current) return
      setCaptionError(error instanceof Error ? error.message : 'AI 配文失败，请稍后重试')
    } finally {
      if (ticket === captionTicketRef.current) setCaptionBusy(false)
    }
  }

  function handleUseCaptionTitle() {
    const title = captionResult?.title?.trim()
    if (!title) return
    if (title !== asset.name) void renameAsset(asset.id, title)
    setName(title)
    notify(`已采用标题「${title}」`)
  }

  function handleUseCaptionNote(text: string) {
    if (!text) return
    setNote(text)
    if ((asset.note ?? '') !== text) void updateAsset(asset.id, { note: text })
    notify('已采用配文到备注')
  }

  function handleUseCaptionTag(tag: string) {
    const value = tag.trim()
    if (!value || tags.includes(value)) return
    void addTag(asset.id, value)
    notify(`已加入标签 #${value}`)
  }

  function handleUseAllCaptionTags() {
    if (!captionResult) return
    const next = Array.from(
      new Set([...tags, ...captionResult.tags.map((tag) => tag.trim()).filter(Boolean)])
    )
    const added = next.length - tags.length
    if (added <= 0) {
      notify('建议标签都已在标签里了')
      return
    }
    void updateAsset(asset.id, { tags: next })
    notify(`已加入 ${added} 个标签`)
  }

  // 一键采用：标题 → 名称；标签 → 标签；备注为空时把第一条配文写入备注（已有备注保留）
  function handleUseCaptionAll() {
    if (!captionResult) return
    const newTags = captionResult.tags.filter((tag) => tag && !tags.includes(tag))
    const title = captionResult.title.trim()
    const firstCaption = captionResult.captions[0]?.text ?? ''
    const patch: { name?: string; tags?: string[]; note?: string } = {}
    if (title && title !== asset.name) patch.name = title
    if (newTags.length > 0) patch.tags = [...tags, ...newTags]
    if (firstCaption && !note.trim()) patch.note = firstCaption
    if (!patch.name && !patch.tags && !patch.note) {
      notify(note.trim() ? '标题和标签都已采用（备注保留原内容）' : '已经全部采用了')
      return
    }
    void updateAsset(asset.id, patch)
    if (patch.name) setName(patch.name)
    if (patch.note) setNote(patch.note)
    const parts = [
      patch.name ? '标题' : '',
      patch.tags ? `${newTags.length} 个标签` : '',
      patch.note ? '第一条配文写入备注' : ''
    ].filter(Boolean)
    const keptNote = firstCaption && !patch.note && note.trim() ? '；备注已保留原内容' : ''
    notify(`已采用：${parts.join('、')}${keptNote}`)
  }

  async function handleCopyCaptionDescription() {
    const text = captionResult?.description ?? ''
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      notify('已复制图片描述')
    } catch {
      notify('复制失败，请手动选择文字复制')
    }
  }

  // AI 换字第一步：让 AI 抹掉图上所有文字（保留原背景与画风，不做去白底 / 描边）
  async function handleEraseText() {
    if (swapBusy || swapSaving) return
    const session = readCloudSession()
    if (!session) {
      setSwapError('请先登录云端账号后再使用 AI 换字')
      return
    }
    const ticket = ++swapTicketRef.current
    swapAbortRef.current?.abort()
    const controller = new AbortController()
    swapAbortRef.current = controller
    setSwapBusy(true)
    setSwapError('')
    try {
      const blob = await getOriginal(asset.id)
      if (!blob) throw new Error('原图读取失败')
      const image = await blobToReferenceDataUrl(blob, 1024)
      // 跟随 AI 工坊里选的 AI 服务商 / 模型（本机偏好），没选就用服务端默认
      const providerPref = readAiProviderPreference()
      const modelPref = providerPref ? readAiModelPreference(providerPref) : ''
      const status = await fetchAiStatus(
        session,
        providerPref || undefined,
        modelPref || undefined
      )
      if (ticket !== swapTicketRef.current) return
      if (!status.capabilities.edit) {
        throw new Error(
          '当前 AI 工坊的服务商不支持参考图编辑，请在 AI 工坊切到火山方舟 / 硅基流动等支持改图的服务商'
        )
      }
      const model = status.models && status.models.length > 0 ? status.model : undefined
      const result = await editAiImages(
        session,
        {
          prompt: AI_SWAP_TEXT_PROMPT,
          negative: AI_DEFAULT_NEGATIVE,
          count: 1,
          provider: status.provider,
          model,
          images: [image]
        },
        controller.signal
      )
      if (ticket !== swapTicketRef.current) return
      const raw = result.blobs[0]
      if (!raw) throw new Error('AI 没有返回图片')
      const url = URL.createObjectURL(raw)
      if (swapResultRef.current) URL.revokeObjectURL(swapResultRef.current.url)
      const entry = {
        blob: raw,
        url,
        model: result.model,
        durationMs: result.durationMs
      }
      swapResultRef.current = entry
      setSwapResult(entry)
      notify(
        `抹字完成（${status.label || result.provider}${result.durationMs ? ` · ${(result.durationMs / 1000).toFixed(1)}s` : ''}）`
      )
    } catch (error) {
      if (ticket !== swapTicketRef.current) return
      const message = error instanceof Error ? error.message : 'AI 抹字失败，请稍后重试'
      if (message === '已取消生成') return
      setSwapError(message)
    } finally {
      if (ticket === swapTicketRef.current) setSwapBusy(false)
    }
  }

  // AI 换字第二步：把抹字底图存进图库（打 AI / AI抹字 标签），再用编辑器打开；填了新文字就直接预置文字图层
  async function handleSwapToEditor() {
    if (!swapResult || swapSaving) return
    setSwapSaving(true)
    setSwapError('')
    try {
      const baseName =
        asset.name.replace(/[\\/:*?"<>|\s]+/g, '').slice(0, 12) || '换字'
      const id = await saveExport(swapResult.blob, `${baseName}_抹字底图.png`)
      await addTag(id, 'AI')
      await addTag(id, 'AI抹字')
      const text = swapText.trim()
      if (text) onEditWithText(id, text)
      else onEdit(id)
      notify('抹字底图已存入图库，去编辑器配新字吧')
    } catch (error) {
      setSwapError(error instanceof Error ? error.message : '保存抹字底图失败')
    } finally {
      setSwapSaving(false)
    }
  }

  return (
    <aside className="detail">
      <div className="detail-head">
        <span className="detail-heading">详情</span>
        <div className="detail-nav">
          <button
            className="icon-button"
            type="button"
            onClick={onPrev}
            disabled={!hasPrev}
            title="上一张（←）"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            className="icon-button"
            type="button"
            onClick={onNext}
            disabled={!hasNext}
            title="下一张（→）"
          >
            <ChevronRight size={16} />
          </button>
          <button
            className="icon-button"
            type="button"
            onClick={onQuickPreview}
            title="快速预览（空格）"
          >
            <Eye size={16} />
          </button>
          <button className="icon-button" type="button" onClick={onClose} title="关闭详情">
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="detail-preview">
        {previewUrl ? (
          <img
            src={previewUrl}
            alt={asset.name}
            draggable={!inTrash && platform.capabilities.dragOut}
            title={
              inTrash
                ? undefined
                : platform.capabilities.dragOut
                  ? '拖到聊天窗口或桌面可直接发送'
                  : undefined
            }
            onPointerEnter={() => {
              if (!inTrash && platform.capabilities.dragOut) void prepareDrag()
            }}
            onPointerDown={() => {
              if (!inTrash && platform.capabilities.dragOut) void prepareDrag()
            }}
            onDragStart={(event) => {
              if (inTrash || !platform.capabilities.dragOut) return
              event.preventDefault()
              const path = dragPathRef.current
              if (path) {
                beginNativeAssetDrag([asset.id])
                platform.startDrag(path, dragIconRef.current ?? undefined)
                return
              }
              const payload = dragPayloadRef.current
              if (payload) {
                const next = platform.prepareDragSync?.(
                  payload.data,
                  payload.fileName,
                  payload.mime
                )
                if (next) {
                  dragPathRef.current = next
                  beginNativeAssetDrag([asset.id])
                  platform.startDrag(next, dragIconRef.current ?? undefined)
                  return
                }
              }
              void prepareDrag().then((next) => {
                notify(next ? '文件已准备好，请再拖一次' : '准备拖出失败，请重试')
              })
            }}
          />
        ) : (
          <span className="preview-loading" />
        )}
      </div>

      <div className="detail-name-row">
        <input
          className="detail-name-input"
          value={name}
          onChange={(event) => setName(event.target.value)}
          onBlur={commitName}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              event.currentTarget.blur()
            } else if (event.key === 'Escape') {
              cancelNameRef.current = true
              setName(asset.name)
              event.currentTarget.blur()
            }
          }}
          placeholder="给这张表情包起个名字"
          aria-label="表情包名称"
          title="点击修改名称"
          disabled={inTrash}
        />
        {!inTrash && <Pencil size={12} className="detail-name-icon" />}
      </div>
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
        <dt>使用</dt>
        <dd>
          {asset.useCount
            ? `${asset.useCount} 次${asset.lastUsedAt ? ` · 最近 ${formatDate(asset.lastUsedAt)}` : ''}`
            : '还没用过'}
        </dd>
      </dl>

      {!inTrash && <SimilarAssets asset={asset} onOpen={onOpenAsset} />}

      {!inTrash && (
        <section className="detail-section">
          <h5>发送</h5>
          <div className="send-actions">
            {platform.capabilities.clipboardImage && (
              <button
                className="action solid"
                type="button"
                onClick={() => void handleCopyImage()}
                disabled={sendBusy !== null}
              >
                <Copy size={14} />
                {sendBusy === 'copy' ? '复制中…' : '复制图片'}
              </button>
            )}
            <button
              className={`action ${platform.capabilities.clipboardImage ? '' : 'solid'}`}
              type="button"
              onClick={() => void handleSaveAs()}
              disabled={sendBusy !== null}
            >
              <Save size={14} />
              {sendBusy === 'save'
                ? '保存中…'
                : platform.capabilities.saveToAlbum
                  ? '保存到相册'
                  : '另存为'}
            </button>
            <button
              className="action"
              type="button"
              onClick={() => void handleShare()}
              disabled={sendBusy !== null}
            >
              <Share2 size={14} />
              {sendBusy === 'share' ? '分享中…' : '分享'}
            </button>
          </div>
          <p className="detail-hint">
            {platform.capabilities.systemShare
              ? '「分享」会打开系统面板，可直接发到微信、QQ；「保存到相册」把原图存进相册。'
              : asset.type === 'animated'
                ? '复制图片只保留首帧；「分享」复制文件，动画更完整。'
                : '复制图片后可在微信、QQ 输入框直接粘贴；「分享」会复制文件。'}
          </p>
        </section>
      )}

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
        <h5>合集</h5>
        <div className="tag-list">
          {assetCollections.length === 0 && <span className="tag-empty">还没有加入合集</span>}
          {assetCollections.map((collection) => (
            <span className="tag-chip" key={collection.id}>
              {collection.name}
              <button
                type="button"
                onClick={() => void removeAssetFromCollection(asset.id, collection.id)}
                title={`移出合集 ${collection.name}`}
                disabled={inTrash}
              >
                ×
              </button>
            </span>
          ))}
        </div>
        {!inTrash && availableCollections.length > 0 && (
          <select
            className="collection-select"
            value=""
            onChange={(event) => {
              if (!event.target.value) return
              void addAssetsToCollection([asset.id], event.target.value)
            }}
          >
            <option value="">加入合集…</option>
            {availableCollections.map((collection) => (
              <option key={collection.id} value={collection.id}>
                {collection.name}
              </option>
            ))}
          </select>
        )}
        {!inTrash && collections.length === 0 && (
          <p className="detail-hint">去左侧「合集」新建一个。</p>
        )}
      </section>

      <section className="detail-section">
        <h5>备注</h5>
        <textarea
          className="note-input"
          ref={noteRef}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          onBlur={commitNote}
          placeholder={inTrash ? '回收站中不可编辑' : '补一句使用场景，比如：只对老板用'}
          disabled={inTrash}
        />
      </section>

      {!inTrash && cloudSession && (
        <section className="detail-section ai-caption-section">
          <h5>AI 配文</h5>
          <div className="ai-caption-bar">
            <input
              className="ai-caption-hint"
              value={captionHint}
              onChange={(event) => setCaptionHint(event.target.value)}
              placeholder="补充说明（可选），如：给老板用"
              maxLength={200}
              disabled={captionBusy}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  void handleCaption()
                }
              }}
            />
            <button
              className="action ai-caption-run"
              type="button"
              disabled={captionBusy}
              onClick={() => void handleCaption()}
              title="让 AI 看图写图片描述、标题、3 条不同语气的配文、梗名与标签"
            >
              <Sparkles size={14} />
              {captionBusy ? '配文中…' : captionResult ? '重新配文' : 'AI 配文'}
            </button>
          </div>
          {captionError && <p className="ai-caption-error">{captionError}</p>}
          {captionResult && (
            <div className="ai-caption-result">
              {captionResult.description && (
                <div className="ai-caption-block">
                  <div className="ai-caption-row ai-caption-desc-head">
                    <span className="ai-caption-label">图片描述</span>
                    <button
                      className="ai-caption-use"
                      type="button"
                      title="复制图片描述"
                      onClick={() => void handleCopyCaptionDescription()}
                    >
                      <Copy size={11} />
                      复制
                    </button>
                  </div>
                  <p className="ai-caption-desc">{captionResult.description}</p>
                </div>
              )}

              <div className="ai-caption-block">
                <span className="ai-caption-label">标题</span>
                <div className="ai-caption-row">
                  <strong className="ai-caption-title">{captionResult.title || '（无）'}</strong>
                  <button
                    className="ai-caption-use"
                    type="button"
                    disabled={!captionResult.title || asset.name === captionResult.title}
                    onClick={handleUseCaptionTitle}
                  >
                    {asset.name === captionResult.title ? '已采用' : '用作名称'}
                  </button>
                </div>
              </div>

              {captionResult.meme && (
                <div className="ai-caption-block">
                  <span className="ai-caption-label">梗名</span>
                  <div className="ai-caption-row">
                    <span className="ai-caption-meme">{captionResult.meme}</span>
                    <button
                      className="ai-caption-use"
                      type="button"
                      disabled={tags.includes(captionResult.meme)}
                      onClick={() => handleUseCaptionTag(captionResult.meme)}
                    >
                      {tags.includes(captionResult.meme) ? '已加标签' : '加入标签'}
                    </button>
                  </div>
                </div>
              )}

              {captionResult.captions.length > 0 && (
                <div className="ai-caption-block">
                  <span className="ai-caption-label">配文（采用后写入备注）</span>
                  <ul className="ai-caption-list">
                    {captionResult.captions.map((item, index) => (
                      <li
                        key={`${item.tone}-${index}`}
                        className={note === item.text ? 'is-used' : ''}
                      >
                        <span className="ai-caption-tone">{item.tone}</span>
                        <span className="ai-caption-text">{item.text}</span>
                        <button
                          className="ai-caption-use"
                          type="button"
                          onClick={() => handleUseCaptionNote(item.text)}
                        >
                          {note === item.text ? '已采用' : '采用'}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {captionResult.tags.length > 0 && (
                <div className="ai-caption-block">
                  <span className="ai-caption-label">建议标签</span>
                  <div className="tag-list">
                    {captionResult.tags
                      .filter((tag) => !tags.includes(tag))
                      .map((tag) => (
                        <button
                          className="tag-chip tag-chip-add"
                          type="button"
                          key={tag}
                          onClick={() => handleUseCaptionTag(tag)}
                        >
                          {tag}
                          <span>＋</span>
                        </button>
                      ))}
                    {captionResult.tags.every((tag) => tags.includes(tag)) && (
                      <span className="tag-empty">建议标签都已加入</span>
                    )}
                  </div>
                  {captionResult.tags.some((tag) => !tags.includes(tag)) && (
                    <button
                      className="action ai-caption-all-tags"
                      type="button"
                      onClick={handleUseAllCaptionTags}
                    >
                      <Tag size={13} />
                      全部加入标签
                    </button>
                  )}
                </div>
              )}

              <div className="ai-caption-foot">
                <span className="ai-caption-meta">
                  {captionResult.label || captionResult.provider}
                  {captionResult.model ? ` · ${captionResult.model}` : ''}
                  {captionResult.durationMs
                    ? ` · ${(captionResult.durationMs / 1000).toFixed(1)}s`
                    : ''}
                </span>
                <button
                  className="action solid ai-caption-adopt-all"
                  type="button"
                  onClick={handleUseCaptionAll}
                  title="采用标题与全部标签；备注为空时同时写入第一条配文"
                >
                  全部采用
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {!inTrash && cloudSession && (
        <section className="detail-section ai-swap-section">
          <h5>AI 换字</h5>
          <p className="ai-swap-hint">
            AI 抹掉图上原有文字（保留主体和背景，不去白底 / 不描边），再进编辑器配新字。
          </p>
          <input
            className="ai-caption-hint ai-swap-input"
            value={swapText}
            onChange={(event) => setSwapText(event.target.value)}
            placeholder="新文字（可选）：会直接带进编辑器"
            maxLength={60}
            disabled={swapBusy || swapSaving}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                void handleEraseText()
              }
            }}
          />
          <div className="ai-swap-bar">
            <button
              className="action ai-swap-run"
              type="button"
              disabled={swapBusy || swapSaving}
              title="让 AI 把图上的文字抹掉，得到干净的底图"
              onClick={() => void handleEraseText()}
            >
              <Sparkles size={14} />
              {swapBusy ? '抹字中…' : swapResult ? '重新抹字' : 'AI 抹字'}
            </button>
          </div>
          {swapError && <p className="ai-caption-error">{swapError}</p>}
          {swapResult && (
            <div className="ai-swap-result">
              <img className="ai-swap-preview" src={swapResult.url} alt="抹字底图预览" />
              <div className="ai-swap-meta">
                {swapResult.model}
                {swapResult.durationMs ? ` · ${(swapResult.durationMs / 1000).toFixed(1)}s` : ''}
                {' · 未去白底'}
              </div>
              <button
                className="action solid ai-swap-apply"
                type="button"
                disabled={swapSaving || swapBusy}
                onClick={() => void handleSwapToEditor()}
                title="把抹字底图存入图库并在编辑器中打开；填了新文字会自动加上一段文字图层"
              >
                <Pencil size={14} />
                {swapSaving ? '保存中…' : swapText.trim() ? '去编辑器配字' : '去编辑器加字'}
              </button>
            </div>
          )}
        </section>
      )}

      {platform.capabilities.ocr && !inTrash && (
        <section className="detail-section">
          <h5>文字识别</h5>
          <div className="ocr-head">
            <button
              className="action"
              type="button"
              onClick={() => setOcrDialogOpen(true)}
            >
              <ScanText size={14} />
              {ocrText !== undefined ? '重新识别' : '识别文字'}
            </button>
            {ocrText !== undefined && (
              <button className="ocr-link" type="button" onClick={handleClearOcr}>
                清除
              </button>
            )}
          </div>
          {ocrText !== undefined && (
            <>
              {ocrText ? (
                <>
                  <div className="ocr-text">{ocrText}</div>
                  <div className="ocr-actions">
                    <button
                      className="action"
                      type="button"
                      onClick={() => void handleCopyOcrText()}
                    >
                      <Copy size={13} />
                      复制文字
                    </button>
                    {candidates.length > 0 && (
                      <button className="action" type="button" onClick={handleUseCandidates}>
                        <Tag size={13} />
                        全部加入标签
                      </button>
                    )}
                  </div>
                  {candidates.length > 0 && (
                    <>
                      <p className="detail-hint">候选标签，点击加入</p>
                      <div className="tag-list">
                        {candidates.map((candidate) => (
                          <button
                            className="tag-chip tag-chip-add"
                            type="button"
                            key={candidate}
                            onClick={() => void addTag(asset.id, candidate)}
                          >
                            {candidate}
                            <span>＋</span>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </>
              ) : (
                <p className="detail-hint">没有识别到文字。</p>
              )}
            </>
          )}
        </section>
      )}

      {ocrDialogOpen && (
        <OcrDialog
          assetId={asset.id}
          assetName={asset.name}
          onClose={() => setOcrDialogOpen(false)}
          onRecognized={(result) =>
            notify(
              result.text
                ? `已识别 ${result.text.length} 个字（置信度 ${result.confidence}%）`
                : '没有识别到文字'
            )
          }
        />
      )}

      {!inTrash && (
        <div className="detail-actions">
          <button className="action" type="button" onClick={() => onEdit(asset.id)}>
            <Pencil size={14} />
            编辑
          </button>
          <button
            className="action"
            type="button"
            title="把这张图作为参考图送进 AI 工坊（切到参考图改图）"
            onClick={() => onSendToAi(asset.id)}
          >
            <Sparkles size={14} />
            AI 改图
          </button>
          {platform.runtime !== 'android' && asset.type !== 'animated' && (
            <button className="action" type="button" onClick={() => onPixelEdit(asset.id)}>
              <Grid3X3 size={14} />
              像素编辑
            </button>
          )}
          {platform.runtime !== 'android' && asset.type !== 'animated' && (
            <button
              className="action"
              type="button"
              title="按微信 240 预设生成并直接保存"
              onClick={() => onPixelEdit(asset.id, true)}
            >
              <Sparkles size={14} />
              一键像素化
            </button>
          )}
          {platform.runtime !== 'android' && asset.type === 'animated' && (
            <button
              className="action"
              type="button"
              title="逐帧像素化并生成 GIF（微信 240 预设）"
              onClick={() => onPixelEdit(asset.id, true, true)}
            >
              <Sparkles size={14} />
              动图像素化
            </button>
          )}
          {platform.runtime !== 'android' && asset.type === 'animated' && (
            <button
              className="action"
              type="button"
              title="打开像素工坊，逐帧手改后再合成 GIF"
              onClick={() => onPixelEdit(asset.id, false, true)}
            >
              <Grid3X3 size={14} />
              逐帧编辑
            </button>
          )}
        </div>
      )}

      <div className="detail-actions">
        {inTrash ? (
          <>
            <button className="action solid" type="button" onClick={() => onRestore(asset.id)}>
              <RotateCcw size={14} />
              恢复
            </button>
            <button
              className={`action danger ${confirmPurge ? 'confirming' : ''}`}
              type="button"
              onClick={() => {
                if (!confirmPurge) {
                  setConfirmPurge(true)
                  return
                }
                void deleteAssets([asset.id])
              }}
            >
              <Trash2 size={14} />
              {confirmPurge ? '确认永久删除' : '永久删除'}
            </button>
          </>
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
  const collections = useLibrary((state) => state.collections)
  const loading = useLibrary((state) => state.loading)
  const importing = useLibrary((state) => state.importing)
  const message = useLibrary((state) => state.message)
  const load = useLibrary((state) => state.load)
  const importImages = useLibrary((state) => state.importImages)
  const importFiles = useLibrary((state) => state.importFiles)
  const trashAsset = useLibrary((state) => state.trashAsset)
  const batchTrash = useLibrary((state) => state.batchTrash)
  const restoreAsset = useLibrary((state) => state.restoreAsset)
  const emptyTrash = useLibrary((state) => state.emptyTrash)
  const renameTag = useLibrary((state) => state.renameTag)
  const deleteTag = useLibrary((state) => state.deleteTag)
  const notify = useLibrary((state) => state.notify)
  const clearMessage = useLibrary((state) => state.clearMessage)
  const maybeAutoSync = useLibrary((state) => state.maybeAutoSync)
  const saveManualOrder = useLibrary((state) => state.saveManualOrder)
  const swapManualAssets = useLibrary((state) => state.swapManualAssets)
  const moveManualAsset = useLibrary((state) => state.moveManualAsset)
  const cloudSession = useLibrary((state) => state.cloudSession)
  const cloudSyncing = useLibrary((state) => state.cloudSyncing)
  const cloudError = useLibrary((state) => state.cloudError)
  const phashProgress = useLibrary((state) => state.phashProgress)

  const [view, setView] = useState<AppView>('library')
  // 图库快捷入口：带到 AI 工坊的参考图资产 id（一次最多 2 张，AI Studio 消费后清空）
  const [aiInitialRefIds, setAiInitialRefIds] = useState<string[] | null>(null)
  const [wikiLaunch, setWikiLaunch] = useState<WikiLaunch | null>(null)
  const [communityOpenPostId, setCommunityOpenPostId] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [quickPreviewOpen, setQuickPreviewOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [favoriteOnly, setFavoriteOnly] = useState(false)
  const [tagFilter, setTagFilter] = useState<string | null>(null)
  const [tagPanelOpen, setTagPanelOpen] = useState(false)
  const [tagManageMode, setTagManageMode] = useState(false)
  const [editingTag, setEditingTag] = useState<string | null>(null)
  const [tagEditValue, setTagEditValue] = useState('')
  const [confirmTagDelete, setConfirmTagDelete] = useState<string | null>(null)
  const [searchHistory, setSearchHistory] = useState(readSearchHistory)
  const [searchFocused, setSearchFocused] = useState(false)
  const [showCardName, setShowCardName] = useState(readShowCardName)
  const [collectionTreeMode, setCollectionTreeMode] = useState<CollectionTreeMode>(() =>
    readCollectionTreeMode()
  )
  const [clipboardHotkey, setClipboardHotkey] = useState(
    'CommandOrControl+Shift+E'
  )
  const [dragging, setDragging] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  // AI 换字：抹字底图打开编辑器时预置的新文字（普通进编辑器时为空）
  const [editorInitialText, setEditorInitialText] = useState('')
  const [pixelEditingId, setPixelEditingId] = useState<string | null>(null)
  const [pickerMode, setPickerMode] = useState<'pixel' | null>(null)
  const [pixelQuick, setPixelQuick] = useState(false)
  const [pixelAnimated, setPixelAnimated] = useState(false)
  const [sidebarWidth, setSidebarWidth] = useState(() =>
    clampPaneWidth(readPaneWidth('sidebar', SIDEBAR_DEFAULT), SIDEBAR_MIN, SIDEBAR_MAX)
  )
  const [detailWidth, setDetailWidth] = useState(() =>
    clampPaneWidth(readPaneWidth('detail', DETAIL_DEFAULT), DETAIL_MIN, DETAIL_MAX)
  )
  const [newCanvasOpen, setNewCanvasOpen] = useState(false)
  const [collectionsOpen, setCollectionsOpen] = useState(false)
  const [autoCollectGallery, setAutoCollectGallery] = useState(readAutoCollectGallery)
  const [galleryScope, setGalleryScope] = useState<GalleryScope>(readGalleryScope)
  const [collectionFilter, setCollectionFilter] = useState<string | null>(null)
  const [selectMode, setSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState(false)
  const [sort, setSort] = useState<SortKey>(readSort)
  const [sortDir, setSortDir] = useState<SortDir>(() => readSortDir(readSort()))
  const [swapSourceId, setSwapSourceId] = useState<string | null>(null)
  const [viewMode, setViewMode] = useState<LibraryViewMode>(() => readLibraryViewMode())
  const [manualDropTarget, setManualDropTarget] = useState<ManualDropTarget>(null)
  const [smartView, setSmartView] = useState<SmartView | null>(null)
  const [hiddenListColumns, setHiddenListColumns] = useState<ListColumnKey[]>(() =>
    readHiddenListColumns()
  )
  const [columnMenuOpen, setColumnMenuOpen] = useState(false)
  const [gridLayoutMode, setGridLayoutMode] = useState<GridLayoutMode>(() =>
    readGridLayoutMode()
  )
  const manualDropEnabled =
    view === 'library' && !selectMode && pickerMode !== 'pixel'
  const [tileSize, setTileSize] = useState<number>(() =>
    readTileSize(isMobile ? 104 : undefined)
  )
  const [gridColumns, setGridColumns] = useState(0)
  const [trashDragOver, setTrashDragOver] = useState(false)
  const [menu, setMenu] = useState<{
    x: number
    y: number
    assetId: string
    inTrash: boolean
  } | null>(null)
  const dragCacheRef = useRef(
    new Map<string, { path?: string; payload?: SendPayload; icon?: string }>()
  )
  const dragPreparingRef = useRef(new Set<string>())
  const columnMenuRef = useRef<HTMLDivElement>(null)
  const selectAnchorRef = useRef<string | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const scanGalleryRef = useRef<() => Promise<void>>(async () => {})
  const layoutRef = useRef({ sidebar: sidebarWidth, detail: detailWidth })
  const pageReturnRef = useRef<'library' | 'trash' | 'profile' | 'community' | 'wiki'>('library')

  useEffect(() => {
    layoutRef.current = { sidebar: sidebarWidth, detail: detailWidth }
  }, [sidebarWidth, detailWidth])

  useEffect(() => {
    if (isMobile) return
    function handleResize(): void {
      const available = Math.max(SIDEBAR_MIN + DETAIL_MIN, window.innerWidth - MAIN_MIN_WIDTH)
      let sidebar = layoutRef.current.sidebar
      let detail = layoutRef.current.detail
      if (sidebar + detail > available) {
        detail = Math.max(DETAIL_MIN, available - sidebar)
        if (sidebar + detail > available) sidebar = Math.max(SIDEBAR_MIN, available - detail)
        setSidebarWidth(sidebar)
        setDetailWidth(detail)
      }
    }
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  useEffect(() => {
    void load().then(() => maybeAutoSync())
  }, [load, maybeAutoSync])

  useEffect(() => {
    if (!platform.capabilities.autoBackup) return
    const startup = window.setTimeout(() => {
      void maybeAutoBackup()
    }, 8000)
    const timer = window.setInterval(
      () => {
        void maybeAutoBackup()
      },
      30 * 60 * 1000
    )
    return () => {
      window.clearTimeout(startup)
      window.clearInterval(timer)
    }
  }, [])

  useEffect(() => {
    if (!platform.capabilities.tray) return
    platform.setTrayState({
      loggedIn: Boolean(cloudSession),
      syncing: cloudSyncing,
      error: Boolean(cloudError)
    })
  }, [cloudSession, cloudSyncing, cloudError])

  useEffect(() => {
    if (!platform.capabilities.tray) return
    return platform.onTraySyncNow(() => {
      const state = useLibrary.getState()
      if (!state.cloudSession) {
        state.notify('先在「我的」登录云端账号')
        return
      }
      void state.cloudSyncNow({ silent: true })
    })
  }, [])

  useEffect(() => {
    if (!cloudSession) return
    const timer = window.setInterval(() => {
      void useLibrary.getState().maybeAutoSync()
    }, 5 * 60 * 1000)
    return () => window.clearInterval(timer)
  }, [cloudSession])

  // SSE 实时通道：登录后保持连接，其他设备同步/被下线等事件即时到达
  useEffect(() => {
    if (!cloudSession) {
      stopRealtime()
      return
    }
    startRealtime(cloudSession)
    return () => stopRealtime()
  }, [cloudSession?.server, cloudSession?.token, cloudSession?.user.id])

  useEffect(() => {
    let lastRealtimeSync = 0
    return subscribeRealtime((event) => {
      if (event !== 'sync') return
      const state = useLibrary.getState()
      if (!state.cloudSession || state.cloudSyncing) return
      const now = Date.now()
      if (now - lastRealtimeSync < 1500) return
      lastRealtimeSync = now
      void state.cloudSyncNow({ silent: true })
    })
  }, [])

  useEffect(() => {
    if (isMobile) void navigator.storage?.persist?.()
  }, [])

  useEffect(() => {
    if (!isMobile || !autoCollectGallery || loading) return
    const run = (): void => {
      if (document.visibilityState === 'visible') void scanGalleryRef.current()
    }
    const timer = window.setTimeout(run, 600)
    // 前台定时检查：应用开着时每分钟扫一次新图（后台/杀进程后由回到前台时补扫）
    const interval = window.setInterval(run, 60 * 1000)
    return () => {
      window.clearTimeout(timer)
      window.clearInterval(interval)
    }
  }, [autoCollectGallery, loading])

  // 深浅色主题切换时同步 Android 系统状态栏 / 导航栏
  useEffect(() => {
    const apply = (dark: boolean): void => {
      void platform.setSystemBars?.(dark)
    }
    apply(document.documentElement.dataset.theme === 'dark')
    const handler = (event: Event): void => {
      const detail = (event as CustomEvent<{ dark?: boolean }>).detail
      apply(Boolean(detail?.dark))
    }
    window.addEventListener('happyemoji:appearance', handler)
    return () => window.removeEventListener('happyemoji:appearance', handler)
  }, [])

  useEffect(() => {
    if (!isMobile) return
    let disposed = false
    let handle: { remove: () => Promise<void> } | null = null

    void CapacitorApp.addListener('resume', () => {
      if (autoCollectGallery) void scanGalleryRef.current()
      void maybeAutoSync()
    }).then((listener) => {
      if (disposed) void listener.remove()
      else handle = listener
    })

    return () => {
      disposed = true
      if (handle) void handle.remove()
    }
  }, [autoCollectGallery, maybeAutoSync])

  useEffect(() => {
    void platform.getSettings().then((settings) => {
      if (settings) setClipboardHotkey(settings.clipboardHotkey)
    })
  }, [])

  useEffect(() => {
    const enabled = window.localStorage.getItem('happyemoji:clipboard-watch') === '1'
    void platform.setClipboardWatch(enabled)
  }, [])

  useEffect(() => {
    const handleFocus = () => {
      void maybeAutoSync()
      void maybeAutoBackup()
    }
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void maybeAutoSync()
        void maybeAutoBackup()
      }
    }
    window.addEventListener('focus', handleFocus)
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      window.removeEventListener('focus', handleFocus)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [maybeAutoSync])

  useEffect(() => {
    if (!isMobile) return
    let disposed = false
    let handle: { remove: () => Promise<void> } | null = null

    void CapacitorApp.addListener('backButton', () => {
      if (editingId) return
      if (quickPreviewOpen) {
        setQuickPreviewOpen(false)
        return
      }
      if (menu) {
        setMenu(null)
        return
      }
      if (isToolView(view)) {
        setView(pageReturnRef.current)
        return
      }
      if (pickerMode) {
        setPickerMode(null)
        return
      }
      if (newCanvasOpen) {
        setNewCanvasOpen(false)
        return
      }
      if (collectionsOpen) {
        setCollectionsOpen(false)
        return
      }
      if (selectedId) {
        setSelectedId(null)
        return
      }
      if (selectMode) {
        setSelectMode(false)
        setSelectedIds([])
        return
      }
      if (view === 'profile' || view === 'community' || view === 'wiki') {
        switchView('library')
        return
      }
      void CapacitorApp.exitApp()
    }).then((listener) => {
      if (disposed) void listener.remove()
      else handle = listener
    })

    return () => {
      disposed = true
      if (handle) void handle.remove()
    }
  }, [
    editingId,
    quickPreviewOpen,
    menu,
    newCanvasOpen,
    collectionsOpen,
    selectedId,
    selectMode,
    pickerMode,
    view
  ])

  useEffect(() => {
    const clear = () => endNativeAssetDrag()
    window.addEventListener('dragend', clear)
    window.addEventListener('drop', clear)
    return () => {
      window.removeEventListener('dragend', clear)
      window.removeEventListener('drop', clear)
    }
  }, [])

  useEffect(() => {
    const disposeImage = platform.onClipboardImage((image) => {
      if (!editingId) setView('library')
      void importFiles([image])
    })
    const disposeEmpty = platform.onClipboardEmpty(() => {
      notify('剪贴板里没有图片，复制一张再来')
    })

    return () => {
      disposeImage()
      disposeEmpty()
    }
  }, [editingId, importFiles, notify])

  useEffect(() => {
    if (!platform.capabilities.receiveShare) return

    let disposed = false
    const dispose = platform.onSharedImages((images) => {
      if (disposed) return
      setCollectionsOpen(false)
      setMenu(null)
      if (!editingId) setView('library')
      void importFiles(images)
    })

    void platform.takePendingShares().then((images) => {
      if (disposed || images.length === 0) return
      setCollectionsOpen(false)
      setView('library')
      void importFiles(images)
    })

    return () => {
      disposed = true
      dispose()
    }
  }, [editingId, importFiles])

  useEffect(() => {
    const dispose = platform.onLanBackup((backup) => {
      void useLibrary.getState().importLanBackup(backup.data)
    })
    return dispose
  }, [])

  useEffect(() => {
    const dispose = platform.onLanExportRequest((request) => {
      void (async () => {
        try {
          if (request.kind === 'metadata') {
            const result = await applyMetadataPatch(
              request.metadata ?? { assets: [], collections: [] },
              { saveConflicts: true }
            )
            await useLibrary.getState().refreshLibrary()
            if (
              result.updated > 0 ||
              result.collections > 0 ||
              result.deleted > 0 ||
              result.restored > 0 ||
              result.conflicts > 0
            ) {
              const parts: string[] = []
              if (result.updated > 0) parts.push(`${result.updated} 张图片资料`)
              if (result.collections > 0) parts.push(`${result.collections} 个新合集`)
              if (result.deleted > 0) parts.push(`删除 ${result.deleted} 张`)
              if (result.restored > 0) parts.push(`恢复 ${result.restored} 张`)
              if (result.conflicts > 0) {
                parts.push(`发现 ${result.conflicts} 张资料冲突并保留副本`)
              }
              useLibrary.getState().notify(`手机更新了 ${parts.join('、')}`)
            }
            const data = new TextEncoder().encode(JSON.stringify(result))
            await platform.respondLanExport(request.requestId, data)
            return
          }

          const data =
            request.kind === 'manifest'
              ? await createManifest()
              : await createBackup(request.hashes ? new Set(request.hashes) : undefined)
          await platform.respondLanExport(request.requestId, data)
        } catch {
          await platform.respondLanExport(request.requestId, null)
        }
      })()
    })
    return dispose
  }, [])

  useEffect(() => {
    rememberTileSize(tileSize)
  }, [tileSize])

  useEffect(() => {
    rememberGridLayoutMode(gridLayoutMode)
  }, [gridLayoutMode])

  useEffect(() => {
    rememberSort(sort)
  }, [sort])

  useEffect(() => {
    rememberSortDir(sortDir)
  }, [sortDir])

  useEffect(() => {
    setManualDropTarget(null)
  }, [sort, view, selectMode, viewMode, pickerMode])

  useEffect(() => {
    if (!selectMode) selectAnchorRef.current = null
  }, [selectMode])

  useEffect(() => {
    if (!columnMenuOpen) return
    function handlePointerDown(event: Event): void {
      if (columnMenuRef.current?.contains(event.target as Node)) return
      setColumnMenuOpen(false)
    }
    function handleEscape(event: KeyboardEvent): void {
      if (event.key === 'Escape') setColumnMenuOpen(false)
    }
    window.addEventListener('pointerdown', handlePointerDown, true)
    window.addEventListener('keydown', handleEscape)
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true)
      window.removeEventListener('keydown', handleEscape)
    }
  }, [columnMenuOpen])

  useEffect(() => {
    if (!message) return
    const timer = window.setTimeout(clearMessage, 3600)
    return () => window.clearTimeout(timer)
  }, [message, clearMessage])

  useEffect(() => {
    if (!confirmEmptyTrash) return
    const timer = window.setTimeout(() => setConfirmEmptyTrash(false), 3000)
    return () => window.clearTimeout(timer)
  }, [confirmEmptyTrash])

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || editingId) return
      const target = event.target
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement
      ) {
        return
      }
      setSelectedId(null)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [editingId])

  useEffect(() => {
    async function handlePaste(event: ClipboardEvent) {
      if (editingId || isToolView(view)) return
      const droppedFiles = Array.from(event.clipboardData?.files ?? [])
      const itemFiles = Array.from(event.clipboardData?.items ?? [])
        .filter((item) => item.kind === 'file')
        .map((item) => item.getAsFile())
        .filter((file): file is File => file !== null)
      const files = droppedFiles.length > 0 ? droppedFiles : itemFiles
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
  }, [importFiles, editingId, view])

  const all = view === 'library' ? assets : trash
  const isSearching = query.trim().length > 0
  const activeSmart = SMART_VIEWS.find((item) => item.key === smartView) ?? null
  const hasOtherFilter =
    isSearching || favoriteOnly || collectionFilter !== null || tagFilter !== null
  const hasFilter = hasOtherFilter || smartView !== null
  const activeCollection = collections.find((item) => item.id === collectionFilter) ?? null
  const collectionFilterSet = useMemo(() => {
    if (!collectionFilter) return null
    return collectionTreeMode === 'flat'
      ? new Set([collectionFilter])
      : new Set(collectionSubtreeIds(collections, collectionFilter))
  }, [collections, collectionFilter, collectionTreeMode])
  const collectionFilterKey = collectionFilterSet
    ? Array.from(collectionFilterSet).sort().join(',')
    : ''

  const duplicateIdSet = useMemo(() => {
    const ids = new Set<string>()
    for (const group of groupSimilarAssets(assets, DUPLICATE_DISTANCE)) {
      for (const match of group.items) ids.add(match.asset.id)
    }
    return ids
  }, [assets])

  const unusedCollectionAssetIds = useMemo(() => {
    if (collections.length === 0) return new Set<string>()
    const tree = buildCollectionTree(collections)
    const usedCollections = new Set<string>()
    for (const asset of assets) {
      const used = (asset.useCount ?? 0) > 0 || asset.lastUsedAt !== undefined
      if (!used) continue
      for (const collectionId of asset.collectionIds ?? []) {
        let current: string | null = collectionId
        while (current && !usedCollections.has(current)) {
          usedCollections.add(current)
          current = tree.parentById.get(current) ?? null
        }
      }
    }
    const unusedCollectionIds = new Set(
      collections
        .filter((collection) => !usedCollections.has(collection.id))
        .map((collection) => collection.id)
    )
    const ids = new Set<string>()
    for (const asset of assets) {
      if ((asset.collectionIds ?? []).some((id) => unusedCollectionIds.has(id))) {
        ids.add(asset.id)
      }
    }
    return ids
  }, [assets, collections])

  const smartCounts = useMemo(() => {
    const counts: Record<SmartView, number> = {
      recent: 0,
      unused: 0,
      untagged: 0,
      duplicate: duplicateIdSet.size,
      unusedCollections: unusedCollectionAssetIds.size
    }
    for (const asset of assets) {
      const used = (asset.useCount ?? 0) > 0 || asset.lastUsedAt !== undefined
      if (used) counts.recent += 1
      else counts.unused += 1
      if ((asset.tags ?? []).length === 0) counts.untagged += 1
    }
    return counts
  }, [assets, duplicateIdSet, unusedCollectionAssetIds])

  const libraryTags = useMemo(() => {
    const counts = new Map<string, number>()
    for (const asset of assets) {
      for (const tag of asset.tags ?? []) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1)
      }
    }
    return Array.from(counts, ([tag, count]) => ({ tag, count })).sort(
      (a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-Hans-CN')
    )
  }, [assets])

  useEffect(() => {
    if (!selectMode || !platform.capabilities.dragOut) return
    for (const id of selectedIds) {
      const asset = assets.find((item) => item.id === id)
      if (asset) void prepareDragPayload(asset)
    }
  }, [selectMode, selectedIds, assets])

  const filtered = useMemo(() => {
    const parsed = parseSearchQuery(query)
    const items = all.filter((asset) => {
      if (view === 'library' && favoriteOnly && !asset.favorite) return false
      if (
        view === 'library' &&
        tagFilter &&
        !(asset.tags ?? []).includes(tagFilter)
      ) {
        return false
      }
      if (
        view === 'library' &&
        collectionFilterSet &&
        !(asset.collectionIds ?? []).some((id) => collectionFilterSet.has(id))
      ) {
        return false
      }
      if (
        view === 'library' &&
        smartView === 'recent' &&
        (asset.useCount ?? 0) === 0 &&
        asset.lastUsedAt === undefined
      ) {
        return false
      }
      if (
        view === 'library' &&
        smartView === 'unused' &&
        ((asset.useCount ?? 0) > 0 || asset.lastUsedAt !== undefined)
      ) {
        return false
      }
      if (view === 'library' && smartView === 'untagged' && (asset.tags ?? []).length > 0) {
        return false
      }
      if (view === 'library' && smartView === 'duplicate' && !duplicateIdSet.has(asset.id)) {
        return false
      }
      if (
        view === 'library' &&
        smartView === 'unusedCollections' &&
        !unusedCollectionAssetIds.has(asset.id)
      ) {
        return false
      }
      if (!matchesSearchFilters(asset, parsed.filters)) return false
      return matchesSearchTokens(asset, parsed.tokens)
    })

    return sortAssets(items, sort, sortDir)
  }, [
    all,
    view,
    favoriteOnly,
    collectionFilterSet,
    tagFilter,
    smartView,
    duplicateIdSet,
    unusedCollectionAssetIds,
    query,
    sort,
    sortDir
  ])

  const gridResetKey = `${view}|${query.trim().toLowerCase()}|${favoriteOnly}|${
    collectionFilter ?? ''
  }:${collectionFilterKey}|${tagFilter ?? ''}|${smartView ?? ''}|${sort}|${sortDir}`

  const selected = useMemo(
    () => all.find((asset) => asset.id === selectedId) ?? null,
    [all, selectedId]
  )
  const selectedIndex = selectedId
    ? filtered.findIndex((asset) => asset.id === selectedId)
    : -1
  const hasPrevAsset = selectedIndex > 0
  const hasNextAsset = selectedIndex >= 0 && selectedIndex < filtered.length - 1

  useEffect(() => {
    if (quickPreviewOpen && !selected) setQuickPreviewOpen(false)
  }, [quickPreviewOpen, selected])

  useEffect(() => {
    if (!confirmTagDelete) return
    const timer = window.setTimeout(() => setConfirmTagDelete(null), 3000)
    return () => window.clearTimeout(timer)
  }, [confirmTagDelete])

  useEffect(() => {
    function isEditable(target: EventTarget | null): boolean {
      return (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      )
    }

    function handleKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        searchRef.current?.focus()
        searchRef.current?.select()
        return
      }

      if (quickPreviewOpen) {
        if (isEditable(event.target)) return
        if (event.key === 'Escape' || event.key === ' ' || event.code === 'Space') {
          event.preventDefault()
          setQuickPreviewOpen(false)
          return
        }
        if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
          event.preventDefault()
          selectAdjacent(-1)
          return
        }
        if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
          event.preventDefault()
          selectAdjacent(1)
          return
        }
        return
      }

      if (editingId || isToolView(view) || menu) return

      if (event.key === 'Escape') {
        if (isEditable(event.target)) return
        if (pickerMode) {
          event.preventDefault()
          setPickerMode(null)
          return
        }
        if (selectMode) {
          event.preventDefault()
          setSelectMode(false)
          setSelectedIds([])
          return
        }
        if (selectedId) {
          event.preventDefault()
          setSelectedId(null)
        }
        return
      }

      if (
        (event.key === ' ' || event.code === 'Space') &&
        !isEditable(event.target) &&
        (view === 'library' || view === 'trash') &&
        !selectMode &&
        !pickerMode &&
        filtered.length > 0
      ) {
        const targetEl = event.target instanceof HTMLElement ? event.target : null
        const insideCard = Boolean(targetEl?.closest('.card, .list-row'))
        const onControl = Boolean(
          targetEl?.closest('button, a, input, textarea, select, [contenteditable="true"]')
        )
        if (!insideCard && onControl) return
        event.preventDefault()
        if (!selectedId) setSelectedId(filtered[0].id)
        setQuickPreviewOpen(true)
        return
      }

      if (isEditable(event.target) || selectMode || filtered.length === 0) return
      const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter', 'Delete']
      if (!keys.includes(event.key)) return

      event.preventDefault()

      if (event.key === 'Enter') {
        if (selectedId) handleEdit(selectedId)
        else selectAdjacent(1)
        return
      }

      if (event.key === 'Delete') {
        if (view === 'library' && selectedId) handleDelete(selectedId)
        return
      }

      const step =
        viewMode === 'list'
          ? event.key === 'ArrowLeft' || event.key === 'ArrowUp'
            ? -1
            : 1
          : event.key === 'ArrowLeft'
            ? -1
            : event.key === 'ArrowRight'
              ? 1
              : event.key === 'ArrowUp'
                ? -(gridColumns || 1)
                : gridColumns || 1
      selectAdjacent(step)
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [
    filtered,
    selectedId,
    view,
    editingId,
    menu,
    selectMode,
    pickerMode,
    gridColumns,
    viewMode,
    quickPreviewOpen
  ])

  const menuAsset = menu
    ? all.find((asset) => asset.id === menu.assetId) ?? null
    : null

  const editingAsset = useMemo(
    () => assets.find((asset) => asset.id === editingId) ?? null,
    [assets, editingId]
  )
  const pixelEditingAsset = useMemo(
    () => assets.find((asset) => asset.id === pixelEditingId) ?? null,
    [assets, pixelEditingId]
  )

  const selectedAssets = useMemo(
    () => assets.filter((asset) => selectedIds.includes(asset.id)),
    [assets, selectedIds]
  )
  const allSelectedFavorite =
    selectedAssets.length > 0 && selectedAssets.every((asset) => asset.favorite)

  function selectAdjacent(delta: number): void {
    if (filtered.length === 0) return
    const index = filtered.findIndex((asset) => asset.id === selectedId)
    if (index < 0) {
      setSelectedId(filtered[delta < 0 ? filtered.length - 1 : 0].id)
      return
    }
    const next = Math.min(filtered.length - 1, Math.max(0, index + delta))
    setSelectedId(filtered[next].id)
  }

  async function saveTagRename(oldTag: string): Promise<void> {
    const next = tagEditValue.trim()
    if (!next || next === oldTag) {
      setEditingTag(null)
      return
    }
    if (libraryTags.some((item) => item.tag === next)) {
      notify('已经有同名标签了，换个名字')
      return
    }
    await renameTag(oldTag, next)
    if (tagFilter === oldTag) setTagFilter(next)
    setEditingTag(null)
  }

  async function removeTagGlobally(tag: string): Promise<void> {
    await deleteTag(tag)
    if (tagFilter === tag) setTagFilter(null)
    if (editingTag === tag) setEditingTag(null)
    setConfirmTagDelete(null)
  }

  function openPage(next: ToolView): void {
    if (!isToolView(view)) {
      pageReturnRef.current = view as 'library' | 'trash' | 'profile' | 'community' | 'wiki'
    }
    setSwapSourceId(null)
    setPickerMode(null)
    // 普通打开 AI 工坊不带参考图；快捷入口会紧接着把 ids 设进来
    if (next === 'ai') setAiInitialRefIds(null)
    setView(next)
  }

  // 图库快捷入口：把 1–2 张图库图片作为参考图送进 AI 工坊的「参考图改图」
  function sendToAiStudio(ids: string[]): void {
    const list = Array.from(new Set(ids.filter(Boolean))).slice(0, 2)
    if (list.length === 0) return
    openPage('ai')
    setAiInitialRefIds(list)
    setMenu(null)
  }

  function closePage(): void {
    setView(pageReturnRef.current)
  }

  function switchView(next: 'library' | 'trash' | 'profile' | 'community' | 'wiki') {
    setSwapSourceId(null)
    setPickerMode(null)
    setView(next)
    setSelectedId(null)
    setCollectionFilter(null)
    setSmartView(null)
    setTagFilter(null)
    setTagManageMode(false)
    setSelectMode(false)
    setSelectedIds([])
    if (next === 'trash') setFavoriteOnly(false)
    if (next !== 'wiki') setWikiLaunch(null)
  }

  function openWiki(params: { query?: string; entryId?: string; tag?: string } = {}): void {
    switchView('wiki')
    setWikiLaunch({ ...params, nonce: Date.now() })
  }

  function selectCollection(id: string | null) {
    setSwapSourceId(null)
    setPickerMode(null)
    setView('library')
    setSelectedId(null)
    setCollectionFilter(id)
    setSmartView(null)
    setQuery('')
    setFavoriteOnly(false)
    setTagFilter(null)
    setTagManageMode(false)
    setSelectMode(false)
    setSelectedIds([])
  }

  function selectSmartView(key: SmartView): void {
    const next = smartView === key ? null : key
    setSwapSourceId(null)
    setPickerMode(null)
    setView('library')
    setSelectedId(null)
    setSmartView(next)
    setCollectionFilter(null)
    setQuery('')
    setFavoriteOnly(false)
    setTagFilter(null)
    setTagManageMode(false)
    setSelectMode(false)
    setSelectedIds([])
    if (next === 'recent') {
      setSort('used')
      setSortDir(defaultSortDir('used'))
    }
    if (next === 'duplicate') void useLibrary.getState().ensurePhashes()
  }

  function toggleListColumn(key: ListColumnKey): void {
    const next = hiddenListColumns.includes(key)
      ? hiddenListColumns.filter((item) => item !== key)
      : [...hiddenListColumns, key]
    setHiddenListColumns(next)
    saveHiddenListColumns(next)
  }

  function handleListSort(key: SortKey): void {
    setSwapSourceId(null)
    setManualDropTarget(null)
    if (key === 'newest') {
      if (sort === 'newest' || sort === 'oldest') {
        const next: SortKey = sort === 'newest' ? 'oldest' : 'newest'
        setSort(next)
        setSortDir(defaultSortDir(next))
      } else {
        setSort('newest')
        setSortDir('desc')
      }
      return
    }
    if (sort === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
      return
    }
    setSort(key)
    setSortDir(defaultSortDir(key))
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }

  function autoScrollForManualDrag(clientY: number): void {
    const viewport = document.querySelector<HTMLElement>('.grid-viewport, .list-viewport')
    if (!viewport) return
    const rect = viewport.getBoundingClientRect()
    const edge = 56
    if (clientY < rect.top + edge) {
      viewport.scrollTop -= 22
    } else if (clientY > rect.bottom - edge) {
      viewport.scrollTop += 22
    }
  }

  function handleDragOver(event: DragEvent<HTMLElement>) {
    if (editingId || isToolView(view)) return
    if (hasManualOrderDrag(event.dataTransfer)) {
      autoScrollForManualDrag(event.clientY)
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
      setDragging(false)
      return
    }
    if (hasFrameDrag(event.dataTransfer)) {
      event.preventDefault()
      setDragging(false)
      return
    }
    if (hasDraggableAsset(event.dataTransfer)) {
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
      setDragging(false)
      return
    }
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
    if (editingId || isToolView(view)) return
    if (hasFrameDrag(event.dataTransfer)) {
      event.preventDefault()
      setDragging(false)
      return
    }
    if (hasDraggableAsset(event.dataTransfer)) {
      event.preventDefault()
      setDragging(false)
      return
    }
    event.preventDefault()
    setDragging(false)

    const dropped = Array.from(event.dataTransfer.files)
    const itemFiles = Array.from(event.dataTransfer.items)
      .filter((item) => item.kind === 'file')
      .map((item) => item.getAsFile())
      .filter((file): file is File => file !== null)
    const files = dropped.length > 0 ? dropped : itemFiles

    if (files.length > 0) {
      setView('library')
      const picked = await Promise.all(
        files.map(async (file) => ({
          name: file.name || `图片-${Date.now()}.png`,
          data: new Uint8Array(await file.arrayBuffer())
        }))
      )
      await importFiles(picked)
      return
    }

    const html = event.dataTransfer.getData('text/html')
    const match = html.match(/<img[^>]+src=["']([^"']+)["']/i)
    const src = match?.[1]
    if (src && src.startsWith('data:image/')) {
      const blob = await (await fetch(src)).blob()
      const mime = blob.type
      if (
        mime === 'image/png' ||
        mime === 'image/jpeg' ||
        mime === 'image/gif' ||
        mime === 'image/webp'
      ) {
        const ext =
          mime === 'image/gif'
            ? 'gif'
            : mime === 'image/jpeg'
              ? 'jpg'
              : mime === 'image/webp'
                ? 'webp'
                : 'png'
        setView('library')
        await importFiles([
          {
            name: `拖拽图片-${Date.now()}.${ext}`,
            data: new Uint8Array(await blob.arrayBuffer())
          }
        ])
        return
      }
    }

    console.info('[HappyEmoji] 拖拽没有可导入的图片', Array.from(event.dataTransfer.types))
    notify('没有读到图片；微信表情包是私有格式，可截图后 Ctrl+V，或右键另存为图片再导入')
  }

  async function importClipboard(): Promise<void> {
    if (!platform.capabilities.clipboardImage) {
      notify('当前环境不支持读取剪贴板')
      return
    }

    const image = await platform.readClipboardImage()
    if (!image) {
      notify('剪贴板里没有图片，复制一张再来')
      return
    }

    if (!editingId) setView('library')
    await importFiles([image])
  }

  function handleDelete(id: string) {
    setSelectedId(null)
    void trashAsset(id)
  }

  function handleRestore(id: string) {
    setSelectedId(null)
    void restoreAsset(id)
  }

  function handleEdit(id: string) {
    const asset = assets.find((item) => item.id === id)
    if (!asset) return
    setEditorInitialText('')
    setEditingId(id)
  }

  // AI 换字：带着新文字打开编辑器（预置一段文字图层）
  function handleEditWithText(id: string, text: string) {
    setEditorInitialText(text)
    setEditingId(id)
  }

  function handlePixelEdit(id: string, quick = false, animated = false) {
    const asset = assets.find((item) => item.id === id)
    if (!asset || platform.runtime === 'android') return
    if (asset.type === 'animated' && !animated) return
    if (asset.type !== 'animated' && animated) return
    setPixelQuick(quick)
    setPixelAnimated(animated)
    setPixelEditingId(id)
  }

  function openPixelPicker(): void {
    const staticCount = assets.filter((asset) => asset.type !== 'animated').length
    if (staticCount === 0) {
      notify(
        assets.length > 0
          ? '当前图库只有动图，请在详情页点「像素化」逐帧处理'
          : '图库还是空的，先导入一张图片再来像素工坊'
      )
      return
    }
    setView('library')
    setSelectedId(null)
    setSwapSourceId(null)
    setSelectMode(false)
    setSelectedIds([])
    setPickerMode('pixel')
  }

  function enterToolbox(): void {
    setView('library')
    setSelectedId(null)
    setSwapSourceId(null)
    setPickerMode(null)
    setSelectMode(true)
    setSelectedIds([])
  }

  function startPaneResize(kind: 'sidebar' | 'detail', event: PointerEvent<HTMLDivElement>): void {
    if (isMobile) return
    event.preventDefault()
    const startX = event.clientX
    const startSidebar = sidebarWidth
    const startDetail = detailWidth
    let nextWidth = kind === 'sidebar' ? startSidebar : startDetail
    const onMove = (moveEvent: WindowEventMap['pointermove']): void => {
      if (kind === 'sidebar') {
        const maxByWindow = Math.max(
          SIDEBAR_MIN,
          window.innerWidth - MAIN_MIN_WIDTH - detailWidth
        )
        nextWidth = clampPaneWidth(
          startSidebar + (moveEvent.clientX - startX),
          SIDEBAR_MIN,
          Math.min(SIDEBAR_MAX, maxByWindow)
        )
        setSidebarWidth(nextWidth)
      } else {
        const maxByWindow = Math.max(
          DETAIL_MIN,
          window.innerWidth - MAIN_MIN_WIDTH - sidebarWidth
        )
        nextWidth = clampPaneWidth(
          startDetail - (moveEvent.clientX - startX),
          DETAIL_MIN,
          Math.min(DETAIL_MAX, maxByWindow)
        )
        setDetailWidth(nextWidth)
      }
    }
    const onUp = (): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      document.body.classList.remove('resizing')
      savePaneWidth(kind, nextWidth)
    }
    document.body.classList.add('resizing')
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  function resetPaneWidth(kind: 'sidebar' | 'detail'): void {
    if (kind === 'sidebar') {
      setSidebarWidth(SIDEBAR_DEFAULT)
      savePaneWidth('sidebar', SIDEBAR_DEFAULT)
    } else {
      setDetailWidth(DETAIL_DEFAULT)
      savePaneWidth('detail', DETAIL_DEFAULT)
    }
  }

  function trimDragCache(): void {
    const cache = dragCacheRef.current
    while (cache.size > 80) {
      const oldest = cache.keys().next().value
      if (oldest === undefined) break
      cache.delete(oldest)
    }
  }

  async function prepareDragPayload(asset: Asset): Promise<SendPayload | null> {
    const cached = dragCacheRef.current.get(asset.id)?.payload
    if (cached) return cached
    if (dragPreparingRef.current.has(asset.id)) return null

    dragPreparingRef.current.add(asset.id)
    try {
      const [payload, icon] = await Promise.all([
        payloadFromAsset(asset),
        dragIconFromAsset(asset).catch(() => undefined)
      ])
      dragCacheRef.current.set(asset.id, {
        ...dragCacheRef.current.get(asset.id),
        payload,
        ...(icon ? { icon } : {})
      })
      trimDragCache()
      return payload
    } catch {
      return null
    } finally {
      dragPreparingRef.current.delete(asset.id)
    }
  }

  async function prepareDragFile(asset: Asset): Promise<void> {
    if (!platform.capabilities.dragOut) return
    if (dragCacheRef.current.get(asset.id)?.path) return
    const payload = await prepareDragPayload(asset)
    if (!payload) return

    try {
      const path = await platform.prepareDrag(
        payload.data,
        payload.fileName,
        payload.mime
      )
      if (path) {
        dragCacheRef.current.set(asset.id, {
          ...dragCacheRef.current.get(asset.id),
          path
        })
      }
    } catch {
      // 准备失败时仍可使用内部的拖拽整理
    }
  }

  function dragPathsFor(
    ids: string[]
  ): { paths: string[]; icon?: string } | null {
    const paths: string[] = []
    for (const id of ids) {
      const entry = dragCacheRef.current.get(id)
      if (entry?.path) {
        paths.push(entry.path)
        continue
      }
      if (entry?.payload) {
        const path = platform.prepareDragSync?.(
          entry.payload.data,
          entry.payload.fileName,
          entry.payload.mime
        )
        if (path) {
          dragCacheRef.current.set(id, { ...entry, path })
          paths.push(path)
          continue
        }
      }
      return null
    }
    if (paths.length !== ids.length) return null
    return { paths, icon: dragCacheRef.current.get(ids[0])?.icon }
  }

  function handleCardPointerEnter(id: string): void {
    if (!platform.capabilities.dragOut) return
    const asset = all.find((item) => item.id === id)
    if (asset) void prepareDragPayload(asset)
  }

  function handleCardPointerDown(
    event: PointerEvent<HTMLButtonElement>,
    id: string
  ): void {
    if (event.button !== 0 || !platform.capabilities.dragOut) return
    const ids = selectMode && selectedIds.includes(id) ? selectedIds : [id]
    for (const targetId of ids) {
      const asset = all.find((item) => item.id === targetId)
      if (asset) void prepareDragPayload(asset)
    }
  }

  async function handleManualSwap(id: string): Promise<void> {
    const asset = assets.find((item) => item.id === id)
    if (!asset) return
    if (!swapSourceId) {
      if (sort !== 'manual') {
        const nextOrder = sortAssets(assets, sort, sortDir).map((item) => item.id)
        await saveManualOrder(nextOrder)
        setSort('manual')
        rememberSort('manual')
      }
      setSelectedId(null)
      setSwapSourceId(id)
      notify(`已标记「${asset.name}」，再 Shift + 点击另一张图片交换顺序`)
      return
    }
    if (swapSourceId === id) {
      setSwapSourceId(null)
      notify('已取消交换')
      return
    }
    const sourceAsset = assets.find((item) => item.id === swapSourceId)
    if (sort === 'manual') {
      await swapManualAssets(swapSourceId, id)
    } else {
      const baseOrder = sortAssets(assets, sort, sortDir).map((item) => item.id)
      const nextOrder = swapManualOrderList(baseOrder, swapSourceId, id)
      await saveManualOrder(nextOrder)
      setSort('manual')
      rememberSort('manual')
    }
    setSwapSourceId(null)
    notify(`已交换「${sourceAsset?.name ?? '图片'}」与「${asset.name}」的顺序`)
  }

  function changeViewMode(next: LibraryViewMode): void {
    setViewMode(next)
    saveLibraryViewMode(next)
    setSwapSourceId(null)
    setManualDropTarget(null)
    setColumnMenuOpen(false)
  }

  function applyDensityPreset(preset: 'xl' | 'sm' | 'tile'): void {
    if (preset === 'tile') {
      setGridLayoutMode((prev) => (prev === 'tiles' ? 'icons' : 'tiles'))
      return
    }
    setGridLayoutMode('icons')
    setTileSize(preset === 'xl' ? TILE_PRESET_XL : TILE_PRESET_SM)
  }

  async function insertManualOrder(
    sourceId: string,
    targetId: string,
    side: 'before' | 'after'
  ): Promise<void> {
    if (!sourceId || sourceId === targetId) return
    const sourceAsset = assets.find((item) => item.id === sourceId)
    const targetAsset = assets.find((item) => item.id === targetId)
    if (!sourceAsset || !targetAsset) return
    if (sort === 'manual') {
      await moveManualAsset(sourceId, targetId, side)
    } else {
      const baseOrder = sortAssets(assets, sort, sortDir).map((item) => item.id)
      const nextOrder = insertManualOrderList(baseOrder, sourceId, targetId, side)
      await saveManualOrder(nextOrder)
      setSort('manual')
      rememberSort('manual')
    }
    setSwapSourceId(null)
    notify(
      `已将「${sourceAsset.name}」插入到「${targetAsset.name}」${
        side === 'before' ? '前面' : '后面'
      }`
    )
  }

  function handleManualDragOverCard(
    event: DragEvent<HTMLButtonElement>,
    id: string,
    side: 'before' | 'after'
  ): void {
    if (!manualDropEnabled || !hasManualOrderDrag(event.dataTransfer)) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'move'
    autoScrollForManualDrag(event.clientY)
    setManualDropTarget((prev) =>
      prev && prev.id === id && prev.side === side ? prev : { id, side }
    )
  }

  function handleManualDropCard(
    event: DragEvent<HTMLButtonElement>,
    id: string,
    side: 'before' | 'after'
  ): void {
    if (!manualDropEnabled || !hasManualOrderDrag(event.dataTransfer)) return
    event.preventDefault()
    event.stopPropagation()
    const sourceId = event.dataTransfer.getData(MANUAL_ORDER_DRAG_TYPE)
    setManualDropTarget(null)
    void insertManualOrder(sourceId, id, side)
  }

  function handleManualDragEnd(): void {
    setManualDropTarget(null)
  }

  function handleCardDoubleClick(id: string): void {
    if (view !== 'library' || selectMode || pickerMode) return
    handleEdit(id)
  }

  function handleCardSelect(id: string, event: MouseEvent<HTMLButtonElement>): void {
    if (pickerMode === 'pixel' && view === 'library' && !selectMode) {
      const asset = assets.find((item) => item.id === id)
      if (!asset) return
      if (asset.type === 'animated') {
        notify('动图请在详情页点「像素化」逐帧处理')
        return
      }
      setPickerMode(null)
      handlePixelEdit(id)
      return
    }
    if (event.shiftKey && !selectMode && view === 'library') {
      event.preventDefault()
      void handleManualSwap(id)
      return
    }
    if (selectMode) {
      const anchor = selectAnchorRef.current
      if (event.shiftKey && anchor && anchor !== id) {
        const from = filtered.findIndex((item) => item.id === anchor)
        const to = filtered.findIndex((item) => item.id === id)
        if (from >= 0 && to >= 0) {
          const [start, end] = from <= to ? [from, to] : [to, from]
          const rangeIds = filtered.slice(start, end + 1).map((item) => item.id)
          setSelectedIds((prev) => Array.from(new Set([...prev, ...rangeIds])))
          return
        }
      }
      selectAnchorRef.current = id
      toggleSelect(id)
    } else {
      if (swapSourceId) setSwapSourceId(null)
      setSelectedId(id)
    }
  }

  function handleCardDragStart(
    event: DragEvent<HTMLButtonElement>,
    id: string
  ): void {
    const asset = all.find((item) => item.id === id)
    if (!asset) return

    const ids = selectMode && selectedIds.includes(id) ? selectedIds : [id]

    // Alt + 拖动：内部插入排序（其他排序下松手会自动切到手动排序）。
    if (event.altKey && manualDropEnabled) {
      event.dataTransfer.setData(ASSET_DRAG_TYPE, JSON.stringify(ids))
      event.dataTransfer.setData(MANUAL_ORDER_DRAG_TYPE, id)
      event.dataTransfer.effectAllowed = 'move'
      setSwapSourceId(null)
      setManualDropTarget(null)
      return
    }

    // Shift + 拖动：只做内部整理（合集 / 回收站），不走系统拖出。
    if (event.shiftKey) {
      event.dataTransfer.setData(ASSET_DRAG_TYPE, JSON.stringify(ids))
      event.dataTransfer.effectAllowed = 'move'
      return
    }

    if (!platform.capabilities.dragOut) {
      event.preventDefault()
      return
    }

    // 普通左键拖动：始终发送到其他应用。
    const drag = dragPathsFor(ids)
    if (drag) {
      event.preventDefault()
      beginNativeAssetDrag(ids)
      platform.startDrag(drag.paths, drag.icon)
      return
    }

    // 文件还没准备好时先退回内部整理，避免这次拖拽直接失效。
    event.dataTransfer.setData(ASSET_DRAG_TYPE, JSON.stringify(ids))
    event.dataTransfer.effectAllowed = 'move'
    notify('图片准备中，这次可先拖到合集或回收站；稍后再拖即可发送到其他应用')
    for (const targetId of ids) {
      const target = all.find((item) => item.id === targetId)
      if (target) void prepareDragFile(target)
    }
  }

  function handleCardContextMenu(
    event: MouseEvent<HTMLButtonElement>,
    id: string
  ): void {
    event.preventDefault()
    const asset = all.find((item) => item.id === id)
    if (!asset) return

    if (!isMobile) setSelectedId(id)
    const width = 200
    const height = 300
    setMenu({
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - width - 8)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - height - 8)),
      assetId: id,
      inTrash: view === 'trash'
    })
  }

  function handleSaved(id: string) {
    setEditingId(null)
    setEditorInitialText('')
    setView('library')
    setSelectedId(id)
    setQuery('')
    setFavoriteOnly(false)
    setTagFilter(null)
    setCollectionFilter(null)
    setSmartView(null)
  }

  async function scanRecentGallery(manual = false): Promise<void> {
    if (!platform.capabilities.galleryScan) return
    if (useLibrary.getState().importing) {
      if (manual) notify('正在导入，稍后再扫描')
      return
    }

    const access = await platform.galleryAccess()
    if (!access.granted) {
      if (manual) notify('还没有相册权限，先在设置里授权')
      return
    }

    const since = readGalleryScanAt()
    if (!since) {
      saveGalleryScanAt(Math.floor(Date.now() / 1000))
      return
    }

    const entries = await platform.listRecentGallery(since, galleryScope)
    if (entries.length === 0) {
      if (manual) notify('没有发现新的相册图片')
      return
    }

    const images: PickedImage[] = []
    let latest = since
    for (const entry of entries.slice(0, 20)) {
      const image = await platform.readGalleryImage(entry.id, entry.name)
      if (!image) continue
      images.push(image)
      latest = Math.max(latest, entry.dateAdded)
    }

    if (images.length === 0) {
      if (manual) notify('读取相册图片失败，请检查权限')
      return
    }

    setView('library')
    await importFiles(images)
    saveGalleryScanAt(latest + 1)
  }

  scanGalleryRef.current = () => scanRecentGallery(false)

  function handleAutoCollectChange(value: boolean): void {
    setAutoCollectGallery(value)
    saveAutoCollectGallery(value)
    if (value) saveGalleryScanAt(Math.floor(Date.now() / 1000))
  }

  function handleGalleryScopeChange(value: GalleryScope): void {
    setGalleryScope(value)
    saveGalleryScope(value)
  }

  const showDetail = (view === 'library' || view === 'trash') && Boolean(selected)

  return (
    <div
      className="app"
      data-runtime={platform.runtime}
      data-mobile={isMobile ? 'true' : 'false'}
      data-electron-titlebar={platform.runtime === 'desktop' ? 'true' : 'false'}
      data-profile={
        view === 'profile' || view === 'community' || view === 'wiki' ? 'true' : 'false'
      }
      data-detail={showDetail ? 'true' : 'false'}
      style={
        {
          '--sidebar-w': `${sidebarWidth}px`,
          '--detail-w': `${detailWidth}px`
        } as CSSProperties
      }
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {platform.runtime === 'desktop' && <WindowTitleBar />}
      {!isMobile && (
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">H</span>
          <span className="brand-text">
            <strong>HappyEmoji</strong>
            <small>私人表情包库</small>
          </span>
        </div>

        <div className="nav-scroll">
          <nav className="nav">
            <span className="nav-section-label">图库</span>
            <button
              className={`nav-item ${view === 'library' && !smartView ? 'active' : ''}`}
              type="button"
              onClick={() => switchView('library')}
            >
              <ImageIcon size={16} />
              图库
              <span className="nav-count">{assets.length}</span>
            </button>
            <div className="smart-views" role="group" aria-label="智能视图">
              {SMART_VIEWS.map((option) => (
                <button
                  key={option.key}
                  className={`smart-view-chip ${
                    view === 'library' && smartView === option.key ? 'active' : ''
                  }`}
                  type="button"
                  onClick={() => selectSmartView(option.key)}
                  title={`${option.hint} · ${smartCounts[option.key]} 张`}
                  aria-pressed={view === 'library' && smartView === option.key}
                >
                  {option.label}
                  <span className="smart-view-count">{smartCounts[option.key]}</span>
                </button>
              ))}
            </div>
            <SidebarCollections
              activeId={collectionFilter}
              onSelect={selectCollection}
              dropEnabled={view === 'library'}
              treeMode={collectionTreeMode}
            />
            <button
              className={`nav-item ${view === 'trash' ? 'active' : ''} ${
                trashDragOver && view === 'library' ? 'drag-over' : ''
              }`}
              type="button"
              onClick={() => switchView('trash')}
              onDragOver={(event) => {
                if (view !== 'library' || !hasAssetDrag(event.dataTransfer)) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                setTrashDragOver(true)
              }}
              onDragLeave={() => setTrashDragOver(false)}
              onDrop={(event) => {
                const ids = readAssetDragIds(event.dataTransfer)
                setTrashDragOver(false)
                if (view !== 'library' || ids.length === 0) return
                event.preventDefault()
                if (selectMode) {
                  setSelectMode(false)
                  setSelectedIds([])
                }
                void batchTrash(ids)
              }}
            >
              <Trash2 size={16} />
              回收站
              <span className="nav-count">{trash.length}</span>
            </button>

            <span className="nav-section-label">创作</span>
            <button
              className={`nav-item ${view === 'ai' ? 'active' : ''}`}
              type="button"
              onClick={() => openPage('ai')}
              title="AI 表情工坊：文生表情与参考图改图"
            >
              <Sparkles size={16} />
              AI 工坊
            </button>
            <button
              className={`nav-item ${pickerMode === 'pixel' || pixelEditingId ? 'active' : ''}`}
              type="button"
              onClick={openPixelPicker}
              title="在图库里选一张静态表情进入像素工坊"
            >
              <Grid3X3 size={16} />
              像素工坊
            </button>
            <button
              className={`nav-item ${view === 'library' && selectMode ? 'active' : ''}`}
              type="button"
              onClick={enterToolbox}
              title="进入图库多选模式，选好图片后使用拼图、套图、动图与批量处理"
            >
              <LayoutGrid size={16} />
              批量工具
            </button>
            <button
              className={`nav-item ${newCanvasOpen ? 'active' : ''}`}
              type="button"
              onClick={() => {
                setView('library')
                setNewCanvasOpen(true)
              }}
            >
              <FilePlus2 size={16} />
              新建空白
            </button>
            <button
              className={`nav-item ${view === 'emoji' ? 'active' : ''}`}
              type="button"
              onClick={() => openPage('emoji')}
              title="把 Twemoji 表情转成 PNG 贴纸，自动打 Emoji 标签入库"
            >
              <Sticker size={16} />
              Emoji 贴纸
            </button>
            <button
              className={`nav-item ${view === 'video-gif' ? 'active' : ''}`}
              type="button"
              onClick={() => openPage('video-gif')}
            >
              <Film size={16} />
              视频转 GIF
            </button>

            <span className="nav-section-label">工具</span>
            <button
              className={`nav-item ${view === 'health' ? 'active' : ''}`}
              type="button"
              onClick={() => openPage('health')}
            >
              <Activity size={16} />
              表情包体检
            </button>
            <button
              className={`nav-item ${view === 'similar' ? 'active' : ''}`}
              type="button"
              onClick={() => openPage('similar')}
            >
              <Search size={16} />
              找相似
            </button>

            <span className="nav-section-label">其他</span>
            <button
              className={`nav-item ${view === 'wiki' ? 'active' : ''}`}
              type="button"
              onClick={() => openWiki()}
              title="梗百科：协作共建的表情包梗词典"
            >
              <BookOpen size={16} />
              梗百科
            </button>
            <button
              className={`nav-item ${view === 'community' ? 'active' : ''}`}
              type="button"
              onClick={() => switchView('community')}
            >
              <Compass size={16} />
              社区
            </button>
            <button
              className={`nav-item ${view === 'profile' ? 'active' : ''}`}
              type="button"
              onClick={() => switchView('profile')}
            >
              <CircleUserRound size={16} />
              我的
            </button>
          </nav>
        </div>

        <div className="sidebar-foot">
          <button
            className={`nav-item ${view === 'help' ? 'active' : ''}`}
            type="button"
            onClick={() => openPage('help')}
            title="使用说明、快捷键与常见问题"
          >
            <CircleHelp size={16} />
            使用说明
          </button>
          <button
            className={`nav-item ${view === 'settings' ? 'active' : ''}`}
            type="button"
            onClick={() => openPage('settings')}
          >
            <Settings size={16} />
            设置
          </button>
          <span className="version">v0.0.1 · {platform.label}</span>
        </div>
      </aside>
      )}

      {!isMobile && (
        <div
          className="pane-resizer pane-resizer-sidebar"
          role="separator"
          aria-orientation="vertical"
          title="拖动调整侧边栏宽度，双击恢复默认"
          onPointerDown={(event) => startPaneResize('sidebar', event)}
          onDoubleClick={() => resetPaneWidth('sidebar')}
        />
      )}

      {isMobile && (
        <nav className="mobile-nav">
          <button
            className={view === 'library' && !collectionsOpen ? 'active' : ''}
            type="button"
            onClick={() => {
              setCollectionsOpen(false)
              switchView('library')
            }}
          >
            <ImageIcon size={18} />
            <span>图库</span>
          </button>
          <button
            className={collectionsOpen || collectionFilter ? 'active' : ''}
            type="button"
            onClick={() => setCollectionsOpen(true)}
          >
            <Layers size={18} />
            <span>合集</span>
          </button>
          <button
            className={view === 'trash' && !collectionsOpen ? 'active' : ''}
            type="button"
            onClick={() => {
              setCollectionsOpen(false)
              switchView('trash')
            }}
          >
            <Trash2 size={18} />
            <span>回收站</span>
          </button>
          <button
            className={view === 'wiki' && !collectionsOpen ? 'active' : ''}
            type="button"
            onClick={() => {
              setCollectionsOpen(false)
              openWiki()
            }}
          >
            <BookOpen size={18} />
            <span>梗百科</span>
          </button>
          <button
            className={view === 'community' && !collectionsOpen ? 'active' : ''}
            type="button"
            onClick={() => {
              setCollectionsOpen(false)
              switchView('community')
            }}
          >
            <Compass size={18} />
            <span>社区</span>
          </button>
          <button
            className={view === 'profile' && !collectionsOpen ? 'active' : ''}
            type="button"
            onClick={() => {
              setCollectionsOpen(false)
              switchView('profile')
            }}
          >
            <CircleUserRound size={18} />
            <span>我的</span>
          </button>
        </nav>
      )}

      <main className="main">
        <header
          className={`topbar ${
            view === 'profile' || view === 'community' || view === 'wiki' ? 'profile-topbar' : ''
          }`}
        >
          {isToolView(view) ? (
            <>
              <button
                className="page-back-btn"
                type="button"
                onClick={closePage}
                title="返回上一页"
              >
                <ChevronLeft size={17} />
                返回
              </button>
              <div className="profile-topbar-copy">
                <strong>{PAGE_META[view].title}</strong>
                <small>{PAGE_META[view].subtitle}</small>
              </div>
            </>
          ) : view === 'profile' ? (
            <>
              <div className="profile-topbar-copy">
                <strong>我的</strong>
                <small>账号、云端与这台设备</small>
              </div>
              <button
                className="filter-btn"
                type="button"
                onClick={() => openPage('settings')}
              >
                <Settings size={14} />
                应用设置
              </button>
            </>
          ) : view === 'wiki' ? (
            <div className="profile-topbar-copy">
              <strong>梗百科</strong>
              <small>协作共建的表情包梗词典</small>
            </div>
          ) : view === 'community' ? (
            <div className="profile-topbar-copy">
              <strong>社区</strong>
              <small>公开合集与一键导入</small>
            </div>
          ) : (
            <>
          <div className="search-wrap">
            <div className="search">
              <Search size={15} />
              <input
                ref={searchRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => {
                  setSearchFocused(false)
                  if (query.trim()) setSearchHistory(rememberSearch(query))
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    setSearchHistory(rememberSearch(query))
                  }
                }}
                placeholder="搜名称、标签、备注；支持 tag:猫 size:>500k fav:"
                title="支持空格分词、拼音，以及 tag:猫、fav:、gif:、size:>500k、before:2026-01 这样的语法"
              />
            </div>
            {searchFocused && !query.trim() && searchHistory.length > 0 && (
              <div className="search-history">
                <div className="search-history-head">
                  <span>最近搜索</span>
                  <button
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => setSearchHistory(clearSearchHistory())}
                  >
                    清空
                  </button>
                </div>
                {searchHistory.map((keyword) => (
                  <button
                    className="search-history-item"
                    key={keyword}
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      setQuery(keyword)
                      setSearchHistory(rememberSearch(keyword))
                      searchRef.current?.focus()
                    }}
                  >
                    {keyword}
                  </button>
                ))}
              </div>
            )}
          </div>
          {isMobile && (
            <>
              <button
                className="filter-btn"
                type="button"
                onClick={() => openPage('ai')}
                title="AI 表情工坊：描述一句，生成表情候选并自动去底、描边"
              >
                <Sparkles size={14} />
                AI 工坊
              </button>
              <button
                className="filter-btn"
                type="button"
                onClick={() => setNewCanvasOpen(true)}
                title="新建一张空白表情"
              >
                <FilePlus2 size={14} />
                新建
              </button>
              <button
                className="filter-btn"
                type="button"
                onClick={() => openPage('emoji')}
                title="Twemoji 表情转 PNG 贴纸"
              >
                <Sticker size={14} />
                Emoji
              </button>
              <button
                className="filter-btn"
                type="button"
                onClick={() => openPage('similar')}
                title="以图搜图 / 整理相似表情"
              >
                <Search size={14} />
                找相似
              </button>
              <button
                className="filter-btn"
                type="button"
                onClick={() => openPage('health')}
                title="检查不是 1:1、超过 500KB、GIF 超 3 秒、无标签等问题"
              >
                <Activity size={14} />
                体检
              </button>
              <button
                className="filter-btn"
                type="button"
                onClick={() => openPage('video-gif')}
                title="视频 / Motion Photo 转 GIF"
              >
                <Film size={14} />
                视频
              </button>
            </>
          )}
          {platform.capabilities.clipboardImage && (
            <button
              className="icon-button"
              type="button"
              onClick={() => void importClipboard()}
              title={`从剪贴板导入（${formatHotkey(clipboardHotkey)}）`}
              aria-label="从剪贴板导入"
            >
              <ClipboardPaste size={16} />
            </button>
          )}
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
            </>
          )}
        </header>

        <section
          className={`content ${
            view === 'profile'
              ? 'profile-content'
              : view === 'community'
                ? 'community-content'
                : view === 'wiki'
                  ? 'wiki-content'
                  : isToolView(view)
                    ? 'page-content'
                    : ''
          }`}
        >
          {isToolView(view) ? (
            view === 'settings' ? (
              <SettingsPanel
                embedded
                onClose={closePage}
                showCardName={showCardName}
                onShowCardNameChange={(value) => {
                  saveShowCardName(value)
                  setShowCardName(value)
                }}
                collectionTreeMode={collectionTreeMode}
                onCollectionTreeModeChange={(value) => {
                  saveCollectionTreeMode(value)
                  setCollectionTreeMode(value)
                }}
                onHotkeyChange={setClipboardHotkey}
                autoCollectGallery={autoCollectGallery}
                onAutoCollectChange={handleAutoCollectChange}
                galleryScope={galleryScope}
                onGalleryScopeChange={handleGalleryScopeChange}
                onScanGallery={() => scanRecentGallery(true)}
              />
            ) : view === 'ai' ? (
              <AiStudio
                embedded
                onClose={closePage}
                onOpenProfile={() => switchView('profile')}
                onOpenEditor={(id) => {
                  setView('library')
                  setSelectMode(false)
                  setSelectedIds([])
                  setQuery('')
                  setFavoriteOnly(false)
                  setTagFilter(null)
                  setCollectionFilter(null)
                  setSmartView(null)
                  setSelectedId(id)
                  setEditorInitialText('')
                  setEditingId(id)
                }}
                initialRefAssetIds={aiInitialRefIds ?? undefined}
                onInitialRefsConsumed={() => setAiInitialRefIds(null)}
              />
            ) : view === 'health' ? (
              <HealthPanel embedded onClose={closePage} />
            ) : view === 'emoji' ? (
              <EmojiStudio embedded onClose={closePage} />
            ) : view === 'similar' ? (
              <SimilarFinder
                embedded
                onClose={closePage}
                onOpenAsset={(id) => {
                  setView('library')
                  setSelectedId(id)
                }}
              />
            ) : view === 'help' ? (
              <HelpPage />
            ) : (
              <VideoGifDialog
                embedded
                onClose={closePage}
                onCreated={(id) => handleSaved(id)}
              />
            )
          ) : view === 'profile' ? (
            <ProfilePage onOpenSettings={() => openPage('settings')} />
          ) : view === 'community' ? (
            <CommunityPage
              onOpenProfile={() => switchView('profile')}
              onOpenWiki={(params) => openWiki(params)}
              openPostId={communityOpenPostId}
              onOpenPostHandled={() => setCommunityOpenPostId(null)}
            />
          ) : view === 'wiki' ? (
            <WikiPage
              launch={wikiLaunch}
              onLaunchHandled={() => setWikiLaunch(null)}
              onOpenProfile={() => switchView('profile')}
              onOpenPost={(postId) => {
                setCommunityOpenPostId(postId)
                switchView('community')
              }}
            />
          ) : loading ? (
            <div className="hint">正在读取图库…</div>
          ) : (
            <>
              {selectMode && (view === 'library' || view === 'trash') && (
                <BatchBar
                  selectedIds={selectedIds}
                  filteredIds={filtered.map((asset) => asset.id)}
                  allFavorite={allSelectedFavorite}
                  inTrash={view === 'trash'}
                  onSendToAi={sendToAiStudio}
                  onSelectAll={() => {
                    const ids = filtered.map((asset) => asset.id)
                    setSelectedIds(selectedIds.length === ids.length ? [] : ids)
                  }}
                  onDone={() => {
                    setSelectMode(false)
                    setSelectedIds([])
                  }}
                  onCreatedAsset={(id) => {
                    setSelectMode(false)
                    setSelectedIds([])
                    setTagFilter(null)
                    setCollectionFilter(null)
                    handleSaved(id)
                  }}
                />
              )}
              {view === 'library' && pickerMode === 'pixel' && (
                <div className="picker-banner">
                  <span>
                    <strong>像素工坊</strong>：点击一张静态表情进入像素工坊（动图请到详情页逐帧像素化）；搜索与筛选照常可用。
                  </span>
                  <button className="filter-btn" type="button" onClick={() => setPickerMode(null)}>
                    取消选择
                  </button>
                </div>
              )}
              <div className="grid-head">
                  <span>
                    {view === 'trash'
                      ? '回收站'
                      : activeCollection
                        ? `合集 · ${activeCollection.name}`
                        : activeSmart
                          ? activeSmart.label
                          : '图库'}{' '}
                    · {filtered.length} 张
                    {activeSmart?.key === 'duplicate' && phashProgress && (
                      <em className="smart-view-progress">
                        {' '}
                        · 相似索引 {phashProgress.done}/{phashProgress.total}
                      </em>
                    )}
                  </span>
                  <div className="head-actions">
                    <div className="view-toggle" role="group" aria-label="视图方式">
                      <button
                        type="button"
                        className={viewMode === 'grid' ? 'active' : ''}
                        onClick={() => changeViewMode('grid')}
                        aria-pressed={viewMode === 'grid'}
                        title="网格视图（缩略图）"
                      >
                        <LayoutGrid size={12} />
                        网格
                      </button>
                      <button
                        type="button"
                        className={viewMode === 'list' ? 'active' : ''}
                        onClick={() => changeViewMode('list')}
                        aria-pressed={viewMode === 'list'}
                        title="列表视图（详细信息）"
                      >
                        <ListIcon size={12} />
                        列表
                      </button>
                    </div>
                    {viewMode === 'list' && (
                      <div className="column-menu-wrap" ref={columnMenuRef}>
                        <button
                          className={`filter-btn ${columnMenuOpen ? 'active' : ''}`}
                          type="button"
                          onClick={() => setColumnMenuOpen((value) => !value)}
                          title="显示 / 隐藏列表列"
                          aria-expanded={columnMenuOpen}
                        >
                          <Columns3 size={11} />
                          列
                        </button>
                        {columnMenuOpen && (
                          <div className="column-menu" role="menu">
                            <span className="column-menu-title">显示的列</span>
                            {LIST_COLUMN_OPTIONS.map((option) => {
                              const visible = !hiddenListColumns.includes(option.key)
                              return (
                                <label key={option.key} className="column-menu-item">
                                  <input
                                    type="checkbox"
                                    checked={visible}
                                    onChange={() => toggleListColumn(option.key)}
                                  />
                                  <span>{option.label}</span>
                                </label>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    )}
                    <select
                      className="sort-select"
                      value={sort}
                      onChange={(event) => {
                        const next = event.target.value as SortKey
                        setSwapSourceId(null)
                        setSort(next)
                        setSortDir(defaultSortDir(next))
                      }}
                      aria-label="排序方式"
                      title="排序方式"
                    >
                      {SORT_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    {sort === 'manual' && view === 'library' && (
                      <span
                        className="manual-sort-hint"
                        title="按住 Alt 拖动卡片调整顺序；Shift + 点击两张图片交换顺序；直接拖动可发送到其他应用"
                      >
                        {manualDropEnabled
                          ? 'Alt + 拖动排序 · Shift + 点击交换'
                          : 'Shift + 点击两张图片交换顺序'}
                      </span>
                    )}
                    {viewMode === 'grid' && (
                      <>
                        <div className="density-presets" role="group" aria-label="缩略图密度">
                          <button
                            type="button"
                            className={
                              gridLayoutMode === 'icons' && tileSize >= 240 ? 'active' : ''
                            }
                            onClick={() => applyDensityPreset('xl')}
                            title="超大缩略图"
                            aria-pressed={gridLayoutMode === 'icons' && tileSize >= 240}
                          >
                            超大
                          </button>
                          <button
                            type="button"
                            className={
                              gridLayoutMode === 'icons' && tileSize <= 96 ? 'active' : ''
                            }
                            onClick={() => applyDensityPreset('sm')}
                            title="小缩略图"
                            aria-pressed={gridLayoutMode === 'icons' && tileSize <= 96}
                          >
                            小
                          </button>
                          <button
                            type="button"
                            className={gridLayoutMode === 'tiles' ? 'active' : ''}
                            onClick={() => applyDensityPreset('tile')}
                            title={
                              gridLayoutMode === 'tiles'
                                ? `平铺（每行 ${gridColumns || 1} 个），再点回到图标`
                                : '平铺：缩略图与名称并排'
                            }
                            aria-pressed={gridLayoutMode === 'tiles'}
                          >
                            平铺
                          </button>
                        </div>
                        {gridLayoutMode === 'icons' && (
                          <label className="tile-control" title={`缩略图大小 ${tileSize}px`}>
                            <LayoutGrid size={11} />
                            <input
                              type="range"
                              min={TILE_SIZE_MIN}
                              max={TILE_SIZE_MAX}
                              step={4}
                              value={tileSize}
                              onChange={(event) => setTileSize(Number(event.target.value))}
                              aria-label="缩略图大小"
                            />
                            <span>
                              {filtered.length > 0 && gridColumns > 0
                                ? `每行 ${gridColumns} 张`
                                : `${tileSize}px`}
                            </span>
                          </label>
                        )}
                      </>
                    )}
                    {view === 'library' && (
                      <>
                        <button
                          className={`filter-btn ${favoriteOnly ? 'active' : ''}`}
                          type="button"
                          onClick={() => setFavoriteOnly((value) => !value)}
                        >
                          <Star size={11} fill={favoriteOnly ? 'currentColor' : 'none'} />
                          只看收藏
                        </button>
                        <button
                          className={`filter-btn ${tagPanelOpen || tagFilter ? 'active' : ''}`}
                          type="button"
                          onClick={() => setTagPanelOpen((value) => !value)}
                          disabled={libraryTags.length === 0}
                          title={libraryTags.length === 0 ? '还没有可筛选的标签' : '按标签筛选'}
                        >
                          <Tag size={11} />
                          {tagFilter
                            ? `标签 · ${tagFilter}`
                            : `标签${libraryTags.length > 0 ? ` ${libraryTags.length}` : ''}`}
                        </button>
                        {!selectMode && (
                          <button
                            className="filter-btn"
                            type="button"
                            onClick={() => {
                              setSwapSourceId(null)
                              setPickerMode(null)
                              setSelectMode(true)
                              setSelectedId(null)
                              setSelectedIds([])
                            }}
                            disabled={filtered.length === 0}
                            title="多选后可批量加标签、收藏、拼图、做套图 / 动图或批量处理"
                          >
                            多选
                          </button>
                        )}
                      </>
                    )}
                    {view === 'trash' && (
                      <>
                        {!selectMode && (
                          <button
                            className="filter-btn"
                            type="button"
                            onClick={() => {
                              setSelectMode(true)
                              setSelectedId(null)
                              setSelectedIds([])
                            }}
                            disabled={trash.length === 0}
                          >
                            多选
                          </button>
                        )}
                        <button
                          className={`filter-btn danger ${confirmEmptyTrash ? 'confirming' : ''}`}
                          type="button"
                          onClick={() => {
                            if (!confirmEmptyTrash) {
                              setConfirmEmptyTrash(true)
                              return
                            }
                            setSelectedId(null)
                            setConfirmEmptyTrash(false)
                            void emptyTrash()
                          }}
                          disabled={trash.length === 0}
                        >
                          {confirmEmptyTrash ? `确认清空 ${trash.length} 张` : '清空回收站'}
                        </button>
                      </>
                    )}
                    {hasFilter && (
                      <button
                        className="filter-btn"
                        type="button"
                        onClick={() => {
                          setQuery('')
                          setFavoriteOnly(false)
                          setCollectionFilter(null)
                          setTagFilter(null)
                          setSmartView(null)
                        }}
                      >
                        清除筛选
                      </button>
                    )}
                  </div>
                </div>

              {view === 'library' && tagPanelOpen && (
                <div className="tag-filter">
                  <div className="tag-filter-head">
                    <span>标签筛选 · {libraryTags.length} 个</span>
                    <div className="tag-filter-actions">
                      {tagFilter && !tagManageMode && (
                        <button
                          className="editor-link"
                          type="button"
                          onClick={() => setTagFilter(null)}
                        >
                          清除标签
                        </button>
                      )}
                      <button
                        className="editor-link"
                        type="button"
                        onClick={() => {
                          setTagManageMode((value) => !value)
                          setEditingTag(null)
                          setConfirmTagDelete(null)
                        }}
                      >
                        {tagManageMode ? '完成管理' : '管理标签'}
                      </button>
                    </div>
                  </div>
                  {libraryTags.length === 0 ? (
                    <span className="tag-filter-empty">
                      还没有标签；在右侧详情里给表情添加标签后，就能在这里筛选。
                    </span>
                  ) : tagManageMode ? (
                    <>
                      <div className="tag-manage-list">
                        {libraryTags.map((item) => (
                          <div className="tag-manage-row" key={item.tag}>
                            {editingTag === item.tag ? (
                              <>
                                <input
                                  className="tag-manage-input"
                                  autoFocus
                                  value={tagEditValue}
                                  onChange={(event) => setTagEditValue(event.target.value)}
                                  onKeyDown={(event) => {
                                    if (event.key === 'Enter') {
                                      event.preventDefault()
                                      void saveTagRename(item.tag)
                                    }
                                    if (event.key === 'Escape') {
                                      event.preventDefault()
                                      setEditingTag(null)
                                    }
                                  }}
                                />
                                <span className="tag-manage-count">{item.count} 张</span>
                                <button
                                  className="tag-manage-btn"
                                  type="button"
                                  onClick={() => void saveTagRename(item.tag)}
                                >
                                  保存
                                </button>
                                <button
                                  className="tag-manage-btn"
                                  type="button"
                                  onClick={() => setEditingTag(null)}
                                >
                                  取消
                                </button>
                              </>
                            ) : (
                              <>
                                <span className="tag-manage-name">
                                  {item.tag}
                                  <em>{item.count}</em>
                                </span>
                                <button
                                  className="tag-manage-btn"
                                  type="button"
                                  onClick={() => {
                                    setEditingTag(item.tag)
                                    setTagEditValue(item.tag)
                                    setConfirmTagDelete(null)
                                  }}
                                >
                                  改名
                                </button>
                                <button
                                  className={`tag-manage-btn danger ${
                                    confirmTagDelete === item.tag ? 'confirm' : ''
                                  }`}
                                  type="button"
                                  onClick={() => {
                                    if (confirmTagDelete === item.tag) {
                                      void removeTagGlobally(item.tag)
                                    } else {
                                      setConfirmTagDelete(item.tag)
                                    }
                                  }}
                                >
                                  {confirmTagDelete === item.tag ? '确认删除' : '删除'}
                                </button>
                              </>
                            )}
                          </div>
                        ))}
                      </div>
                      <p className="tag-manage-note">
                        改名会同步到图库和回收站；删除只移除标签，不删除图片。
                      </p>
                    </>
                  ) : (
                    <div className="tag-filter-list">
                      {libraryTags.map((item) => (
                        <button
                          className={`tag-filter-chip ${
                            tagFilter === item.tag ? 'active' : ''
                          }`}
                          key={item.tag}
                          type="button"
                          onClick={() =>
                            setTagFilter((current) =>
                              current === item.tag ? null : item.tag
                            )
                          }
                        >
                          {item.tag}
                          <span>{item.count}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {filtered.length === 0 ? (
                <div className="empty">
                  <div className="empty-mark">
                    {view === 'trash' ? <Trash2 size={24} /> : <Sparkles size={24} />}
                  </div>
                  <h1>
                    {activeSmart && !hasOtherFilter
                      ? activeSmart.emptyTitle
                      : hasFilter
                        ? '没有找到'
                        : view === 'trash'
                          ? '回收站是空的'
                          : importing
                            ? '正在入库…'
                            : '还没有表情包'}
                  </h1>
                  <p>
                    {activeSmart && !hasOtherFilter
                      ? activeSmart.emptyDesc
                      : hasFilter
                        ? '换个条件，或者清除筛选再试。'
                        : view === 'trash'
                          ? '删除的图片会先放在这里，可以恢复。'
                          : importing
                            ? '图片正在生成缩略图并写入本地库。'
                            : isMobile
                              ? '在微信/QQ 里长按图片「保存到手机」，开启相册自动收图后回到这里会自动入库；也可以点「导入图片」从相册选。'
                              : '点右上角「导入图片」，或者把图片拖进窗口。'}
                  </p>
                  {!hasFilter && view === 'library' && !importing && (
                    <span className="stage">阶段 3 · 图库</span>
                  )}
                </div>
              ) : viewMode === 'list' ? (
                <AssetList
                  assets={filtered}
                  inTrash={view === 'trash'}
                  selectMode={selectMode}
                  selectedId={selectedId}
                  selectedIds={selectedIds}
                  swapSourceId={swapSourceId}
                  manualDragMode={manualDropEnabled}
                  manualDropTarget={manualDropTarget}
                  collections={collections}
                  hiddenColumns={hiddenListColumns}
                  sort={sort}
                  sortDir={sortDir}
                  onSortColumn={handleListSort}
                  resetKey={gridResetKey}
                  onSelect={handleCardSelect}
                  onDoubleClickCard={handleCardDoubleClick}
                  onPointerEnterCard={handleCardPointerEnter}
                  onPointerDownCard={handleCardPointerDown}
                  onDragStartCard={handleCardDragStart}
                  onDragEndCard={handleManualDragEnd}
                  onManualDragOverCard={handleManualDragOverCard}
                  onManualDropCard={handleManualDropCard}
                  onContextMenuCard={handleCardContextMenu}
                />
              ) : (
                <AssetGrid
                  assets={filtered}
                  tileSize={tileSize}
                  layoutMode={gridLayoutMode}
                  inTrash={view === 'trash'}
                  selectMode={selectMode}
                  showName={showCardName}
                  selectedId={selectedId}
                  selectedIds={selectedIds}
                  swapSourceId={swapSourceId}
                  manualDragMode={manualDropEnabled}
                  manualDropTarget={manualDropTarget}
                  resetKey={gridResetKey}
                  onSelect={handleCardSelect}
                  onDoubleClickCard={handleCardDoubleClick}
                  onColumnsChange={setGridColumns}
                  onPointerEnterCard={handleCardPointerEnter}
                  onPointerDownCard={handleCardPointerDown}
                  onDragStartCard={handleCardDragStart}
                  onDragEndCard={handleManualDragEnd}
                  onManualDragOverCard={handleManualDragOverCard}
                  onManualDropCard={handleManualDropCard}
                  onContextMenuCard={handleCardContextMenu}
                />
              )}
            </>
          )}
        </section>
      </main>

      {showDetail && selected && (
        <DetailPanel
          asset={selected}
          inTrash={view === 'trash'}
          hasPrev={hasPrevAsset}
          hasNext={hasNextAsset}
          onPrev={() => selectAdjacent(-1)}
          onNext={() => selectAdjacent(1)}
          onClose={() => setSelectedId(null)}
          onQuickPreview={() => setQuickPreviewOpen(true)}
          onEdit={handleEdit}
          onEditWithText={handleEditWithText}
          onSendToAi={(id) => sendToAiStudio([id])}
          onPixelEdit={handlePixelEdit}
          onDelete={handleDelete}
          onRestore={handleRestore}
          onOpenAsset={(id) => setSelectedId(id)}
        />
      )}

      {showDetail && !isMobile && (
        <div
          className="pane-resizer pane-resizer-detail"
          role="separator"
          aria-orientation="vertical"
          title="拖动调整详情栏宽度，双击恢复默认"
          onPointerDown={(event) => startPaneResize('detail', event)}
          onDoubleClick={() => resetPaneWidth('detail')}
        />
      )}

      {menu && menuAsset && (
        <AssetMenu
          asset={menuAsset}
          x={menu.x}
          y={menu.y}
          inTrash={menu.inTrash}
          onClose={() => setMenu(null)}
          onEdit={handleEdit}
          onSendToAi={(id) => sendToAiStudio([id])}
          onDelete={handleDelete}
          onRestore={handleRestore}
          onMultiSelect={(id) => {
            setMenu(null)
            setView('library')
            setSelectedId(null)
            setSwapSourceId(null)
            setPickerMode(null)
            setSelectMode(true)
            setSelectedIds([id])
          }}
        />
      )}

      {isMobile && collectionsOpen && (
        <div
          className="mobile-sheet-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setCollectionsOpen(false)
          }}
        >
          <div className="mobile-sheet">
            <div className="mobile-sheet-head">
              <strong>合集</strong>
              <button
                className="icon-button"
                type="button"
                onClick={() => setCollectionsOpen(false)}
                title="关闭合集"
              >
                <X size={16} />
              </button>
            </div>
            <SidebarCollections
              activeId={collectionFilter}
              onSelect={(id) => {
                selectCollection(id)
                setCollectionsOpen(false)
              }}
              dropEnabled={false}
              treeMode={collectionTreeMode}
            />
          </div>
        </div>
      )}

      {quickPreviewOpen && selected && (
        <QuickPreview
          asset={selected}
          hasPrev={hasPrevAsset}
          hasNext={hasNextAsset}
          onPrev={() => selectAdjacent(-1)}
          onNext={() => selectAdjacent(1)}
          onClose={() => setQuickPreviewOpen(false)}
          onEdit={
            view === 'library'
              ? (id) => {
                  setQuickPreviewOpen(false)
                  handleEdit(id)
                }
              : undefined
          }
        />
      )}

      {dragging && <div className="drop-zone">松手，把图片收进图库</div>}

      {message && (
        <div className="toast" role="status" onClick={clearMessage}>
          {message}
        </div>
      )}

      {pixelEditingAsset && (
        <PixelStudio
          asset={pixelEditingAsset}
          quick={pixelQuick}
          animated={pixelAnimated}
          onClose={() => {
            setPixelEditingId(null)
            setPixelQuick(false)
            setPixelAnimated(false)
          }}
          onSaved={(id) => {
            setPixelEditingId(null)
            setPixelQuick(false)
            setPixelAnimated(false)
            handleSaved(id)
          }}
        />
      )}

      {editingAsset && (
        <Editor
          asset={editingAsset}
          initialText={editorInitialText}
          onClose={() => {
            setEditingId(null)
            setEditorInitialText('')
          }}
          onSaved={handleSaved}
        />
      )}

      {newCanvasOpen && (
        <NewCanvasDialog
          onClose={() => setNewCanvasOpen(false)}
          onCreated={(id) => {
            setNewCanvasOpen(false)
            setView('library')
            setSelectMode(false)
            setSelectedIds([])
            setQuery('')
            setFavoriteOnly(false)
            setTagFilter(null)
            setCollectionFilter(null)
            setSmartView(null)
            setSelectedId(id)
            setEditorInitialText('')
            setEditingId(id)
          }}
        />
      )}


    </div>
  )
}
