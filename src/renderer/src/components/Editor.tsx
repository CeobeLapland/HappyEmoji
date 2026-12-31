import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { App as CapacitorApp } from '@capacitor/app'
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Brush,
  Circle,
  Copy,
  Crop,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FlipVertical2,
  Grid2x2,
  Hand,
  HelpCircle,
  Image as ImageIcon,
  Layers,
  Lock,
  MessageCircle,
  Minus,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Pipette,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  RotateCw,
  Save,
  Share2,
  SlidersHorizontal,
  Square,
  Sticker,
  Trash2,
  Type,
  Undo2,
  Unlock,
  Upload,
  X
} from 'lucide-react'
import {
  deleteDraft,
  getDraft,
  getOriginal,
  saveDraft,
  type EditorDraft
} from '../lib/db'
import { useLibrary } from '../lib/library'
import type { Asset } from '../lib/types'
import {
  readAutoDraft,
  readDefaultExportPreset,
  readEditorPanelCollapsed,
  readPaneWidth,
  saveEditorPanelCollapsed,
  savePaneWidth
} from '../lib/prefs'

const EDITOR_PANEL_DEFAULT = 360
const EDITOR_PANEL_MIN = 300
const EDITOR_PANEL_MAX = 560
const EDITOR_STAGE_MIN = 360

function clampEditorPanelWidth(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}
import {
  copyImageToClipboard,
  payloadFromBlob,
  savedMessage,
  savePayloadAs,
  shareDoneMessage,
  sharePayload
} from '../lib/send'
import { isMobile, platform } from '../platform'
import {
  aspectCrop,
  buildWorkingCanvas,
  buildWorkingCanvasFromSource,
  cropHandles,
  DEFAULT_FONT_FAMILY,
  drawCropEditor,
  drawEditor,
  FONT_OPTIONS,
  hitTestLayer,
  layerOnFrame,
  mosaicWorkToSource,
  renderAnimatedExport,
  renderExport,
  resizeCrop,
  squareCrop,
  STICKER_KINDS,
  STICKER_LABELS,
  type AspectMode,
  type BrushLayer,
  type BrushStroke,
  type BrushTool,
  type CropHandleName,
  type EditorDraftState,
  type ExportPolish,
  type ExportPreset,
  type ImageLayer,
  type Layer,
  type MosaicState,
  type MosaicStroke,
  type Rect,
  type StickerKind,
  type StickerLayer,
  type TextAlign,
  type TextLayer
} from '../lib/editor'
import { decodeGif, GifTooLargeError, type DecodedGif } from '../lib/gif'
import {
  applyFrameCurve,
  DEFAULT_CUSTOM_POINTS,
  FRAME_CURVE_OPTIONS,
  frameCurveLabel,
  totalDelay,
  type FrameCurve
} from '../lib/frameCurve'
import { FRAME_DRAG_TYPE } from '../lib/drag'
import {
  deleteTextTemplate,
  readTextTemplates,
  saveTextTemplate,
  type TextTemplate,
  type TextTemplateLayer
} from '../lib/templates'
import {
  addCustomBrush,
  addCustomSticker,
  BRUSH_IMAGE_MAX_SIDE,
  cachedImage,
  deleteCustomBrush,
  deleteCustomSticker,
  imageAssetFromBlob,
  imageCacheMap,
  imageNameFromFile,
  loadImageSource,
  readCustomBrushes,
  readCustomStickers,
  STICKER_IMAGE_MAX_SIDE,
  type CustomBrush,
  type CustomSticker
} from '../lib/custom'
import { Thumb } from './AssetGrid'

type EditorProps = {
  asset: Asset
  onClose: () => void
  onSaved: (id: string) => void
  // AI 换字：抹字底图打开编辑器时自动带上的新文字（可选）
  initialText?: string
}

type Tab = 'view' | 'crop' | 'text' | 'sticker' | 'brush' | 'mosaic' | 'layers' | 'export'

const EDITOR_TABS: Array<{ key: Tab; label: string; icon: typeof SlidersHorizontal }> = [
  { key: 'view', label: '画面', icon: SlidersHorizontal },
  { key: 'crop', label: '裁剪', icon: Crop },
  { key: 'text', label: '文字', icon: Type },
  { key: 'sticker', label: '贴纸', icon: Sticker },
  { key: 'brush', label: '画笔', icon: Brush },
  { key: 'mosaic', label: '马赛克', icon: Grid2x2 },
  { key: 'layers', label: '图层', icon: Layers },
  { key: 'export', label: '导出', icon: Download }
]

const ASPECT_OPTIONS: { label: string; mode: AspectMode }[] = [
  { label: '自由', mode: 'free' },
  { label: '原始', mode: 'original' },
  { label: '1:1', mode: 'square' },
  { label: '4:3', mode: '4:3' },
  { label: '16:9', mode: '16:9' }
]

const GIF_LIMITS = isMobile
  ? { maxFrames: 80, maxPixels: 20_000_000 }
  : { maxFrames: 400, maxPixels: 120_000_000 }

const TEXT_PRESETS = [
  { name: '白字黑边', color: '#ffffff', strokeColor: '#000000', strokeWidth: 0.01 },
  { name: '黑字白边', color: '#111111', strokeColor: '#ffffff', strokeWidth: 0.012 },
  { name: '黄字黑边', color: '#ffd400', strokeColor: '#000000', strokeWidth: 0.012 }
]

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

const STICKER_ICONS = {
  arrow: ArrowRight,
  circle: Circle,
  question: HelpCircle,
  exclamation: AlertCircle,
  bubble: MessageCircle
}

const BRUSH_TOOLS = [
  { tool: 'free', label: '画笔', icon: Brush },
  { tool: 'line', label: '直线', icon: Minus },
  { tool: 'rect', label: '矩形', icon: Square },
  { tool: 'ellipse', label: '椭圆', icon: Circle },
  { tool: 'arrow', label: '箭头', icon: ArrowUpRight },
  { tool: 'erase', label: '橡皮', icon: Eraser }
] as { tool: BrushTool; label: string; icon: typeof Brush }[]

const BRUSH_SWATCHES = [
  '#ffffff',
  '#111111',
  '#ff5a3c',
  '#ff9f1c',
  '#ffd400',
  '#2ec27e',
  '#2f8cff',
  '#8b5cf6',
  '#ff7ab6',
  '#8a8a8a'
]

const FRAME_THUMB_CACHE = new WeakMap<HTMLCanvasElement, string>()

function frameThumb(canvas: HTMLCanvasElement): string {
  const cached = FRAME_THUMB_CACHE.get(canvas)
  if (cached) return cached

  const size = 48
  const thumb = document.createElement('canvas')
  thumb.width = size
  thumb.height = size
  const ctx = thumb.getContext('2d')
  if (!ctx) return ''

  const scale = Math.min(size / canvas.width, size / canvas.height)
  const width = Math.max(1, Math.round(canvas.width * scale))
  const height = Math.max(1, Math.round(canvas.height * scale))
  ctx.drawImage(
    canvas,
    Math.round((size - width) / 2),
    Math.round((size - height) / 2),
    width,
    height
  )
  const url = thumb.toDataURL('image/webp', 0.6)
  FRAME_THUMB_CACHE.set(canvas, url)
  return url
}

function cloneCanvas(source: HTMLCanvasElement): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = source.width
  canvas.height = source.height
  canvas.getContext('2d')?.drawImage(source, 0, 0)
  return canvas
}

type EditorSnapshot = EditorDraftState & {
  selectedLayerId: string | null
  gif: DecodedGif | null
  frameIndex: number
  frameSelection: number[]
}

function layerLabel(layer: Layer): string {
  if (layer.kind === 'text') return layer.text.trim() || '空文字'
  if (layer.kind === 'brush') return `画笔 · ${layer.strokes.length} 笔`
  if (layer.kind === 'image') return layer.name.trim() || '图片贴纸'
  return STICKER_LABELS[layer.sticker]
}

function layerIcon(layer: Layer) {
  if (layer.kind === 'text') return Type
  if (layer.kind === 'brush') return Brush
  if (layer.kind === 'image') return ImageIcon
  return STICKER_ICONS[layer.sticker]
}

function frameBadge(frames: number[]): string {
  const sorted = Array.from(new Set(frames)).sort((a, b) => a - b)
  if (sorted.length === 0) return ''
  if (sorted.length <= 2) return sorted.map((frame) => `帧${frame + 1}`).join(' ')

  const contiguous = sorted.every((frame, index) => index === 0 || frame === sorted[index - 1] + 1)
  if (contiguous) return `帧${sorted[0] + 1}-${sorted[sorted.length - 1] + 1}`
  return `帧${sorted[0] + 1}…`
}

export default function Editor({ asset, onClose, onSaved, initialText }: EditorProps) {
  const saveExport = useLibrary((state) => state.saveExport)
  const notify = useLibrary((state) => state.notify)
  const assets = useLibrary((state) => state.assets)

  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null)
  const [gif, setGif] = useState<DecodedGif | null>(null)
  const [frameIndex, setFrameIndex] = useState(0)
  const [frameSelection, setFrameSelection] = useState<number[]>([])
  const [frameDropIndex, setFrameDropIndex] = useState<number | null>(null)
  const [layerScope, setLayerScope] = useState<'all' | 'current' | 'range' | 'selection'>(
    'all'
  )
  const [rangeStart, setRangeStart] = useState(1)
  const [rangeEnd, setRangeEnd] = useState(1)
  const [delayInput, setDelayInput] = useState('100')
  const [frameCurve, setFrameCurve] = useState<FrameCurve>('equal')
  const [curveStrength, setCurveStrength] = useState(0.6)
  const [curvePoints, setCurvePoints] = useState<number[]>(() => [
    ...DEFAULT_CUSTOM_POINTS
  ])
  const [draggingCurveHandle, setDraggingCurveHandle] = useState<number | null>(
    null
  )
  const [curveScope, setCurveScope] = useState<'all' | 'selection'>('all')
  const [playing, setPlaying] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const [title, setTitle] = useState(asset.name)

  const [rotation, setRotation] = useState(0)
  const [flipH, setFlipH] = useState(false)
  const [flipV, setFlipV] = useState(false)

  const [crop, setCrop] = useState<Rect>({ x: 0, y: 0, w: 0, h: 0 })
  const [cropBackup, setCropBackup] = useState<{
    crop: Rect
    aspectMode: AspectMode
  } | null>(null)
  const [aspectMode, setAspectMode] = useState<AspectMode>('free')
  const [cropWInput, setCropWInput] = useState('')
  const [cropHInput, setCropHInput] = useState('')

  // AI 换字带进来的新文字：直接预置一段文字图层（默认底部署名位，白字黑描边），用户进编辑器改样式 / 位置即可
  const initialTextLayer = useMemo<TextLayer | null>(() => {
    const text = (initialText ?? '').trim().slice(0, 80)
    if (!text) return null
    return {
      id: crypto.randomUUID(),
      kind: 'text',
      text,
      x: 0.5,
      y: 0.62,
      size: 0.12,
      color: '#ffffff',
      strokeColor: '#000000',
      strokeWidth: 0.01,
      align: 'center',
      fontFamily: DEFAULT_FONT_FAMILY,
      lineHeight: 1.25,
      background: '',
      wrapWidth: 0.86,
      rotation: 0,
      visible: true,
      locked: false
    }
  }, [initialText])
  const [layers, setLayers] = useState<Layer[]>(() => (initialTextLayer ? [initialTextLayer] : []))
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(() =>
    initialTextLayer ? initialTextLayer.id : null
  )
  const [mosaic, setMosaic] = useState<MosaicState>({ strokes: [], blockSize: 0.025 })
  const [mosaicActive, setMosaicActive] = useState(false)
  const [brushSize, setBrushSize] = useState(0.06)
  const [brushTool, setBrushTool] = useState<BrushTool>('free')
  const [paintColor, setPaintColor] = useState('#ff5a3c')
  const [paintSize, setPaintSize] = useState(0.05)
  const [paintOpacity, setPaintOpacity] = useState(1)
  const [eyedropper, setEyedropper] = useState(false)
  const [preset, setPreset] = useState<ExportPreset>(() => readDefaultExportPreset())
  const [outlineOn, setOutlineOn] = useState(false)
  const [outlineColor, setOutlineColor] = useState('#ffffff')
  const [outlineWidth, setOutlineWidth] = useState(4)
  const [trimOn, setTrimOn] = useState(false)
  const autoDraft = useMemo(() => readAutoDraft(), [])
  const [saving, setSaving] = useState(false)
  const [sending, setSending] = useState<'copy' | 'save' | 'share' | null>(null)
  const [tab, setTab] = useState<Tab>(() => (initialTextLayer ? 'text' : 'view'))
  const [touched, setTouched] = useState(() => Boolean(initialTextLayer))
  const [confirmClose, setConfirmClose] = useState(false)
  const [templates, setTemplates] = useState<TextTemplate[]>(readTextTemplates)
  const [customStickers, setCustomStickers] = useState<CustomSticker[]>(readCustomStickers)
  const [customBrushes, setCustomBrushes] = useState<CustomBrush[]>(readCustomBrushes)
  const [brushTip, setBrushTip] = useState<{ src: string; aspect: number } | null>(null)
  const [stickerPickerOpen, setStickerPickerOpen] = useState(false)
  const [stickerPickerQuery, setStickerPickerQuery] = useState('')
  const [imageTick, setImageTick] = useState(0)
  const [draftPrompt, setDraftPrompt] = useState<EditorDraft | null>(null)
  const [panelWidth, setPanelWidth] = useState(() =>
    clampEditorPanelWidth(
      readPaneWidth('editor', EDITOR_PANEL_DEFAULT),
      EDITOR_PANEL_MIN,
      EDITOR_PANEL_MAX
    )
  )
  const [panelCollapsed, setPanelCollapsed] = useState(() => readEditorPanelCollapsed())
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [panMode, setPanMode] = useState(false)
  const [fitSize, setFitSize] = useState<{ width: number; height: number } | null>(null)

  const historyRef = useRef<{ past: EditorSnapshot[]; future: EditorSnapshot[] }>({
    past: [],
    future: []
  })
  const [, setHistoryTick] = useState(0)
  const coalesceRef = useRef<{ key: string; at: number } | null>(null)
  const skipWorkResetRef = useRef(false)
  const lastWorkResetRef = useRef('')
  const lastViewRef = useRef({ rotation, flipH, flipV })
  const undoRef = useRef<() => void>(() => {})
  const redoRef = useRef<() => void>(() => {})
  const requestCloseRef = useRef<() => void>(() => {})
  const uiRef = useRef({ confirmClose: false, draftPrompt: false, pickerOpen: false })

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const stickerFileRef = useRef<HTMLInputElement>(null)
  const brushFileRef = useRef<HTMLInputElement>(null)
  const panDragRef = useRef<{ startX: number; startY: number; panX: number; panY: number } | null>(
    null
  )
  const dragRef = useRef<{ id: string; offsetX: number; offsetY: number } | null>(null)
  const cropDragRef = useRef<{
    handle: CropHandleName
    startX: number
    startY: number
    startCrop: Rect
  } | null>(null)
  const mosaicDragRef = useRef(false)
  const mosaicLastRef = useRef<{ x: number; y: number } | null>(null)
  const brushDragRef = useRef<{ layerId: string; strokeIndex: number } | null>(null)
  const frameDragRef = useRef<number | null>(null)
  const curveChartRef = useRef<HTMLDivElement>(null)
  const gesturePointersRef = useRef(new Map<number, { x: number; y: number }>())
  const pinchRef = useRef<{
    startDistance: number
    startZoom: number
    startPan: { x: number; y: number }
    startMid: { x: number; y: number }
    stageCenter: { x: number; y: number }
  } | null>(null)
  const suppressToolRef = useRef(false)
  const skipDraftSaveRef = useRef(false)
  const draftPersistRef = useRef<{
    assetId: string
    state: EditorDraftState
    canSave: boolean
  } | null>(null)
  const brushHoldRef = useRef<{
    pointerId: number
    startClientX: number
    startClientY: number
    startPoint: { x: number; y: number }
    timer: number
    picked: boolean
  } | null>(null)

  useEffect(() => {
    return () => {
      if (brushHoldRef.current) window.clearTimeout(brushHoldRef.current.timer)
    }
  }, [])

  useEffect(() => {
    function isEditable(target: EventTarget | null): boolean {
      return (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement
      )
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        if (uiRef.current.draftPrompt) return
        if (uiRef.current.confirmClose) {
          setConfirmClose(false)
          return
        }
        if (uiRef.current.pickerOpen) {
          event.preventDefault()
          requestCloseRef.current()
          return
        }
        if (isEditable(event.target)) return
        event.preventDefault()
        requestCloseRef.current()
        return
      }

      if ((event.ctrlKey || event.metaKey) && !isEditable(event.target)) {
        const key = event.key.toLowerCase()
        if (key === 'z') {
          event.preventDefault()
          if (event.shiftKey) redoRef.current()
          else undoRef.current()
        } else if (key === 'y') {
          event.preventDefault()
          redoRef.current()
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  useEffect(() => {
    let disposed = false
    let loaded: ImageBitmap | null = null
    setBitmap(null)
    setGif(null)
    setFrameIndex(0)
    setFrameSelection([])
    setPlaying(false)
    setLoadError(null)

    void getOriginal(asset.id)
      .then(async (blob) => {
        if (!blob) throw new Error('missing')

        if (asset.type === 'animated') {
          const decoded = await decodeGif(blob, GIF_LIMITS)
          if (disposed) return
          if (decoded && decoded.frames.length > 1) {
            setGif(decoded)
            setFrameSelection([0])
            setPlaying(true)
            return
          }

          const frame = decoded?.frames[0]?.canvas
          if (!frame) throw new Error('decode')
          const next = await createImageBitmap(frame)
          if (disposed) {
            next.close()
            return
          }
          loaded = next
          setBitmap(next)
          return
        }

        const next = await createImageBitmap(blob)
        if (disposed) {
          next.close()
          return
        }
        loaded = next
        setBitmap(next)
      })
      .catch((error) => {
        if (!disposed) {
          setLoadError(
            error instanceof GifTooLargeError
              ? error.message
              : '原图读取失败，请返回后重试'
          )
        }
      })

    return () => {
      disposed = true
      if (loaded) loaded.close()
    }
  }, [asset.id, asset.type])

  useEffect(() => {
    let disposed = false
    setDraftPrompt(null)
    if (!autoDraft) return

    void getDraft(asset.id)
      .then((draft) => {
        if (!disposed && draft) setDraftPrompt(draft)
      })
      .catch(() => {})

    return () => {
      disposed = true
    }
  }, [asset.id, autoDraft])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage || tab !== 'view') return

    function handleWheel(event: WheelEvent) {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      setZoom((value) => clamp(value * (event.deltaY < 0 ? 1.1 : 0.9), 0.5, 3))
    }

    stage.addEventListener('wheel', handleWheel, { passive: false })
    return () => stage.removeEventListener('wheel', handleWheel)
  }, [tab])

  const staticWork = useMemo(
    () => (bitmap ? buildWorkingCanvas(bitmap, rotation, flipH, flipV) : null),
    [bitmap, rotation, flipH, flipV]
  )

  const gifWorks = useMemo(() => {
    if (!gif) return null
    return gif.frames.map((frame) => {
      if (rotation === 0 && !flipH && !flipV) return frame.canvas
      return buildWorkingCanvasFromSource(
        frame.canvas,
        gif.width,
        gif.height,
        rotation,
        flipH,
        flipV
      )
    })
  }, [gif, rotation, flipH, flipV])

  const work = gifWorks?.[0] ?? staticWork
  const previewWork = gifWorks
    ? gifWorks[Math.min(frameIndex, gifWorks.length - 1)] ?? work
    : work
  const frameThumbs = useMemo(
    () => (gifWorks ? gifWorks.map((frame) => frameThumb(frame)) : []),
    [gifWorks]
  )
  const currentFrame = gif?.frames[Math.min(frameIndex, gif.frames.length - 1)] ?? null
  const workResetKey = `${asset.id}:${rotation}:${flipH}:${flipV}:${
    gif ? 'gif' : 'static'
  }:${work ? `${work.width}x${work.height}` : 'none'}`

  useEffect(() => {
    const stage = stageRef.current
    if (!stage || !work) {
      setFitSize(null)
      return
    }

    let frame = 0

    const measure = (): void => {
      const rect = stage.getBoundingClientRect()
      const style = getComputedStyle(stage)
      const padX =
        (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0)
      const padY =
        (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0)
      const innerWidth = Math.max(80, rect.width - padX - 30)
      const innerHeight = Math.max(80, rect.height - padY - 30)
      const ratio = work.width / work.height
      let width = innerWidth
      let height = width / ratio
      if (height > innerHeight) {
        height = innerHeight
        width = height * ratio
      }
      setFitSize({
        width: Math.max(40, width),
        height: Math.max(40, height)
      })
    }

    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    })
    observer.observe(stage)
    measure()

    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [work, tab])

  useEffect(() => {
    setDelayInput(String(currentFrame?.delay ?? 100))
  }, [currentFrame, frameIndex])

  useEffect(() => {
    if (!gif) return
    setRangeStart((value) => clamp(value, 1, gif.frames.length))
    setRangeEnd((value) => clamp(value, 1, gif.frames.length))
  }, [gif])

  useEffect(() => {
    if (!gif || !playing || gif.frames.length < 2 || tab !== 'view') return
    const delay = Math.max(20, gif.frames[frameIndex]?.delay ?? 100)
    const timer = window.setTimeout(() => {
      setFrameIndex((index) => (index + 1) % gif.frames.length)
    }, delay)
    return () => window.clearTimeout(timer)
  }, [gif, playing, frameIndex, tab])

  useEffect(() => {
    if (!work) return
    if (skipWorkResetRef.current) {
      skipWorkResetRef.current = false
      lastWorkResetRef.current = workResetKey
      lastViewRef.current = { rotation, flipH, flipV }
      return
    }
    if (lastWorkResetRef.current === workResetKey) return
    lastWorkResetRef.current = workResetKey

    const viewChanged =
      lastViewRef.current.rotation !== rotation ||
      lastViewRef.current.flipH !== flipH ||
      lastViewRef.current.flipV !== flipV
    lastViewRef.current = { rotation, flipH, flipV }

    const nextPreset: ExportPreset = viewChanged ? 'original' : readDefaultExportPreset()

    setAspectMode(nextPreset === 'wechat' ? 'square' : 'free')
    setCrop(
      nextPreset === 'wechat'
        ? squareCrop(
            { x: 0, y: 0, w: work.width, h: work.height },
            work.width,
            work.height
          )
        : { x: 0, y: 0, w: work.width, h: work.height }
    )
    setCropBackup(null)
    setPreset(nextPreset)
  }, [work, workResetKey])

  useEffect(() => {
    setCropWInput(String(Math.round(crop.w)))
    setCropHInput(String(Math.round(crop.h)))
  }, [crop.w, crop.h])

  useEffect(() => {
    if (!autoDraft) return
    if ((!bitmap && !gif) || draftPrompt || !touched || skipDraftSaveRef.current) return
    const timer = window.setTimeout(() => {
      void saveDraft(asset.id, currentDraft()).catch(() => {})
    }, 800)
    return () => window.clearTimeout(timer)
  }, [
    asset.id,
    bitmap,
    gif,
    draftPrompt,
    touched,
    autoDraft,
    title,
    rotation,
    flipH,
    flipV,
    crop,
    aspectMode,
    preset,
    layers,
    mosaic
  ])

  useEffect(() => {
    draftPersistRef.current = {
      assetId: asset.id,
      state: currentDraft(),
      canSave: autoDraft && Boolean(bitmap || gif) && touched && !draftPrompt && !skipDraftSaveRef.current
    }
  }, [
    autoDraft,
    asset.id,
    bitmap,
    gif,
    touched,
    draftPrompt,
    title,
    rotation,
    flipH,
    flipV,
    crop,
    aspectMode,
    preset,
    layers,
    mosaic
  ])

  useEffect(() => {
    return () => {
      const snapshot = draftPersistRef.current
      if (!snapshot || !snapshot.canSave || skipDraftSaveRef.current) return
      void saveDraft(snapshot.assetId, snapshot.state).catch(() => {})
    }
  }, [])

  useEffect(() => {
    if (isMobile) return
    function handleResize(): void {
      const maxByWindow = Math.max(EDITOR_PANEL_MIN, window.innerWidth - EDITOR_STAGE_MIN)
      setPanelWidth((current) =>
        clampEditorPanelWidth(current, EDITOR_PANEL_MIN, Math.min(EDITOR_PANEL_MAX, maxByWindow))
      )
    }
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  const cropAspect = useMemo(() => {
    if (!work) return null
    if (aspectMode === 'free') return null
    if (aspectMode === 'original') return work.width / work.height
    if (aspectMode === 'square') return 1
    if (aspectMode === '4:3') return 4 / 3
    return 16 / 9
  }, [aspectMode, work])

  const cropInfo = { width: Math.round(crop.w), height: Math.round(crop.h) }
  const gifDuration = gif
    ? gif.frames.reduce((total, frame) => total + frame.delay, 0) / 1000
    : 0
  const frameCurveIndices = useMemo(() => {
    if (!gif) return []
    if (curveScope === 'all') return gif.frames.map((_, index) => index)
    return Array.from(
      new Set(
        frameSelection.filter((index) => index >= 0 && index < gif.frames.length)
      )
    ).sort((a, b) => a - b)
  }, [gif, curveScope, frameSelection])
  const frameCurveDelays = useMemo(
    () =>
      gif
        ? applyFrameCurve(
            gif.frames.map((frame) => frame.delay),
            frameCurveIndices,
            frameCurve,
            curveStrength,
            20,
            curvePoints
          )
        : [],
    [gif, frameCurveIndices, frameCurve, curveStrength, curvePoints]
  )
  const frameCurveTotal = totalDelay(frameCurveDelays)
  const frameCurveFps =
    frameCurveTotal > 0 ? (frameCurveDelays.length / frameCurveTotal) * 1000 : 0
  const frameCurveChanged = Boolean(
    gif && frameCurveDelays.some((delay, index) => delay !== gif.frames[index]?.delay)
  )
  const frameCurvePoints = useMemo(() => {
    if (frameCurve === 'custom') {
      return curvePoints
        .map((point, index) => {
          const x =
            curvePoints.length === 1
              ? 50
              : (index / (curvePoints.length - 1)) * 100
          const y = 38 - Math.min(1, Math.max(0, point)) * 34
          return `${x.toFixed(2)},${y.toFixed(2)}`
        })
        .join(' ')
    }
    if (frameCurveDelays.length === 0) return ''
    const max = Math.max(1, ...frameCurveDelays)
    return frameCurveDelays
      .map((delay, index) => {
        const x =
          frameCurveDelays.length === 1
            ? 50
            : (index / (frameCurveDelays.length - 1)) * 100
        const y = 38 - (Math.max(0, delay) / max) * 34
        return `${x.toFixed(2)},${y.toFixed(2)}`
      })
      .join(' ')
  }, [frameCurve, curvePoints, frameCurveDelays])
  const selectedLayer = layers.find((layer) => layer.id === selectedLayerId) ?? null
  const selectedText = selectedLayer?.kind === 'text' ? selectedLayer : null
  const selectedSticker = selectedLayer?.kind === 'sticker' ? selectedLayer : null
  const selectedImage = selectedLayer?.kind === 'image' ? selectedLayer : null
  const textLayers = layers.filter((layer) => layer.kind === 'text')
  const activeBrushLayer = useMemo((): BrushLayer | null => {
    let targets: number[] | undefined
    if (gif) {
      if (layerScope === 'current') {
        targets = [Math.min(frameIndex, gif.frames.length - 1)]
      } else if (layerScope === 'selection') {
        targets = frameSelection
          .filter((index) => index >= 0 && index < gif.frames.length)
          .sort((a, b) => a - b)
        if (targets.length === 0) targets = [Math.min(frameIndex, gif.frames.length - 1)]
      } else if (layerScope === 'range') {
        const start = clamp(Math.min(rangeStart, rangeEnd) - 1, 0, gif.frames.length - 1)
        const end = clamp(Math.max(rangeStart, rangeEnd) - 1, 0, gif.frames.length - 1)
        targets = []
        for (let index = start; index <= end; index += 1) targets.push(index)
      }
    }

    const matchesScope = (layer: BrushLayer): boolean => {
      const layerFrames = layer.frames?.length
        ? Array.from(new Set(layer.frames)).sort((a, b) => a - b)
        : null
      if (!targets) return !layerFrames
      if (!layerFrames) return false
      return (
        layerFrames.length === targets.length &&
        layerFrames.every((frame, index) => frame === targets[index])
      )
    }

    if (selectedLayer?.kind === 'brush' && matchesScope(selectedLayer)) {
      return selectedLayer
    }
    for (let index = layers.length - 1; index >= 0; index -= 1) {
      const layer = layers[index]
      if (layer.kind === 'brush' && matchesScope(layer)) return layer
    }
    return null
  }, [layers, selectedLayer, gif, frameIndex, layerScope, rangeStart, rangeEnd, frameSelection])
  const canUndo = historyRef.current.past.length > 0
  const canRedo = historyRef.current.future.length > 0

  const layerImageSources = useMemo(() => {
    const sources = new Set<string>()
    for (const layer of layers) {
      if (layer.kind === 'image') {
        sources.add(layer.src)
      } else if (layer.kind === 'brush') {
        for (const stroke of layer.strokes) {
          if (stroke.tip) sources.add(stroke.tip)
        }
      }
    }
    return Array.from(sources)
  }, [layers])

  useEffect(() => {
    const missing = layerImageSources.filter((src) => !cachedImage(src))
    if (missing.length === 0) return

    let cancelled = false
    void Promise.all(missing.map((src) => loadImageSource(src).catch(() => null))).then(() => {
      if (!cancelled) setImageTick((value) => value + 1)
    })
    return () => {
      cancelled = true
    }
  }, [layerImageSources])

  const pickerAssets = useMemo(() => {
    const query = stickerPickerQuery.trim().toLowerCase()
    return assets
      .filter((asset) => !asset.deletedAt)
      .filter((asset) => {
        if (!query) return true
        return (
          asset.name.toLowerCase().includes(query) ||
          (asset.tags ?? []).some((tag) => tag.toLowerCase().includes(query))
        )
      })
      .slice(0, 80)
  }, [assets, stickerPickerQuery])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!work || !previewWork || !canvas) return
    if (tab === 'crop') {
      drawCropEditor(canvas, work, crop)
    } else {
      drawEditor(
        canvas,
        previewWork,
        {
          crop,
          layers,
          mosaic,
          selectedLayerId,
          rotation,
          flipH,
          flipV,
          images: imageCacheMap()
        },
        900,
        gif ? frameIndex : undefined
      )
    }
  }, [
    work,
    previewWork,
    crop,
    layers,
    mosaic,
    selectedLayerId,
    rotation,
    flipH,
    flipV,
    tab,
    gif,
    frameIndex,
    imageTick
  ])

  function currentDraft(): EditorDraftState {
    return {
      title,
      rotation,
      flipH,
      flipV,
      crop: { ...crop },
      aspectMode,
      preset,
      layers: structuredClone(layers),
      mosaic: structuredClone(mosaic)
    }
  }

  function currentSnapshot(): EditorSnapshot {
    return {
      ...currentDraft(),
      selectedLayerId,
      gif,
      frameIndex,
      frameSelection: [...frameSelection]
    }
  }

  function applySnapshot(snapshot: EditorSnapshot | EditorDraftState): void {
    const viewChanged =
      snapshot.rotation !== rotation || snapshot.flipH !== flipH || snapshot.flipV !== flipV

    skipWorkResetRef.current = viewChanged
    setTitle(snapshot.title)
    setRotation(snapshot.rotation)
    setFlipH(snapshot.flipH)
    setFlipV(snapshot.flipV)
    setCrop({ ...snapshot.crop })
    setAspectMode(snapshot.aspectMode)
    setPreset(snapshot.preset)
    setLayers(structuredClone(snapshot.layers))
    setMosaic(structuredClone(snapshot.mosaic))
    setSelectedLayerId(snapshot.selectedLayerId ?? null)
    setCropBackup(null)

    if ('gif' in snapshot) {
      const nextGif = snapshot.gif
      setGif(nextGif)
      setFrameIndex(
        nextGif ? Math.min(snapshot.frameIndex, nextGif.frames.length - 1) : 0
      )
      setFrameSelection(
        nextGif
          ? snapshot.frameSelection.filter(
              (frame) => frame >= 0 && frame < nextGif.frames.length
            )
          : []
      )
    }
  }

  function pushHistory(key?: string): void {
    const now = Date.now()
    if (key && coalesceRef.current?.key === key && now - coalesceRef.current.at < 900) {
      coalesceRef.current.at = now
      return
    }

    const past = historyRef.current.past
    past.push(currentSnapshot())
    if (past.length > 50) past.shift()
    historyRef.current.future = []
    coalesceRef.current = key ? { key, at: now } : null
    setTouched(true)
    setHistoryTick((value) => value + 1)
  }

  function undo(): void {
    const entry = historyRef.current.past.pop()
    if (!entry) return

    historyRef.current.future.push(currentSnapshot())
    if (historyRef.current.future.length > 50) historyRef.current.future.shift()
    applySnapshot(entry)
    coalesceRef.current = null
    setHistoryTick((value) => value + 1)
  }

  function redo(): void {
    const entry = historyRef.current.future.pop()
    if (!entry) return

    historyRef.current.past.push(currentSnapshot())
    if (historyRef.current.past.length > 50) historyRef.current.past.shift()
    applySnapshot(entry)
    coalesceRef.current = null
    setHistoryTick((value) => value + 1)
  }

  function currentFrameIndex(): number {
    if (!gif) return 0
    return Math.min(frameIndex, gif.frames.length - 1)
  }

  function rangeFrameIndices(): number[] {
    if (!gif) return []
    const start = clamp(Math.min(rangeStart, rangeEnd) - 1, 0, gif.frames.length - 1)
    const end = clamp(Math.max(rangeStart, rangeEnd) - 1, 0, gif.frames.length - 1)
    const frames: number[] = []
    for (let index = start; index <= end; index += 1) frames.push(index)
    return frames
  }

  function scopedFrames(): number[] | undefined {
    if (!gif || layerScope === 'all') return undefined
    if (layerScope === 'current') return [currentFrameIndex()]
    if (layerScope === 'selection') {
      const selected = frameSelection
        .filter((index) => index >= 0 && index < gif.frames.length)
        .sort((a, b) => a - b)
      return selected.length > 0 ? selected : [currentFrameIndex()]
    }
    return rangeFrameIndices()
  }

  function chooseScope(scope: 'all' | 'current' | 'range' | 'selection'): void {
    setLayerScope(scope)
    if (scope !== 'range' || !gif) return
    if (rangeStart === 1 && rangeEnd === 1) {
      const start = currentFrameIndex()
      setRangeStart(start + 1)
      setRangeEnd(Math.min(start + 10, gif.frames.length - 1) + 1)
    }
  }

  function updateRangeStart(value: number): void {
    if (!gif || !Number.isFinite(value)) return
    setRangeStart(clamp(Math.round(value), 1, gif.frames.length))
  }

  function updateRangeEnd(value: number): void {
    if (!gif || !Number.isFinite(value)) return
    setRangeEnd(clamp(Math.round(value), 1, gif.frames.length))
  }

  function focusFrame(frames?: number[]): void {
    if (!gif || !frames?.length) return
    if (frames.includes(currentFrameIndex())) return
    setPlaying(false)
    setFrameIndex(clamp(frames[0], 0, gif.frames.length - 1))
  }

  function ensureFrameInScope(): void {
    if (!gif) return
    const frames = scopedFrames()
    if (!frames?.length || frames.includes(currentFrameIndex())) return
    focusFrame(frames)
    notify(`当前帧不在标注范围，已切到第 ${frames[0] + 1} 帧`)
  }

  function goToFrame(index: number): void {
    if (!gif) return
    const target = clamp(index, 0, gif.frames.length - 1)
    setPlaying(false)
    setFrameIndex(target)
    setFrameSelection([target])

    if (selectedLayerId) {
      const layer = layers.find((item) => item.id === selectedLayerId)
      if (layer && !layerOnFrame(layer.frames, target)) setSelectedLayerId(null)
    }
  }

  function selectFrame(
    index: number,
    event?: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }
  ): void {
    if (!gif) return
    const target = clamp(index, 0, gif.frames.length - 1)
    setPlaying(false)
    setFrameIndex(target)

    if (event?.shiftKey) {
      const anchor = frameIndex
      const start = Math.min(anchor, target)
      const end = Math.max(anchor, target)
      const range: number[] = []
      for (let item = start; item <= end; item += 1) range.push(item)
      setFrameSelection(range)
      return
    }

    if (event?.ctrlKey || event?.metaKey) {
      setFrameSelection((prev) => {
        const next = prev.includes(target)
          ? prev.filter((item) => item !== target)
          : [...prev, target].sort((a, b) => a - b)
        return next.length > 0 ? next : [target]
      })
      return
    }

    setFrameSelection([target])
  }

  function remapFrameAnnotations(mapper: (frames: number[]) => number[]): void {
    const nextLayers: Layer[] = []
    for (const layer of layers) {
      if (!layer.frames?.length) {
        nextLayers.push(layer)
        continue
      }
      const next = Array.from(new Set(mapper(layer.frames))).sort((a, b) => a - b)
      if (next.length === 0) continue
      nextLayers.push({ ...layer, frames: next })
    }
    setLayers(nextLayers)
    if (selectedLayerId && !nextLayers.some((layer) => layer.id === selectedLayerId)) {
      setSelectedLayerId(null)
    }

    const nextStrokes: MosaicStroke[] = []
    for (const stroke of mosaic.strokes) {
      if (!stroke.frames?.length) {
        nextStrokes.push(stroke)
        continue
      }
      const next = Array.from(new Set(mapper(stroke.frames))).sort((a, b) => a - b)
      if (next.length === 0) continue
      nextStrokes.push({ ...stroke, frames: next })
    }
    setMosaic({ ...mosaic, strokes: nextStrokes })
  }

  function duplicateFrame(): void {
    if (!gif) return
    const index = currentFrameIndex()
    const source = gif.frames[index]
    if (!source) return

    pushHistory()
    const frames = [
      ...gif.frames.slice(0, index + 1),
      { canvas: cloneCanvas(source.canvas), delay: source.delay },
      ...gif.frames.slice(index + 1)
    ]
    setGif({ ...gif, frames })
    remapFrameAnnotations((list) =>
      list.flatMap((frame) =>
        frame === index ? [frame, frame + 1] : frame > index ? [frame + 1] : [frame]
      )
    )
    setFrameIndex(index + 1)
    setFrameSelection([index + 1])
    setPlaying(false)
  }

  function deleteFrame(): void {
    if (!gif) return
    if (gif.frames.length <= 1) {
      notify('至少要保留一帧')
      return
    }
    const index = currentFrameIndex()
    pushHistory()
    const frames = gif.frames.filter((_, item) => item !== index)
    setGif({ ...gif, frames })
    remapFrameAnnotations((list) =>
      list.filter((frame) => frame !== index).map((frame) => (frame > index ? frame - 1 : frame))
    )
    setFrameIndex(Math.min(index, frames.length - 1))
    setFrameSelection((prev) => {
      const next = prev
        .filter((frame) => frame !== index)
        .map((frame) => (frame > index ? frame - 1 : frame))
      return next.length > 0 ? next : [Math.min(index, frames.length - 1)]
    })
    setPlaying(false)
  }

  function moveFrame(delta: number): void {
    if (!gif) return
    const source = currentFrameIndex()
    const target = source + delta
    if (target < 0 || target >= gif.frames.length) return

    pushHistory()
    const frames = [...gif.frames]
    ;[frames[source], frames[target]] = [frames[target], frames[source]]
    setGif({ ...gif, frames })
    remapFrameAnnotations((list) =>
      list.map((frame) =>
        frame === source ? target : frame === target ? source : frame
      )
    )
    setFrameIndex(target)
    setFrameSelection((prev) =>
      prev.map((frame) =>
        frame === source ? target : frame === target ? source : frame
      )
    )
    setPlaying(false)
  }

  function reorderFrame(from: number, to: number): void {
    if (!gif) return
    const count = gif.frames.length
    if (from < 0 || from >= count || to < 0 || to >= count || from === to) return

    pushHistory()
    const frames = [...gif.frames]
    const [moved] = frames.splice(from, 1)
    frames.splice(to, 0, moved)

    const order = Array.from({ length: count }, (_, index) => index)
    const [movedIndex] = order.splice(from, 1)
    order.splice(to, 0, movedIndex)
    const oldToNew = new Map(order.map((oldIndex, newIndex) => [oldIndex, newIndex]))

    setGif({ ...gif, frames })
    remapFrameAnnotations((list) =>
      list.map((frame) => oldToNew.get(frame) ?? frame)
    )
    setFrameSelection((prev) =>
      prev
        .map((frame) => oldToNew.get(frame) ?? frame)
        .sort((a, b) => a - b)
    )
    setFrameIndex(oldToNew.get(from) ?? to)
    setPlaying(false)
  }

  function updateFrameDelay(value: number): void {
    if (!gif) return
    const delay = clamp(Math.round(value), 20, 2000)
    if (delay === currentFrame?.delay) {
      setDelayInput(String(delay))
      return
    }
    pushHistory()
    setGif({
      ...gif,
      frames: gif.frames.map((frame, index) =>
        index === currentFrameIndex() ? { ...frame, delay } : frame
      )
    })
  }

  function commitFrameDelay(): void {
    const value = Number(delayInput)
    if (!Number.isFinite(value)) {
      setDelayInput(String(currentFrame?.delay ?? 100))
      return
    }
    updateFrameDelay(value)
  }

  function applyDelayToAll(): void {
    if (!gif) return
    const delay = gif.frames[currentFrameIndex()]?.delay
    if (!delay) return
    pushHistory()
    setGif({ ...gif, frames: gif.frames.map((frame) => ({ ...frame, delay })) })
  }

  function updateCurveHandle(index: number, clientY: number): void {
    const box = curveChartRef.current
    if (!box) return
    const rect = box.getBoundingClientRect()
    if (rect.height <= 0) return
    const fraction = (clientY - rect.top) / rect.height
    // 图表有效高度是 34/40，从 38 到 4；换算回 0–1 的控制点值。
    const value = Math.min(1, Math.max(0, (0.95 - fraction) / 0.85))
    setCurvePoints((prev) =>
      prev.map((point, pointIndex) => (pointIndex === index ? value : point))
    )
  }

  function applyCurveToTimeline(): void {
    if (!gif || frameCurveIndices.length < 2) return
    if (!frameCurveChanged) {
      notify('帧时长没有变化')
      return
    }
    pushHistory()
    setPlaying(false)
    setGif({
      ...gif,
      frames: gif.frames.map((frame, index) => ({
        ...frame,
        delay: frameCurveDelays[index] ?? frame.delay
      }))
    })
    notify(
      `已把「${frameCurveLabel(frameCurve)}」应用到 ${frameCurveIndices.length} 帧`
    )
  }

  function setLayerFrames(id: string, frames?: number[]): void {
    pushHistory()
    setLayers((prev) =>
      prev.map((layer) => (layer.id === id ? { ...layer, frames } : layer))
    )
  }

  function requestClose(): void {
    if (stickerPickerOpen) {
      setStickerPickerOpen(false)
      return
    }
    if (!touched) {
      onClose()
      return
    }
    setConfirmClose(true)
  }

  function togglePanelCollapsed(): void {
    setPanelCollapsed((value) => {
      const next = !value
      saveEditorPanelCollapsed(next)
      return next
    })
  }

  function startPanelResize(event: PointerEvent<HTMLDivElement>): void {
    if (isMobile) return
    event.preventDefault()
    const startX = event.clientX
    const startWidth = panelWidth
    let nextWidth = startWidth
    const onMove = (moveEvent: WindowEventMap['pointermove']): void => {
      const maxByWindow = Math.max(EDITOR_PANEL_MIN, window.innerWidth - EDITOR_STAGE_MIN)
      nextWidth = clampEditorPanelWidth(
        startWidth - (moveEvent.clientX - startX),
        EDITOR_PANEL_MIN,
        Math.min(EDITOR_PANEL_MAX, maxByWindow)
      )
      setPanelWidth(nextWidth)
    }
    const onUp = (): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      document.body.classList.remove('resizing')
      savePaneWidth('editor', nextWidth)
    }
    document.body.classList.add('resizing')
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  function resetPanelWidth(): void {
    setPanelWidth(EDITOR_PANEL_DEFAULT)
    savePaneWidth('editor', EDITOR_PANEL_DEFAULT)
  }

  async function saveDraftAndClose(): Promise<void> {
    try {
      await saveDraft(asset.id, currentDraft())
      skipDraftSaveRef.current = true
      setConfirmClose(false)
      notify('已保存编辑草稿，下次打开可继续')
      onClose()
    } catch {
      notify('草稿保存失败，请重试')
    }
  }

  undoRef.current = undo
  redoRef.current = redo
  requestCloseRef.current = requestClose
  uiRef.current.confirmClose = confirmClose
  uiRef.current.draftPrompt = draftPrompt !== null
  uiRef.current.pickerOpen = stickerPickerOpen

  function selectTab(next: Tab): void {
    if (next === 'crop' && tab !== 'crop') {
      setCropBackup({ crop, aspectMode })
    }
    if (next !== 'mosaic') setMosaicActive(false)
    if (next !== 'view') setPanMode(false)
    if (next === 'brush' && selectedLayer && selectedLayer.kind !== 'brush') {
      setSelectedLayerId(null)
    }
    if (next !== 'brush') setEyedropper(false)
    setTab(next)
  }

  function fitCanvas(): void {
    setZoom(1)
    setPan({ x: 0, y: 0 })
    setPanMode(false)
  }

  function rotateBy(delta: number): void {
    pushHistory()
    setRotation((prev) => (((prev + delta) % 360) + 360) % 360)
  }

  function toggleFlipH(): void {
    pushHistory()
    setFlipH((value) => !value)
  }

  function toggleFlipV(): void {
    pushHistory()
    setFlipV((value) => !value)
  }

  function resetView(): void {
    pushHistory()
    setRotation(0)
    setFlipH(false)
    setFlipV(false)
    if (work) setCrop({ x: 0, y: 0, w: work.width, h: work.height })
    setAspectMode('free')
    setPreset('original')
  }

  function chooseAspect(mode: AspectMode): void {
    if (!work) return
    pushHistory()
    setAspectMode(mode)
    if (mode === 'free') {
      setPreset('original')
      return
    }

    const aspect =
      mode === 'original'
        ? work.width / work.height
        : mode === 'square'
          ? 1
          : mode === '4:3'
            ? 4 / 3
            : 16 / 9
    const centerX = crop.x + crop.w / 2
    const centerY = crop.y + crop.h / 2
    setCrop(aspectCrop(work.width, work.height, aspect, centerX, centerY))
    if (aspect !== 1) setPreset('original')
  }

  function choosePreset(next: ExportPreset): void {
    pushHistory()
    setPreset(next)
    if (next === 'wechat' && work) {
      setAspectMode('square')
      setCrop(squareCrop(crop, work.width, work.height))
    }
  }

  function resetCrop(): void {
    if (!work) return
    pushHistory()
    setAspectMode('free')
    setCrop({ x: 0, y: 0, w: work.width, h: work.height })
  }

  function cancelCrop(): void {
    if (cropBackup) {
      setCrop(cropBackup.crop)
      setAspectMode(cropBackup.aspectMode)
    }
    setTab('view')
  }

  function applyCropSize(axis: 'w' | 'h'): void {
    if (!work) return
    const rawW = Number.parseInt(cropWInput, 10)
    const rawH = Number.parseInt(cropHInput, 10)
    let w = Number.isFinite(rawW) ? rawW : Math.round(crop.w)
    let h = Number.isFinite(rawH) ? rawH : Math.round(crop.h)

    w = clamp(w, 16, work.width)
    h = clamp(h, 16, work.height)

    if (cropAspect) {
      if (axis === 'w') h = w / cropAspect
      else w = h * cropAspect
      if (h > work.height) {
        h = work.height
        w = h * cropAspect
      }
      if (w > work.width) {
        w = work.width
        h = w / cropAspect
      }
      if (h < 16) {
        h = 16
        w = h * cropAspect
      }
      if (w < 16) {
        w = 16
        h = w / cropAspect
      }
    }

    const centerX = crop.x + crop.w / 2
    const centerY = crop.y + crop.h / 2
    const next: Rect = {
      x: clamp(centerX - w / 2, 0, work.width - w),
      y: clamp(centerY - h / 2, 0, work.height - h),
      w,
      h
    }

    pushHistory()
    setCrop(next)
    setCropWInput(String(Math.round(next.w)))
    setCropHInput(String(Math.round(next.h)))
  }

  function handleTitleChange(value: string): void {
    pushHistory('title')
    setTitle(value)
  }

  function addText(): void {
    pushHistory()
    const textCount = layers.filter((layer) => layer.kind === 'text').length
    const spots = [
      { x: 0.5, y: 0.5 },
      { x: 0.5, y: 0.66 },
      { x: 0.5, y: 0.34 },
      { x: 0.5, y: 0.58 }
    ]
    const spot = spots[textCount % spots.length]
    const frames = scopedFrames()
    const layer: TextLayer = {
      id: crypto.randomUUID(),
      kind: 'text',
      text: '在这里输入',
      x: spot.x,
      y: spot.y,
      size: 0.12,
      color: '#ffffff',
      strokeColor: '#000000',
      strokeWidth: 0.01,
      align: 'center',
      fontFamily: DEFAULT_FONT_FAMILY,
      lineHeight: 1.25,
      background: '',
      wrapWidth: 0.86,
      rotation: 0,
      visible: true,
      locked: false,
      frames
    }
    setLayers((prev) => [...prev, layer])
    setSelectedLayerId(layer.id)
    focusFrame(frames)
    setTab('text')
  }

  function saveSelectedAsTemplate(): void {
    if (!selectedText) return

    const style: TextTemplateLayer = {
      kind: 'text',
      text: selectedText.text,
      x: selectedText.x,
      y: selectedText.y,
      size: selectedText.size,
      color: selectedText.color,
      strokeColor: selectedText.strokeColor,
      strokeWidth: selectedText.strokeWidth,
      align: selectedText.align,
      fontFamily: selectedText.fontFamily,
      lineHeight: selectedText.lineHeight,
      background: selectedText.background,
      wrapWidth: selectedText.wrapWidth,
      rotation: selectedText.rotation
    }
    const name = selectedText.text.trim().slice(0, 12) || `文字模板 ${templates.length + 1}`
    setTemplates(saveTextTemplate(style, name))
    notify(`已存为模板「${name}」`)
  }

  function applyTextTemplate(template: TextTemplate): void {
    pushHistory()
    const frames = scopedFrames()
    const layer: TextLayer = {
      ...template.layer,
      id: crypto.randomUUID(),
      visible: true,
      locked: false,
      frames
    }
    setLayers((prev) => [...prev, layer])
    setSelectedLayerId(layer.id)
    focusFrame(frames)
    setTab('text')
  }

  function removeTextTemplate(template: TextTemplate): void {
    setTemplates(deleteTextTemplate(template.id))
  }

  function restoreDraft(draft: EditorDraft): void {
    applySnapshot(draft.state)
    if (!work) skipWorkResetRef.current = true
    setTouched(true)
    setDraftPrompt(null)
    notify('已恢复上次的编辑草稿')
  }

  function discardDraft(draft: EditorDraft): void {
    void deleteDraft(draft.assetId).catch(() => {})
    setDraftPrompt(null)
  }

  function addSticker(kind: StickerKind): void {
    pushHistory()
    const stickerCount = layers.filter(
      (layer) => layer.kind === 'sticker' || layer.kind === 'image'
    ).length
    const spots = [
      { x: 0.62, y: 0.56 },
      { x: 0.4, y: 0.62 },
      { x: 0.58, y: 0.4 },
      { x: 0.42, y: 0.44 }
    ]
    const spot = spots[stickerCount % spots.length]
    const frames = scopedFrames()
    const layer: StickerLayer = {
      id: crypto.randomUUID(),
      kind: 'sticker',
      sticker: kind,
      x: spot.x,
      y: spot.y,
      size: kind === 'circle' ? 0.3 : 0.22,
      rotation: 0,
      color: '#ffffff',
      strokeColor: '#111111',
      strokeWidth: 0.012,
      visible: true,
      locked: false,
      frames
    }
    setLayers((prev) => [...prev, layer])
    setSelectedLayerId(layer.id)
    focusFrame(frames)
    setTab('sticker')
  }

  function addImageSticker(src: string, aspect: number, name: string): void {
    pushHistory()
    const stickerCount = layers.filter(
      (layer) => layer.kind === 'sticker' || layer.kind === 'image'
    ).length
    const spots = [
      { x: 0.62, y: 0.56 },
      { x: 0.4, y: 0.62 },
      { x: 0.58, y: 0.4 },
      { x: 0.42, y: 0.44 }
    ]
    const spot = spots[stickerCount % spots.length]
    const frames = scopedFrames()
    const layer: ImageLayer = {
      id: crypto.randomUUID(),
      kind: 'image',
      src,
      aspect: aspect > 0 ? aspect : 1,
      size: 0.34,
      name,
      x: spot.x,
      y: spot.y,
      rotation: 0,
      visible: true,
      locked: false,
      frames
    }
    setLayers((prev) => [...prev, layer])
    setSelectedLayerId(layer.id)
    focusFrame(frames)
    setTab('sticker')
  }

  async function importStickerFile(file: File): Promise<void> {
    try {
      const { src, aspect } = await imageAssetFromBlob(file, STICKER_IMAGE_MAX_SIDE)
      const name = imageNameFromFile(file.name)
      addImageSticker(src, aspect, name)
      setCustomStickers(addCustomSticker({ name, src, aspect }))
      notify('已把图片加为贴纸')
    } catch {
      notify('这张图片无法作为贴纸，换一张试试')
    } finally {
      if (stickerFileRef.current) stickerFileRef.current.value = ''
    }
  }

  async function useLibrarySticker(asset: Asset): Promise<void> {
    try {
      const blob = await getOriginal(asset.id)
      if (!blob) throw new Error('missing')
      const { src, aspect } = await imageAssetFromBlob(blob, STICKER_IMAGE_MAX_SIDE)
      const name = asset.name.replace(/\.[^.]+$/, '').slice(0, 24) || '图库贴纸'
      addImageSticker(src, aspect, name)
      setCustomStickers(addCustomSticker({ name, src, aspect }))
      setStickerPickerOpen(false)
      notify('已从图库加入贴纸')
    } catch {
      notify('读取这张表情失败')
    }
  }

  async function importBrushFile(file: File): Promise<void> {
    try {
      const { src, aspect } = await imageAssetFromBlob(file, BRUSH_IMAGE_MAX_SIDE)
      const name = imageNameFromFile(file.name)
      setBrushTip({ src, aspect })
      setBrushTool('free')
      setEyedropper(false)
      setCustomBrushes(
        addCustomBrush({
          name,
          tip: src,
          aspect,
          color: paintColor,
          size: paintSize,
          opacity: paintOpacity
        })
      )
      notify('已添加自定义笔刷')
    } catch {
      notify('这张图片无法作为笔刷，换一张试试')
    } finally {
      if (brushFileRef.current) brushFileRef.current.value = ''
    }
  }

  function applyCustomBrush(brush: CustomBrush): void {
    setBrushTip({ src: brush.tip, aspect: brush.aspect })
    setPaintColor(brush.color)
    setPaintSize(clamp(brush.size, 0.005, 0.16))
    setPaintOpacity(clamp(brush.opacity, 0.1, 1))
    setBrushTool('free')
    setEyedropper(false)
  }

  function saveCurrentBrush(): void {
    if (!brushTip) {
      notify('先导入一张笔刷图片')
      return
    }
    setCustomBrushes(
      addCustomBrush({
        name: `笔刷 ${customBrushes.length + 1}`,
        tip: brushTip.src,
        aspect: brushTip.aspect,
        color: paintColor,
        size: paintSize,
        opacity: paintOpacity
      })
    )
    notify('已保存当前笔刷')
  }

  function updateText(
    patch: Partial<Omit<TextLayer, 'id' | 'kind'>>,
    key: string
  ): void {
    if (!selectedText) return
    pushHistory(key)
    setLayers((prev) =>
      prev.map((layer) =>
        layer.id === selectedText.id && layer.kind === 'text' ? { ...layer, ...patch } : layer
      )
    )
  }

  function updateSticker(
    patch: Partial<Omit<StickerLayer, 'id' | 'kind'>>,
    key: string
  ): void {
    if (!selectedSticker) return
    pushHistory(key)
    setLayers((prev) =>
      prev.map((layer) =>
        layer.id === selectedSticker.id && layer.kind === 'sticker'
          ? { ...layer, ...patch }
          : layer
      )
    )
  }

  function updateImage(
    patch: Partial<Omit<ImageLayer, 'id' | 'kind'>>,
    key: string
  ): void {
    if (!selectedImage) return
    pushHistory(key)
    setLayers((prev) =>
      prev.map((layer) =>
        layer.id === selectedImage.id && layer.kind === 'image'
          ? { ...layer, ...patch }
          : layer
      )
    )
  }

  function removeLayer(id: string): void {
    pushHistory()
    setLayers((prev) => prev.filter((layer) => layer.id !== id))
    setSelectedLayerId((current) => (current === id ? null : current))
  }

  function toggleLayerVisible(id: string): void {
    pushHistory()
    setLayers((prev) =>
      prev.map((layer) =>
        layer.id === id ? { ...layer, visible: !layer.visible } : layer
      )
    )
  }

  function toggleLayerLock(id: string): void {
    pushHistory()
    setLayers((prev) =>
      prev.map((layer) => (layer.id === id ? { ...layer, locked: !layer.locked } : layer))
    )
  }

  function moveLayer(id: string, direction: 1 | -1): void {
    const index = layers.findIndex((layer) => layer.id === id)
    const target = index + direction
    if (index < 0 || target < 0 || target >= layers.length) return

    pushHistory()
    setLayers((prev) => {
      const next = [...prev]
      const [item] = next.splice(index, 1)
      next.splice(target, 0, item)
      return next
    })
  }

  function clearMosaic(): void {
    if (mosaic.strokes.length === 0) return
    pushHistory()
    setMosaic((prev) => ({ ...prev, strokes: [] }))
  }

  function updateMosaicBlockSize(value: number): void {
    pushHistory('mosaic-block')
    setMosaic((prev) => ({ ...prev, blockSize: value }))
  }

  function clearBrush(): void {
    if (!activeBrushLayer || activeBrushLayer.strokes.length === 0) return
    pushHistory()
    setLayers((prev) =>
      prev.map((layer) =>
        layer.id === activeBrushLayer.id && layer.kind === 'brush'
          ? { ...layer, strokes: [] }
          : layer
      )
    )
  }

  function addBrushLayer(): void {
    pushHistory()
    const frames = scopedFrames()
    const layer: BrushLayer = {
      id: crypto.randomUUID(),
      kind: 'brush',
      strokes: [],
      x: 0.5,
      y: 0.5,
      rotation: 0,
      visible: true,
      locked: false,
      frames
    }
    setLayers((prev) => [...prev, layer])
    setSelectedLayerId(layer.id)
    focusFrame(frames)
  }

  function pointFromClient(
    clientX: number,
    clientY: number,
    canvas: HTMLCanvasElement
  ): { x: number; y: number } {
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((clientX - rect.left) / rect.width) * canvas.width,
      y: ((clientY - rect.top) / rect.height) * canvas.height
    }
  }

  function pointFromEvent(event: PointerEvent<HTMLCanvasElement>) {
    return pointFromClient(event.clientX, event.clientY, event.currentTarget)
  }

  function capturePointer(canvas: HTMLCanvasElement, pointerId: number): void {
    try {
      canvas.setPointerCapture(pointerId)
    } catch {
      // 指针可能已经释放，忽略即可
    }
  }

  function clearBrushHold(): void {
    const hold = brushHoldRef.current
    if (hold) window.clearTimeout(hold.timer)
    brushHoldRef.current = null
  }

  function beginPinch(canvas: HTMLCanvasElement): void {
    const points = Array.from(gesturePointersRef.current.values())
    if (points.length < 2) return
    const [first, second] = points
    const distance = Math.max(1, Math.hypot(first.x - second.x, first.y - second.y))
    const mid = { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 }
    const rect = stageRef.current?.getBoundingClientRect()
    pinchRef.current = {
      startDistance: distance,
      startZoom: zoom,
      startPan: { x: pan.x, y: pan.y },
      startMid: mid,
      stageCenter: rect
        ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
        : mid
    }
    suppressToolRef.current = true
    clearBrushHold()
    dragRef.current = null
    cropDragRef.current = null
    mosaicDragRef.current = false
    mosaicLastRef.current = null
    brushDragRef.current = null
    panDragRef.current = null
    capturePointer(canvas, firstPointerId())
  }

  function firstPointerId(): number {
    return gesturePointersRef.current.keys().next().value ?? 0
  }

  function updatePinch(): void {
    const pinch = pinchRef.current
    const points = Array.from(gesturePointersRef.current.values())
    if (!pinch || points.length < 2) return

    const [first, second] = points
    const distance = Math.max(1, Math.hypot(first.x - second.x, first.y - second.y))
    const mid = { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 }
    const nextZoom = clamp((pinch.startZoom * distance) / pinch.startDistance, 0.5, 3)
    const ratio = nextZoom / pinch.startZoom

    setZoom(nextZoom)
    setPan({
      x:
        mid.x -
        pinch.stageCenter.x -
        (pinch.startMid.x - pinch.stageCenter.x - pinch.startPan.x) * ratio,
      y:
        mid.y -
        pinch.stageCenter.y -
        (pinch.startMid.y - pinch.stageCenter.y - pinch.startPan.y) * ratio
    })
  }

  function paintMosaicPoint(point: { x: number; y: number }, canvas: HTMLCanvasElement): void {
    if (!work) return

    const workX = crop.x + (point.x / canvas.width) * crop.w
    const workY = crop.y + (point.y / canvas.height) * crop.h
    const workPoint = {
      x: workX / work.width,
      y: workY / work.height,
      r: brushSize
    }

    const last = mosaicLastRef.current
    if (last) {
      const minWork = Math.min(work.width, work.height)
      const distance = Math.hypot(workPoint.x - last.x, workPoint.y - last.y) * minWork
      if (distance < brushSize * minWork * 0.35) return
    }

    mosaicLastRef.current = { x: workPoint.x, y: workPoint.y }
    const source = mosaicWorkToSource(workPoint, rotation, flipH, flipV)
    const frames = scopedFrames()
    setMosaic((prev) => ({
      ...prev,
      strokes: [...prev.strokes, frames ? { ...source, frames } : source]
    }))
  }

  function canvasToWorkPoint(
    point: { x: number; y: number },
    canvas: HTMLCanvasElement
  ): { x: number; y: number } | null {
    if (!work) return null
    return {
      x: (crop.x + (point.x / canvas.width) * crop.w) / work.width,
      y: (crop.y + (point.y / canvas.height) * crop.h) / work.height
    }
  }

  function pickColorAt(
    point: { x: number; y: number },
    canvas: HTMLCanvasElement
  ): string | null {
    const ctx = canvas.getContext('2d')
    if (!ctx) return null

    const x = Math.floor(clamp(point.x, 0, canvas.width - 1))
    const y = Math.floor(clamp(point.y, 0, canvas.height - 1))
    const data = ctx.getImageData(x, y, 1, 1).data
    if (data[3] === 0) return null

    return `#${[data[0], data[1], data[2]]
      .map((value) => value.toString(16).padStart(2, '0'))
      .join('')}`
  }

  function pressureOf(event: PointerEvent<HTMLCanvasElement>): number | undefined {
    if (event.pointerType !== 'pen') return undefined
    const raw = event.pressure
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return undefined
    return Math.max(0.25, Math.min(1.6, 0.35 + raw * 1.15))
  }

  function startBrushStroke(
    point: { x: number; y: number },
    canvas: HTMLCanvasElement,
    pointerId: number,
    pressure?: number
  ): void {
    if (!work) return
    ensureFrameInScope()

    const workPoint = canvasToWorkPoint(point, canvas)
    if (!workPoint) return

    const target = activeBrushLayer
    if (target?.locked) {
      notify('画笔图层已锁定，去「图层」页解锁')
      return
    }

    pushHistory()
    const { x, y } = mosaicWorkToSource({ ...workPoint, r: 0 }, rotation, flipH, flipV)
    const tip = brushTool === 'free' ? brushTip : null
    const stroke: BrushStroke = {
      tool: brushTool,
      color: paintColor,
      size: paintSize,
      opacity: paintOpacity,
      points: [
        pressure !== undefined ? { x, y, pressure } : { x, y },
        pressure !== undefined ? { x, y, pressure } : { x, y }
      ],
      tip: tip?.src,
      tipAspect: tip?.aspect
    }

    if (target) {
      brushDragRef.current = { layerId: target.id, strokeIndex: target.strokes.length }
      setLayers((prev) =>
        prev.map((layer) =>
          layer.id === target.id && layer.kind === 'brush'
            ? { ...layer, strokes: [...layer.strokes, stroke] }
            : layer
        )
      )
    } else {
      const layer: BrushLayer = {
        id: crypto.randomUUID(),
        kind: 'brush',
        strokes: [stroke],
        x: 0.5,
        y: 0.5,
        rotation: 0,
        visible: true,
        locked: false,
        frames: scopedFrames()
      }
      brushDragRef.current = { layerId: layer.id, strokeIndex: 0 }
      setLayers((prev) => [...prev, layer])
      setSelectedLayerId(layer.id)
    }

    capturePointer(canvas, pointerId)
  }

  function handlePointerDown(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = event.currentTarget
    const isTouch = event.pointerType === 'touch'

    if (isTouch) {
      gesturePointersRef.current.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY
      })
      if (suppressToolRef.current) {
        capturePointer(canvas, event.pointerId)
        return
      }
      if (gesturePointersRef.current.size === 2) {
        capturePointer(canvas, event.pointerId)
        beginPinch(canvas)
        return
      }
    }

    if (tab === 'view' && panMode) {
      panDragRef.current = {
        startX: event.clientX,
        startY: event.clientY,
        panX: pan.x,
        panY: pan.y
      }
      capturePointer(canvas, event.pointerId)
      return
    }

    if (tab === 'brush') {
      if (!work || event.button !== 0) return
      const point = pointFromEvent(event)

      if (event.altKey || eyedropper) {
        const picked = pickColorAt(point, canvas)
        if (!picked) {
          notify('这里没有颜色，换个位置试试')
          return
        }
        setPaintColor(picked)
        setEyedropper(false)
        notify(`已取色 ${picked.toUpperCase()}`)
        return
      }

      if (event.pointerType === 'touch') {
        const pointerId = event.pointerId
        brushHoldRef.current = {
          pointerId,
          startClientX: event.clientX,
          startClientY: event.clientY,
          startPoint: point,
          timer: window.setTimeout(() => {
            const hold = brushHoldRef.current
            if (!hold || hold.pointerId !== pointerId) return
            hold.picked = true
            const target = canvasRef.current
            if (!target) return
            const pickedColor = pickColorAt(hold.startPoint, target)
            if (!pickedColor) {
              notify('这里没有颜色，换个位置试试')
              return
            }
            setPaintColor(pickedColor)
            setEyedropper(false)
            notify(`已取色 ${pickedColor.toUpperCase()}`)
          }, 500),
          picked: false
        }
        capturePointer(canvas, pointerId)
        return
      }

      startBrushStroke(point, canvas, event.pointerId, pressureOf(event))
      return
    }

    if (tab === 'crop') {
      if (!work) return
      const point = pointFromEvent(event)
      const imageX = (point.x / canvas.width) * work.width
      const imageY = (point.y / canvas.height) * work.height
      const scale = canvas.width / work.width
      const hitRadius = 14 / scale

      let best: { name: CropHandleName; distance: number } | null = null
      for (const handle of cropHandles(crop)) {
        const distance = Math.hypot(handle.x - imageX, handle.y - imageY)
        if (distance <= hitRadius && (!best || distance < best.distance)) {
          best = { name: handle.name, distance }
        }
      }

      let name: CropHandleName
      if (best) {
        name = best.name
      } else if (
        imageX >= crop.x &&
        imageX <= crop.x + crop.w &&
        imageY >= crop.y &&
        imageY <= crop.y + crop.h
      ) {
        name = 'move'
      } else {
        return
      }

      pushHistory()
      cropDragRef.current = {
        handle: name,
        startX: imageX,
        startY: imageY,
        startCrop: crop
      }
      capturePointer(canvas, event.pointerId)
      return
    }

    if (tab === 'mosaic' && mosaicActive) {
      if (!work) return
      ensureFrameInScope()
      pushHistory()
      mosaicDragRef.current = true
      mosaicLastRef.current = null
      paintMosaicPoint(pointFromEvent(event), canvas)
      capturePointer(canvas, event.pointerId)
      return
    }

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const point = pointFromEvent(event)
    const hit = hitTestLayer(
      ctx,
      layers,
      canvas.width,
      canvas.height,
      point.x,
      point.y,
      gif ? frameIndex : undefined
    )
    if (!hit) {
      setSelectedLayerId(null)
      return
    }

    const layer = layers.find((item) => item.id === hit)
    if (!layer) return

    setSelectedLayerId(hit)
    if (layer.locked) {
      notify('图层已锁定，去「图层」页解锁')
      return
    }

    pushHistory()
    dragRef.current = {
      id: hit,
      offsetX: point.x - layer.x * canvas.width,
      offsetY: point.y - layer.y * canvas.height
    }
    capturePointer(canvas, event.pointerId)
  }

  function handlePointerMove(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = event.currentTarget

    if (
      event.pointerType === 'touch' &&
      gesturePointersRef.current.has(event.pointerId)
    ) {
      gesturePointersRef.current.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY
      })

      if (pinchRef.current && gesturePointersRef.current.size >= 2) {
        updatePinch()
        return
      }

      if (suppressToolRef.current) return

      const hold = brushHoldRef.current
      if (hold && hold.pointerId === event.pointerId) {
        if (hold.picked) return
        const moved = Math.hypot(
          event.clientX - hold.startClientX,
          event.clientY - hold.startClientY
        )
        if (moved < 8) return
        clearBrushHold()
        startBrushStroke(hold.startPoint, canvas, event.pointerId, pressureOf(event))
      }
    }

    const panDrag = panDragRef.current
    if (panDrag && tab === 'view') {
      setPan({
        x: panDrag.panX + (event.clientX - panDrag.startX),
        y: panDrag.panY + (event.clientY - panDrag.startY)
      })
      return
    }

    if (tab === 'brush' && brushDragRef.current !== null && work) {
      const drag = brushDragRef.current
      const layer = layers.find((item) => item.id === drag.layerId)
      if (!layer || layer.kind !== 'brush') return

      const stroke = layer.strokes[drag.strokeIndex]
      if (!stroke) return

      const workPoint = canvasToWorkPoint(pointFromEvent(event), canvas)
      if (!workPoint) return
      const { x, y } = mosaicWorkToSource({ ...workPoint, r: 0 }, rotation, flipH, flipV)
      const pressure = pressureOf(event)

      if (stroke.tool === 'free' || stroke.tool === 'erase') {
        const last = stroke.points[stroke.points.length - 1]
        const distance = Math.hypot((x - last.x) * work.width, (y - last.y) * work.height)
        if (distance < stroke.size * Math.min(work.width, work.height) * 0.15) return
      }

      setLayers((prev) =>
        prev.map((item) => {
          if (item.id !== drag.layerId || item.kind !== 'brush') return item
          return {
            ...item,
            strokes: item.strokes.map((entry, index) => {
              if (index !== drag.strokeIndex) return entry
              return {
                ...entry,
                points:
                  entry.tool === 'free' || entry.tool === 'erase'
                    ? [...entry.points, pressure !== undefined ? { x, y, pressure } : { x, y }]
                    : [entry.points[0], { x, y }]
              }
            })
          }
        })
      )
      return
    }

    if (mosaicDragRef.current && tab === 'mosaic') {
      paintMosaicPoint(pointFromEvent(event), canvas)
      return
    }

    const cropDrag = cropDragRef.current
    if (cropDrag && work && tab === 'crop') {
      const point = pointFromEvent(event)
      const imageX = (point.x / canvas.width) * work.width
      const imageY = (point.y / canvas.height) * work.height
      setCrop(
        resizeCrop(
          cropDrag.startCrop,
          cropDrag.handle,
          imageX - cropDrag.startX,
          imageY - cropDrag.startY,
          work.width,
          work.height,
          cropAspect
        )
      )
      return
    }

    const drag = dragRef.current
    if (!drag) return

    const point = pointFromEvent(event)
    const x = clamp((point.x - drag.offsetX) / canvas.width, 0, 1)
    const y = clamp((point.y - drag.offsetY) / canvas.height, 0, 1)

    setLayers((prev) =>
      prev.map((layer) => (layer.id === drag.id ? { ...layer, x, y } : layer))
    )
  }

  function handlePointerUp(event: PointerEvent<HTMLCanvasElement>) {
    const hold = brushHoldRef.current
    if (hold && hold.pointerId === event.pointerId) {
      window.clearTimeout(hold.timer)
      brushHoldRef.current = null
      if (!hold.picked && !suppressToolRef.current) {
        startBrushStroke(hold.startPoint, event.currentTarget, event.pointerId, pressureOf(event))
      }
    }

    if (event.pointerType === 'touch') {
      gesturePointersRef.current.delete(event.pointerId)
      if (gesturePointersRef.current.size < 2) pinchRef.current = null
      if (gesturePointersRef.current.size === 0) suppressToolRef.current = false
    }

    dragRef.current = null
    cropDragRef.current = null
    mosaicDragRef.current = false
    mosaicLastRef.current = null
    brushDragRef.current = null
    panDragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  function handlePointerCancel(event: PointerEvent<HTMLCanvasElement>) {
    const hold = brushHoldRef.current
    if (hold && hold.pointerId === event.pointerId) {
      window.clearTimeout(hold.timer)
      brushHoldRef.current = null
    }

    if (event.pointerType === 'touch') {
      gesturePointersRef.current.delete(event.pointerId)
      if (gesturePointersRef.current.size < 2) pinchRef.current = null
      if (gesturePointersRef.current.size === 0) suppressToolRef.current = false
    }

    dragRef.current = null
    cropDragRef.current = null
    mosaicDragRef.current = false
    mosaicLastRef.current = null
    brushDragRef.current = null
    panDragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  async function renderCurrent(): Promise<{ blob: Blob; name: string }> {
    await Promise.all(
      layerImageSources.map((src) => loadImageSource(src).catch(() => null))
    )

    const state = {
      crop,
      layers,
      mosaic,
      selectedLayerId: null,
      rotation,
      flipH,
      flipV,
      images: imageCacheMap()
    }

    const polish: ExportPolish | undefined =
      outlineOn || trimOn
        ? {
            outline: outlineOn
              ? { color: outlineColor, widthRatio: outlineWidth / 100 }
              : undefined,
            trim: trimOn
          }
        : undefined

    if (gif && gifWorks) {
      const result = await renderAnimatedExport(
        gifWorks,
        gif.frames.map((frame) => frame.delay),
        state,
        preset,
        polish
      )
      return { blob: result.blob, name: `${title.trim() || asset.name}_编辑` }
    }

    if (!work) throw new Error('画面还没准备好')
    const result = await renderExport(work, state, preset, polish)
    return { blob: result.blob, name: `${title.trim() || asset.name}_编辑` }
  }

  function reportError(error: unknown, fallback: string) {
    setExportError(error instanceof Error ? error.message : fallback)
  }

  async function handleExport() {
    if (!work || saving || sending) return
    setSaving(true)
    setExportError(null)

    try {
      const result = await renderCurrent()
      const newId = await saveExport(result.blob, result.name)
      skipDraftSaveRef.current = true
      await deleteDraft(asset.id).catch(() => {})
      onSaved(newId)
    } catch (error) {
      reportError(error, '导出失败，请重试')
      setSaving(false)
    }
  }

  async function handleCopyImage() {
    if (sending || saving || !work) return
    setSending('copy')
    setExportError(null)

    try {
      const result = await renderCurrent()
      await copyImageToClipboard(await payloadFromBlob(result.blob, result.name))
      notify(
        preset === 'wechat'
          ? '已复制微信规格图片，去聊天窗口粘贴即可'
          : '已复制图片，去聊天窗口粘贴即可'
      )
    } catch (error) {
      reportError(error, '复制失败，请重试')
    } finally {
      setSending(null)
    }
  }

  async function handleSaveAs() {
    if (sending || saving || !work) return
    setSending('save')
    setExportError(null)

    try {
      const result = await renderCurrent()
      const path = await savePayloadAs(await payloadFromBlob(result.blob, result.name))
      notify(savedMessage(path))
    } catch (error) {
      reportError(error, '保存失败，请重试')
    } finally {
      setSending(null)
    }
  }

  async function handleShare() {
    if (sending || saving || !work) return
    setSending('share')
    setExportError(null)

    try {
      const result = await renderCurrent()
      await sharePayload(await payloadFromBlob(result.blob, result.name))
      notify(shareDoneMessage(gif !== null))
    } catch (error) {
      reportError(error, '分享失败，请重试')
    } finally {
      setSending(null)
    }
  }

  useEffect(() => {
    if (!isMobile) return
    let disposed = false
    let handle: { remove: () => Promise<void> } | null = null

    void CapacitorApp.addListener('backButton', () => {
      requestCloseRef.current()
    }).then((listener) => {
      if (disposed) void listener.remove()
      else handle = listener
    })

    return () => {
      disposed = true
      if (handle) void handle.remove()
    }
  }, [])

  return (
    <div className="editor-overlay">
      <header className="editor-topbar">
        <button className="icon-button" type="button" onClick={requestClose} title="关闭编辑">
          <X size={18} />
        </button>
        <button
          className="icon-button"
          type="button"
          onClick={undo}
          disabled={!canUndo}
          title="撤销 Ctrl+Z"
        >
          <Undo2 size={16} />
        </button>
        <button
          className="icon-button"
          type="button"
          onClick={redo}
          disabled={!canRedo}
          title="重做 Ctrl+Shift+Z"
        >
          <Redo2 size={16} />
        </button>
        <input
          className="editor-title-input"
          value={title}
          onChange={(event) => handleTitleChange(event.target.value)}
          aria-label="表情包名称"
        />
        <span className="editor-badge">
          {preset === 'wechat'
            ? gif
              ? '微信动图 240×240'
              : '微信表情 240×240'
            : `原图 ${cropInfo.width}×${cropInfo.height}`}
        </span>
        <button
          className="primary"
          type="button"
          onClick={() => void handleExport()}
          disabled={saving || sending !== null || !work}
        >
          {saving ? '导出中…' : '导出'}
        </button>
      </header>

      <div
        className="editor-body"
        data-panel={panelCollapsed ? 'collapsed' : 'expanded'}
        style={{ '--editor-panel-w': `${panelWidth}px` } as CSSProperties}
      >
        <div className="editor-stage" ref={stageRef}>
          {loadError ? <div className="editor-error">{loadError}</div> : null}
          {!loadError && work ? (
            <div
              className="editor-canvas-wrap"
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`
              }}
            >
              <canvas
                ref={canvasRef}
                style={
                  fitSize
                    ? { width: `${fitSize.width}px`, height: `${fitSize.height}px` }
                    : undefined
                }
                className={`editor-canvas ${tab === 'crop' ? 'cropping' : ''} ${
                  tab === 'brush' || (tab === 'mosaic' && mosaicActive) ? 'painting' : ''
                } ${tab === 'view' && panMode ? 'panning' : ''}`}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerCancel}
              />
            </div>
          ) : null}
          {!loadError && !work ? <div className="hint">正在读取原图…</div> : null}
        </div>

        {!isMobile && !panelCollapsed && (
          <div
            className="pane-resizer editor-pane-resizer"
            role="separator"
            aria-orientation="vertical"
            title="拖动调整工具面板宽度，双击恢复默认"
            onPointerDown={startPanelResize}
            onDoubleClick={resetPanelWidth}
          />
        )}
        {!isMobile && panelCollapsed && (
          <button
            className="editor-panel-expand"
            type="button"
            onClick={togglePanelCollapsed}
            title="展开工具面板"
          >
            <PanelRightOpen size={16} />
            工具
          </button>
        )}

        <aside className="editor-panel">
          <div className="editor-panel-head">
            <div className="editor-tabs" role="tablist">
              {EDITOR_TABS.map((item) => {
                const Icon = item.icon
                return (
                  <button
                    key={item.key}
                    className={tab === item.key ? 'active' : ''}
                    type="button"
                    role="tab"
                    aria-selected={tab === item.key}
                    onClick={() => selectTab(item.key)}
                  >
                    <Icon size={15} />
                    <span>{item.label}</span>
                  </button>
                )
              })}
            </div>
            {!isMobile && (
              <button
                className="editor-panel-collapse"
                type="button"
                onClick={togglePanelCollapsed}
                title="收起工具面板"
              >
                <PanelRightClose size={15} />
              </button>
            )}
          </div>

          {tab === 'view' && (
            <>
              <section className="editor-section">
                <h5>画面</h5>
                <div className="editor-tools">
                  <button className="editor-tool" type="button" onClick={() => rotateBy(-90)}>
                    <RotateCcw size={14} />
                    左转
                  </button>
                  <button className="editor-tool" type="button" onClick={() => rotateBy(90)}>
                    <RotateCw size={14} />
                    右转
                  </button>
                </div>
                <div className="editor-tools">
                  <button
                    className={`editor-tool ${flipH ? 'active' : ''}`}
                    type="button"
                    onClick={toggleFlipH}
                  >
                    <FlipHorizontal2 size={14} />
                    水平
                  </button>
                  <button
                    className={`editor-tool ${flipV ? 'active' : ''}`}
                    type="button"
                    onClick={toggleFlipV}
                  >
                    <FlipVertical2 size={14} />
                    垂直
                  </button>
                </div>
                {gif && (
                  <>
                    <div className="editor-tools">
                      <button
                        className={`editor-tool ${playing ? 'active' : ''}`}
                        type="button"
                        onClick={() => setPlaying((value) => !value)}
                      >
                        {playing ? <Pause size={14} /> : <Play size={14} />}
                        {playing ? '暂停预览' : '播放预览'}
                      </button>
                      <button
                        className="editor-tool"
                        type="button"
                        onClick={() => goToFrame(0)}
                      >
                        回到首帧
                      </button>
                    </div>

                    <div className="frame-strip" role="listbox" aria-label="动图帧">
                      {gif.frames.map((frame, index) => (
                        <button
                          className={`frame-chip ${
                            index === frameIndex ? 'active' : ''
                          } ${frameSelection.includes(index) ? 'selected' : ''} ${
                            frameDropIndex === index ? 'drop-target' : ''
                          }`}
                          key={index}
                          type="button"
                          draggable
                          aria-selected={frameSelection.includes(index)}
                          title={`第 ${index + 1} 帧 · ${frame.delay}ms；Ctrl 点击多选，Shift 点击选范围，拖动排序`}
                          onClick={(event) => selectFrame(index, event)}
                          onDragStart={(event) => {
                            frameDragRef.current = index
                            event.dataTransfer.setData(FRAME_DRAG_TYPE, String(index))
                            event.dataTransfer.setData('text/plain', String(index))
                            event.dataTransfer.effectAllowed = 'move'
                          }}
                          onDragOver={(event) => {
                            if (frameDragRef.current === null) return
                            event.preventDefault()
                            event.dataTransfer.dropEffect = 'move'
                            setFrameDropIndex(index)
                          }}
                          onDragLeave={() => {
                            setFrameDropIndex((current) =>
                              current === index ? null : current
                            )
                          }}
                          onDrop={(event) => {
                            event.preventDefault()
                            const from = frameDragRef.current
                            frameDragRef.current = null
                            setFrameDropIndex(null)
                            if (from !== null) reorderFrame(from, index)
                          }}
                          onDragEnd={() => {
                            frameDragRef.current = null
                            setFrameDropIndex(null)
                          }}
                        >
                          {frameThumbs[index] ? (
                            <img src={frameThumbs[index]} alt="" draggable={false} />
                          ) : (
                            <span className="frame-chip-empty" />
                          )}
                          <span className="frame-chip-no">{index + 1}</span>
                        </button>
                      ))}
                    </div>

                    <div className="frame-nav">
                      <button
                        className="frame-nav-btn"
                        type="button"
                        title="上一帧"
                        disabled={frameIndex <= 0}
                        onClick={() => goToFrame(frameIndex - 1)}
                      >
                        <ArrowLeft size={14} />
                      </button>
                      <span className="frame-counter">
                        {frameIndex + 1} / {gif.frames.length}
                      </span>
                      <button
                        className="frame-nav-btn"
                        type="button"
                        title="下一帧"
                        disabled={frameIndex >= gif.frames.length - 1}
                        onClick={() => goToFrame(frameIndex + 1)}
                      >
                        <ArrowRight size={14} />
                      </button>
                    </div>

                    <div className="frame-actions">
                      <button className="editor-tool" type="button" onClick={duplicateFrame}>
                        <Copy size={12} />
                        复制帧
                      </button>
                      <button
                        className="editor-tool"
                        type="button"
                        disabled={gif.frames.length <= 1}
                        onClick={deleteFrame}
                      >
                        <Trash2 size={12} />
                        删除帧
                      </button>
                      <button
                        className="editor-tool"
                        type="button"
                        title="当前帧左移"
                        disabled={frameIndex <= 0}
                        onClick={() => moveFrame(-1)}
                      >
                        <ArrowLeft size={12} />
                      </button>
                      <button
                        className="editor-tool"
                        type="button"
                        title="当前帧右移"
                        disabled={frameIndex >= gif.frames.length - 1}
                        onClick={() => moveFrame(1)}
                      >
                        <ArrowRight size={12} />
                      </button>
                    </div>

                    <div className="frame-delay-row">
                      <label>
                        时长
                        <input
                          type="number"
                          min={20}
                          max={2000}
                          step={10}
                          value={delayInput}
                          onFocus={() => setPlaying(false)}
                          onChange={(event) => setDelayInput(event.target.value)}
                          onBlur={commitFrameDelay}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              event.preventDefault()
                              event.currentTarget.blur()
                            }
                          }}
                        />
                        ms
                      </label>
                      <button
                        className="editor-link"
                        type="button"
                        onClick={applyDelayToAll}
                      >
                        应用到全部帧
                      </button>
                    </div>

                    <div className="frame-curve">
                      <div className="frame-curve-head">
                        <span>帧节奏曲线</span>
                        <div className="editor-options">
                          <button
                            className={curveScope === 'all' ? 'active' : ''}
                            type="button"
                            onClick={() => setCurveScope('all')}
                          >
                            全部帧
                          </button>
                          <button
                            className={curveScope === 'selection' ? 'active' : ''}
                            type="button"
                            disabled={frameSelection.length < 2}
                            onClick={() => setCurveScope('selection')}
                          >
                            多选帧
                            {frameSelection.length > 1 ? ` (${frameSelection.length})` : ''}
                          </button>
                        </div>
                      </div>
                      <div className="frame-curve-presets">
                        {FRAME_CURVE_OPTIONS.map((option) => (
                          <button
                            className={`frame-curve-preset ${
                              frameCurve === option.id ? 'active' : ''
                            }`}
                            key={option.id}
                            type="button"
                            title={option.hint}
                            onClick={() => setFrameCurve(option.id)}
                          >
                            {option.label}
                          </button>
                        ))}
                      </div>
                      {frameCurve === 'custom' && (
                        <p className="frame-curve-hint">
                          拖动圆点调整节奏：上移表示该处停留更久，下移表示更快。
                        </p>
                      )}
                      {frameCurve !== 'equal' && frameCurve !== 'custom' && (
                        <label className="editor-slider">
                          <span>
                            曲线强度 <b>{Math.round(curveStrength * 100)}%</b>
                          </span>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.05}
                            value={curveStrength}
                            onChange={(event) =>
                              setCurveStrength(Number(event.target.value))
                            }
                          />
                        </label>
                      )}
                      <div className="frame-curve-chart-wrap">
                        <div className="frame-curve-chart-box" ref={curveChartRef}>
                          <svg
                            className="frame-curve-chart"
                            viewBox="0 0 100 40"
                            preserveAspectRatio="none"
                            role="img"
                            aria-label="帧时长曲线预览"
                          >
                            <line
                              className="frame-curve-axis"
                              x1="0"
                              y1="38"
                              x2="100"
                              y2="38"
                            />
                            <polyline
                              className="frame-curve-line"
                              points={frameCurvePoints}
                            />
                          </svg>
                          {frameCurve === 'custom' &&
                            curvePoints.map((point, index) => {
                              const x =
                                curvePoints.length === 1
                                  ? 50
                                  : (index / (curvePoints.length - 1)) * 100
                              const y = 38 - Math.min(1, Math.max(0, point)) * 34
                              return (
                                <span
                                  key={index}
                                  className={`frame-curve-handle ${
                                    draggingCurveHandle === index ? 'active' : ''
                                  }`}
                                  style={{
                                    left: `${x}%`,
                                    top: `${(y / 40) * 100}%`
                                  }}
                                  role="slider"
                                  aria-label={`节奏控制点 ${index + 1}`}
                                  aria-valuemin={0}
                                  aria-valuemax={1}
                                  aria-valuenow={Number(point.toFixed(2))}
                                  onPointerDown={(event) => {
                                    event.preventDefault()
                                    event.currentTarget.setPointerCapture(
                                      event.pointerId
                                    )
                                    setDraggingCurveHandle(index)
                                  }}
                                  onPointerMove={(event) => {
                                    if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
                                      return
                                    }
                                    updateCurveHandle(index, event.clientY)
                                  }}
                                  onPointerUp={(event) => {
                                    if (draggingCurveHandle === index) {
                                      setDraggingCurveHandle(null)
                                    }
                                    if (
                                      event.currentTarget.hasPointerCapture(
                                        event.pointerId
                                      )
                                    ) {
                                      event.currentTarget.releasePointerCapture(
                                        event.pointerId
                                      )
                                    }
                                  }}
                                  onPointerCancel={(event) => {
                                    if (draggingCurveHandle === index) {
                                      setDraggingCurveHandle(null)
                                    }
                                    if (
                                      event.currentTarget.hasPointerCapture(
                                        event.pointerId
                                      )
                                    ) {
                                      event.currentTarget.releasePointerCapture(
                                        event.pointerId
                                      )
                                    }
                                  }}
                                />
                              )
                            })}
                        </div>
                        <span className="frame-curve-total">
                          {frameCurveTotal > 0
                            ? `${(frameCurveTotal / 1000).toFixed(1)} 秒 · 平均 ${frameCurveFps.toFixed(1)} FPS`
                            : '—'}
                        </span>
                      </div>
                      <div className="frame-curve-foot">
                        <span>
                          {curveScope === 'selection' && frameCurveIndices.length < 2
                            ? '先在时间轴上多选至少 2 帧'
                            : `作用 ${frameCurveIndices.length} 帧`}
                        </span>
                        <button
                          className="editor-link"
                          type="button"
                          disabled={
                            frameCurveIndices.length < 2 || !frameCurveChanged
                          }
                          onClick={applyCurveToTimeline}
                        >
                          应用曲线
                        </button>
                      </div>
                    </div>

                    <div className="editor-options">
                      <button
                        className={layerScope === 'all' ? 'active' : ''}
                        type="button"
                        onClick={() => chooseScope('all')}
                      >
                        标注：全部帧
                      </button>
                      <button
                        className={layerScope === 'current' ? 'active' : ''}
                        type="button"
                        onClick={() => chooseScope('current')}
                      >
                        标注：当前帧
                      </button>
                      <button
                        className={layerScope === 'selection' ? 'active' : ''}
                        type="button"
                        onClick={() => chooseScope('selection')}
                        title="先在时间轴上用 Ctrl/Shift 多选帧"
                      >
                        标注：多选帧
                        {frameSelection.length > 1 ? ` (${frameSelection.length})` : ''}
                      </button>
                      <button
                        className={layerScope === 'range' ? 'active' : ''}
                        type="button"
                        onClick={() => chooseScope('range')}
                      >
                        标注：指定帧
                      </button>
                    </div>

                    {layerScope === 'range' && (
                      <div className="frame-range-row">
                        <label>
                          第
                          <input
                            type="number"
                            min={1}
                            max={gif.frames.length}
                            value={rangeStart}
                            onChange={(event) => updateRangeStart(Number(event.target.value))}
                          />
                          到
                          <input
                            type="number"
                            min={1}
                            max={gif.frames.length}
                            value={rangeEnd}
                            onChange={(event) => updateRangeEnd(Number(event.target.value))}
                          />
                          帧
                        </label>
                        <span className="frame-range-count">{rangeFrameIndices().length} 帧</span>
                        <button
                          className="editor-link"
                          type="button"
                          onClick={() => goToFrame(rangeFrameIndices()[0] ?? 0)}
                        >
                          跳到首帧
                        </button>
                      </div>
                    )}

                    <p className="editor-note">
                      共 {gif.frames.length} 帧，约 {gifDuration.toFixed(1)} 秒；当前第{' '}
                      {frameIndex + 1} 帧。时间轴支持多选、连选和拖动排序；标注可作用于全部帧、当前帧、多选帧或指定范围。帧增删、排序和时长修改也可以撤销。
                    </p>
                  </>
                )}
                <label className="editor-slider">
                  <span>
                    缩放 <b>{Math.round(zoom * 100)}%</b>
                  </span>
                  <input
                    type="range"
                    min={50}
                    max={300}
                    step={5}
                    value={Math.round(zoom * 100)}
                    onChange={(event) => setZoom(Number(event.target.value) / 100)}
                  />
                </label>
                <div className="editor-tools">
                  <button
                    className={`editor-tool ${panMode ? 'active' : ''}`}
                    type="button"
                    onClick={() => setPanMode((value) => !value)}
                  >
                    <Hand size={14} />
                    抓手
                  </button>
                  <button className="editor-tool" type="button" onClick={fitCanvas}>
                    适应画布
                  </button>
                </div>
                <button className="editor-link" type="button" onClick={resetView}>
                  重置画面
                </button>
                <p className="editor-note">
                  当前裁剪 {cropInfo.width}×{cropInfo.height}。
                  {isMobile
                    ? '双指缩放/平移；画笔页长按画面取色。'
                    : 'Ctrl + 滚轮缩放；抓手模式下拖动平移。'}
                  旋转或翻转会重置裁剪。
                </p>
              </section>

              <section className="editor-section">
                <h5>裁剪</h5>
                <button className="editor-add" type="button" onClick={() => selectTab('crop')}>
                  打开裁剪框
                </button>
                <p className="editor-note">
                  拖动四边或四角调整大小，框内拖动可移动；也可以直接输入像素尺寸。
                </p>
              </section>
            </>
          )}

          {tab === 'crop' && (
            <section className="editor-section">
              <h5>裁剪</h5>
              <div className="editor-options">
                {ASPECT_OPTIONS.map((option) => (
                  <button
                    key={option.mode}
                    className={aspectMode === option.mode ? 'active' : ''}
                    type="button"
                    onClick={() => chooseAspect(option.mode)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <div className="crop-size-row">
                <label>
                  宽
                  <input
                    type="number"
                    min={16}
                    value={cropWInput}
                    onChange={(event) => setCropWInput(event.target.value)}
                    onBlur={() => applyCropSize('w')}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        applyCropSize('w')
                      }
                    }}
                  />
                  px
                </label>
                <span>×</span>
                <label>
                  高
                  <input
                    type="number"
                    min={16}
                    value={cropHInput}
                    onChange={(event) => setCropHInput(event.target.value)}
                    onBlur={() => applyCropSize('h')}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        applyCropSize('h')
                      }
                    }}
                  />
                  px
                </label>
              </div>
              <p className="editor-note">
                拖动四边或四角调整大小，框内拖动可移动。按比例时拖动会自动保持比例。
              </p>
              <div className="editor-tools">
                <button className="editor-tool" type="button" onClick={resetCrop}>
                  重置
                </button>
                <button className="editor-tool" type="button" onClick={cancelCrop}>
                  取消
                </button>
                <button
                  className="editor-tool active"
                  type="button"
                  onClick={() => setTab('view')}
                >
                  完成
                </button>
              </div>
            </section>
          )}

          {tab === 'text' && (
            <>
              <section className="editor-section">
                <h5>文字</h5>
              <button className="editor-add" type="button" onClick={addText}>
                <Plus size={14} />
                添加文字
              </button>

              {textLayers.length > 0 && (
                <div className="text-layer-list">
                  {[...textLayers].reverse().map((layer) => (
                    <div
                      className={`text-layer ${selectedLayerId === layer.id ? 'active' : ''}`}
                      key={layer.id}
                    >
                      <button
                        className="text-layer-main"
                        type="button"
                        onClick={() => setSelectedLayerId(layer.id)}
                      >
                        <Type size={12} />
                        <span>{layer.text || '空文字'}</span>
                      </button>
                      <button
                        className="text-layer-del"
                        type="button"
                        onClick={() => removeLayer(layer.id)}
                        title="删除这段文字"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {selectedText ? (
                <>
                  <textarea
                    className="note-input"
                    value={selectedText.text}
                    onChange={(event) =>
                      updateText({ text: event.target.value }, `text-${selectedText.id}`)
                    }
                    rows={3}
                    placeholder="输入文字，支持换行"
                  />
                  <label className="editor-field">
                    <span>字体</span>
                    <select
                      className="editor-select"
                      value={selectedText.fontFamily}
                      onChange={(event) =>
                        updateText(
                          { fontFamily: event.target.value },
                          `text-font-${selectedText.id}`
                        )
                      }
                    >
                      {FONT_OPTIONS.map((option) => (
                        <option key={option.label} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="editor-slider">
                    <span>
                      字号 <b>{Math.round(selectedText.size * 100)}%</b>
                    </span>
                    <input
                      type="range"
                      min={0.04}
                      max={0.3}
                      step={0.005}
                      value={selectedText.size}
                      onChange={(event) =>
                        updateText(
                          { size: Number(event.target.value) },
                          `text-size-${selectedText.id}`
                        )
                      }
                    />
                  </label>
                  <label className="editor-slider">
                    <span>
                      行距 <b>{selectedText.lineHeight.toFixed(2)}</b>
                    </span>
                    <input
                      type="range"
                      min={1}
                      max={2}
                      step={0.05}
                      value={selectedText.lineHeight}
                      onChange={(event) =>
                        updateText(
                          { lineHeight: Number(event.target.value) },
                          `text-line-height-${selectedText.id}`
                        )
                      }
                    />
                  </label>
                  <label className="editor-slider">
                    <span>
                      换行宽度 <b>{Math.round(selectedText.wrapWidth * 100)}%</b>
                    </span>
                    <input
                      type="range"
                      min={0.2}
                      max={1}
                      step={0.02}
                      value={selectedText.wrapWidth}
                      onChange={(event) =>
                        updateText(
                          { wrapWidth: Number(event.target.value) },
                          `text-wrap-${selectedText.id}`
                        )
                      }
                    />
                  </label>
                  <label className="editor-slider">
                    <span>
                      旋转 <b>{Math.round(selectedText.rotation)}°</b>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={360}
                      step={1}
                      value={selectedText.rotation}
                      onChange={(event) =>
                        updateText(
                          { rotation: Number(event.target.value) },
                          `text-rotation-${selectedText.id}`
                        )
                      }
                    />
                  </label>
                  <label className="editor-slider">
                    <span>
                      描边 <b>{(selectedText.strokeWidth * 100).toFixed(1)}%</b>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={0.03}
                      step={0.002}
                      value={selectedText.strokeWidth}
                      onChange={(event) =>
                        updateText(
                          { strokeWidth: Number(event.target.value) },
                          `text-stroke-${selectedText.id}`
                        )
                      }
                    />
                  </label>
                  <div className="editor-colors">
                    <label>
                      文字
                      <input
                        type="color"
                        value={selectedText.color}
                        onChange={(event) =>
                          updateText(
                            { color: event.target.value },
                            `text-color-${selectedText.id}`
                          )
                        }
                      />
                    </label>
                    <label>
                      描边
                      <input
                        type="color"
                        value={selectedText.strokeColor}
                        onChange={(event) =>
                          updateText(
                            { strokeColor: event.target.value },
                            `text-stroke-color-${selectedText.id}`
                          )
                        }
                      />
                    </label>
                    <label>
                      背景
                      <input
                        type="color"
                        value={selectedText.background || '#111111'}
                        onChange={(event) =>
                          updateText(
                            { background: event.target.value },
                            `text-bg-${selectedText.id}`
                          )
                        }
                      />
                    </label>
                  </div>
                  {selectedText.background && (
                    <button
                      className="editor-link"
                      type="button"
                      onClick={() =>
                        updateText({ background: '' }, `text-bg-${selectedText.id}`)
                      }
                    >
                      去掉背景色块
                    </button>
                  )}
                  <div className="editor-options">
                    {(['left', 'center', 'right'] as TextAlign[]).map((align) => (
                      <button
                        key={align}
                        className={selectedText.align === align ? 'active' : ''}
                        type="button"
                        onClick={() =>
                          updateText({ align }, `text-align-${selectedText.id}`)
                        }
                      >
                        {align === 'left' ? '左' : align === 'center' ? '中' : '右'}
                      </button>
                    ))}
                  </div>
                  <div className="editor-presets">
                    {TEXT_PRESETS.map((item) => (
                      <button
                        key={item.name}
                        type="button"
                        onClick={() =>
                          updateText(
                            {
                              color: item.color,
                              strokeColor: item.strokeColor,
                              strokeWidth: item.strokeWidth
                            },
                            `text-preset-${selectedText.id}`
                          )
                        }
                      >
                        {item.name}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <p className="editor-note">
                  添加一段文字后，可在画布上拖动，也可以在这里改字号、旋转和描边。
                </p>
              )}
              </section>

              <section className="editor-section">
                <h5>文字模板</h5>
                <button
                  className="editor-add"
                  type="button"
                  onClick={saveSelectedAsTemplate}
                  disabled={!selectedText}
                >
                  <Save size={14} />
                  存为模板
                </button>
                {templates.length === 0 ? (
                  <p className="editor-note">
                    选中一段文字后存为模板，下次可以一键套用样式和位置。
                  </p>
                ) : (
                  <div className="text-layer-list">
                    {templates.map((template) => (
                      <div className="text-layer" key={template.id}>
                        <button
                          className="text-layer-main"
                          type="button"
                          onClick={() => applyTextTemplate(template)}
                          title="应用这个模板"
                        >
                          <Type size={12} />
                          <span>{template.name}</span>
                        </button>
                        <button
                          className="text-layer-del"
                          type="button"
                          onClick={() => removeTextTemplate(template)}
                          title="删除模板"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}

          {tab === 'sticker' && (
            <>
              <section className="editor-section">
                <h5>贴纸</h5>
                <div className="sticker-grid">
                  {STICKER_KINDS.map((kind) => {
                    const Icon = STICKER_ICONS[kind]
                    return (
                      <button
                        className="sticker-btn"
                        key={kind}
                        type="button"
                        onClick={() => addSticker(kind)}
                      >
                        <Icon size={16} />
                        <span>{STICKER_LABELS[kind]}</span>
                      </button>
                    )
                  })}
                </div>
                <p className="editor-note">
                  点一下加到画面中央；选中后可在画布上拖动，也能在这里缩放和旋转。
                </p>
              </section>

              <section className="editor-section">
                <h5>自定义贴纸</h5>
                <div className="editor-tools">
                  <button
                    className="editor-tool"
                    type="button"
                    onClick={() => stickerFileRef.current?.click()}
                  >
                    <Upload size={14} />
                    导入图片
                  </button>
                  <button
                    className="editor-tool"
                    type="button"
                    onClick={() => {
                      setStickerPickerQuery('')
                      setStickerPickerOpen(true)
                    }}
                  >
                    <ImageIcon size={14} />
                    从图库选择
                  </button>
                </div>
                <input
                  ref={stickerFileRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    if (file) void importStickerFile(file)
                  }}
                />
                {customStickers.length === 0 ? (
                  <p className="editor-note">
                    导入带透明背景的 PNG / WebP，会同时存进自定义贴纸，下次直接点用；
                    从图库选动图时只取第一帧。
                  </p>
                ) : (
                  <div className="custom-sticker-grid">
                    {customStickers.map((sticker) => (
                      <div className="custom-sticker-tile" key={sticker.id}>
                        <button
                          className="custom-sticker-add"
                          type="button"
                          title={sticker.name}
                          onClick={() =>
                            addImageSticker(sticker.src, sticker.aspect, sticker.name)
                          }
                        >
                          <img src={sticker.src} alt={sticker.name} draggable={false} />
                        </button>
                        <button
                          className="custom-sticker-del"
                          type="button"
                          title="删除保存的贴纸"
                          onClick={() => setCustomStickers(deleteCustomSticker(sticker.id))}
                        >
                          <X size={10} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {selectedImage ? (
                <section className="editor-section">
                  <h5>选中的图片贴纸</h5>
                  <label className="editor-slider">
                    <span>
                      大小 <b>{Math.round(selectedImage.size * 100)}%</b>
                    </span>
                    <input
                      type="range"
                      min={0.06}
                      max={0.9}
                      step={0.005}
                      value={selectedImage.size}
                      onChange={(event) =>
                        updateImage(
                          { size: Number(event.target.value) },
                          `image-size-${selectedImage.id}`
                        )
                      }
                    />
                  </label>
                  <label className="editor-slider">
                    <span>
                      旋转 <b>{Math.round(selectedImage.rotation)}°</b>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={360}
                      step={1}
                      value={selectedImage.rotation}
                      onChange={(event) =>
                        updateImage(
                          { rotation: Number(event.target.value) },
                          `image-rotation-${selectedImage.id}`
                        )
                      }
                    />
                  </label>
                  <p className="editor-note">
                    {selectedImage.name} · 按原图比例 {selectedImage.aspect.toFixed(2)}
                  </p>
                  <button
                    className="editor-link"
                    type="button"
                    onClick={() => removeLayer(selectedImage.id)}
                  >
                    删除这个贴纸
                  </button>
                </section>
              ) : selectedSticker ? (
                <section className="editor-section">
                  <h5>选中的贴纸</h5>
                  <label className="editor-slider">
                    <span>
                      大小 <b>{Math.round(selectedSticker.size * 100)}%</b>
                    </span>
                    <input
                      type="range"
                      min={0.06}
                      max={0.6}
                      step={0.005}
                      value={selectedSticker.size}
                      onChange={(event) =>
                        updateSticker(
                          { size: Number(event.target.value) },
                          `sticker-size-${selectedSticker.id}`
                        )
                      }
                    />
                  </label>
                  <label className="editor-slider">
                    <span>
                      旋转 <b>{Math.round(selectedSticker.rotation)}°</b>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={360}
                      step={1}
                      value={selectedSticker.rotation}
                      onChange={(event) =>
                        updateSticker(
                          { rotation: Number(event.target.value) },
                          `sticker-rotation-${selectedSticker.id}`
                        )
                      }
                    />
                  </label>
                  <label className="editor-slider">
                    <span>
                      描边 <b>{(selectedSticker.strokeWidth * 100).toFixed(1)}%</b>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={0.04}
                      step={0.002}
                      value={selectedSticker.strokeWidth}
                      onChange={(event) =>
                        updateSticker(
                          { strokeWidth: Number(event.target.value) },
                          `sticker-stroke-${selectedSticker.id}`
                        )
                      }
                    />
                  </label>
                  <div className="editor-colors">
                    <label>
                      颜色
                      <input
                        type="color"
                        value={selectedSticker.color}
                        onChange={(event) =>
                          updateSticker(
                            { color: event.target.value },
                            `sticker-color-${selectedSticker.id}`
                          )
                        }
                      />
                    </label>
                    <label>
                      描边
                      <input
                        type="color"
                        value={selectedSticker.strokeColor}
                        onChange={(event) =>
                          updateSticker(
                            { strokeColor: event.target.value },
                            `sticker-stroke-color-${selectedSticker.id}`
                          )
                        }
                      />
                    </label>
                  </div>
                  <button
                    className="editor-link"
                    type="button"
                    onClick={() => removeLayer(selectedSticker.id)}
                  >
                    删除这个贴纸
                  </button>
                </section>
              ) : (
                <p className="editor-note">先加一个贴纸，再调整它的样式。</p>
              )}
            </>
          )}

          {tab === 'brush' && (
            <section className="editor-section">
              <h5>画笔</h5>
              <div className="brush-tool-grid">
                {BRUSH_TOOLS.map(({ tool, label, icon: Icon }) => (
                  <button
                    key={tool}
                    className={`brush-tool ${!eyedropper && brushTool === tool ? 'active' : ''}`}
                    type="button"
                    onClick={() => {
                      setEyedropper(false)
                      setBrushTool(tool)
                    }}
                  >
                    <Icon size={15} />
                    <span>{label}</span>
                  </button>
                ))}
              </div>

              <h6 className="editor-subhead">自定义笔刷</h6>
              <div className="custom-brush-grid">
                <button
                  className={`custom-brush-tile ${brushTip ? '' : 'active'}`}
                  type="button"
                  title="普通圆头画笔"
                  onClick={() => setBrushTip(null)}
                >
                  <span className="custom-brush-default">
                    <Brush size={15} />
                  </span>
                </button>
                {customBrushes.map((brush) => (
                  <div className="custom-brush-wrap" key={brush.id}>
                    <button
                      className={`custom-brush-tile ${
                        brushTip?.src === brush.tip ? 'active' : ''
                      }`}
                      type="button"
                      title={brush.name}
                      onClick={() => applyCustomBrush(brush)}
                    >
                      <img src={brush.tip} alt={brush.name} draggable={false} />
                    </button>
                    <button
                      className="custom-brush-del"
                      type="button"
                      title="删除这个笔刷"
                      onClick={() => {
                        setCustomBrushes(deleteCustomBrush(brush.id))
                        if (brushTip?.src === brush.tip) setBrushTip(null)
                      }}
                    >
                      <X size={10} />
                    </button>
                  </div>
                ))}
              </div>
              <div className="editor-tools">
                <button
                  className="editor-tool"
                  type="button"
                  onClick={() => brushFileRef.current?.click()}
                >
                  <Upload size={14} />
                  导入笔刷
                </button>
                <button
                  className="editor-tool"
                  type="button"
                  onClick={saveCurrentBrush}
                  disabled={!brushTip}
                >
                  <Save size={14} />
                  保存当前笔刷
                </button>
              </div>
              <input
                ref={brushFileRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (file) void importBrushFile(file)
                }}
              />
              <p className="editor-note">
                {brushTip
                  ? '当前使用自定义笔尖：保留笔尖原图颜色，粗细和不透明度仍然生效；直线、矩形等形状仍用圆头。'
                  : '圆头画笔使用下面的颜色；导入 PNG / WebP 笔尖后，自由画笔会按笔尖盖章。'}
              </p>

              <button className="editor-add" type="button" onClick={addBrushLayer}>
                <Plus size={14} />
                新建画笔图层
              </button>
              <p className="editor-note">
                {activeBrushLayer
                  ? `当前画在「${layerLabel(activeBrushLayer)}」${
                      activeBrushLayer.locked ? '，这层已锁定' : ''
                    }。`
                  : '落笔会自动新建一个画笔图层。'}
              </p>

              <div className="editor-colors">
                <label>
                  颜色
                  <input
                    type="color"
                    value={paintColor}
                    onChange={(event) => setPaintColor(event.target.value)}
                  />
                </label>
              </div>
              <div className="brush-swatches">
                {BRUSH_SWATCHES.map((color) => (
                  <button
                    key={color}
                    className={paintColor.toLowerCase() === color ? 'active' : ''}
                    type="button"
                    style={{ background: color }}
                    title={color}
                    aria-label={`使用颜色 ${color}`}
                    onClick={() => {
                      setEyedropper(false)
                      setPaintColor(color)
                    }}
                  />
                ))}
              </div>

              <button
                className={`editor-add ${eyedropper ? 'active' : ''}`}
                type="button"
                onClick={() => setEyedropper((value) => !value)}
              >
                <Pipette size={14} />
                {eyedropper ? '点画布取色' : '从画面取色'}
              </button>

              <label className="editor-slider">
                <span>
                  粗细 <b>{Math.round(paintSize * 100)}%</b>
                </span>
                <input
                  type="range"
                  min={0.005}
                  max={0.16}
                  step={0.005}
                  value={paintSize}
                  onChange={(event) => setPaintSize(Number(event.target.value))}
                />
              </label>
              <label className="editor-slider">
                <span>
                  不透明度 <b>{Math.round(paintOpacity * 100)}%</b>
                </span>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={paintOpacity}
                  onChange={(event) => setPaintOpacity(Number(event.target.value))}
                />
              </label>
              <div className="editor-tools">
                <button
                  className="editor-tool"
                  type="button"
                  onClick={clearBrush}
                  disabled={(activeBrushLayer?.strokes.length ?? 0) === 0}
                >
                  清空本层画笔
                </button>
              </div>
              <p className="editor-note">
                画笔图层和文字、贴纸一样在「图层」页管理，可调顺序和显隐；
                橡皮只擦画笔图层，不会擦掉原图。
                {isMobile ? '长按画面取色，也可以点「从画面取色」。' : '按住 Alt 在画布上也能取色。'}
              </p>
            </section>
          )}

          {tab === 'mosaic' && (
            <section className="editor-section">
              <h5>局部马赛克</h5>
              <button
                className={`editor-add ${mosaicActive ? 'active' : ''}`}
                type="button"
                onClick={() => setMosaicActive((value) => !value)}
              >
                <Brush size={14} />
                {mosaicActive ? '停止涂抹' : '开始涂抹'}
              </button>
              <label className="editor-slider">
                <span>
                  笔刷 <b>{Math.round(brushSize * 100)}%</b>
                </span>
                <input
                  type="range"
                  min={0.02}
                  max={0.16}
                  step={0.005}
                  value={brushSize}
                  onChange={(event) => setBrushSize(Number(event.target.value))}
                />
              </label>
              <label className="editor-slider">
                <span>
                  颗粒 <b>{(mosaic.blockSize * 100).toFixed(1)}%</b>
                </span>
                <input
                  type="range"
                  min={0.01}
                  max={0.06}
                  step={0.002}
                  value={mosaic.blockSize}
                  onChange={(event) => updateMosaicBlockSize(Number(event.target.value))}
                />
              </label>
              <div className="editor-tools">
                <button
                  className="editor-tool"
                  type="button"
                  onClick={clearMosaic}
                  disabled={mosaic.strokes.length === 0}
                >
                  清除马赛克
                </button>
              </div>
              <p className="editor-note">
                在画布上拖动涂抹；马赛克只作用于底图，文字和贴纸会盖在上面。
                已涂抹 {mosaic.strokes.length} 笔。
              </p>
            </section>
          )}

          {tab === 'layers' && (
            <section className="editor-section">
              <h5>图层</h5>
              {layers.length === 0 ? (
                <p className="editor-note">添加文字或贴纸后，会在这里出现。</p>
              ) : (
                <div className="layer-list">
                  {[...layers].reverse().map((layer) => {
                    const index = layers.findIndex((item) => item.id === layer.id)
                    const Icon = layerIcon(layer)
                    return (
                      <div
                        className={`layer-row ${selectedLayerId === layer.id ? 'active' : ''}`}
                        key={layer.id}
                      >
                        <button
                          className="layer-main"
                          type="button"
                          onClick={() => {
                            setSelectedLayerId(layer.id)
                            if (gif && layer.frames?.length) {
                              setPlaying(false)
                              const target = clamp(
                                layer.frames[0],
                                0,
                                gif.frames.length - 1
                              )
                              setFrameIndex(target)
                              setFrameSelection([target])
                            }
                          }}
                        >
                          <Icon size={12} />
                          <span>{layerLabel(layer)}</span>
                          {layer.frames?.length ? (
                            <span className="layer-frames">{frameBadge(layer.frames)}</span>
                          ) : null}
                        </button>
                        <button
                          className="layer-btn"
                          type="button"
                          title={layer.visible ? '隐藏图层' : '显示图层'}
                          onClick={() => toggleLayerVisible(layer.id)}
                        >
                          {layer.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                        </button>
                        <button
                          className="layer-btn"
                          type="button"
                          title={layer.locked ? '解锁图层' : '锁定图层'}
                          onClick={() => toggleLayerLock(layer.id)}
                        >
                          {layer.locked ? <Lock size={12} /> : <Unlock size={12} />}
                        </button>
                        <button
                          className="layer-btn"
                          type="button"
                          title="上移一层"
                          onClick={() => moveLayer(layer.id, 1)}
                          disabled={index === layers.length - 1}
                        >
                          <ArrowUp size={12} />
                        </button>
                        <button
                          className="layer-btn"
                          type="button"
                          title="下移一层"
                          onClick={() => moveLayer(layer.id, -1)}
                          disabled={index === 0}
                        >
                          <ArrowDown size={12} />
                        </button>
                        <button
                          className="layer-btn danger"
                          type="button"
                          title="删除图层"
                          onClick={() => removeLayer(layer.id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}
              {gif && selectedLayer && (
                <div className="layer-scope">
                  <span className="layer-scope-label">作用帧</span>
                  <div className="editor-options">
                    <button
                      className={!selectedLayer.frames?.length ? 'active' : ''}
                      type="button"
                      onClick={() => setLayerFrames(selectedLayer.id, undefined)}
                    >
                      全部帧
                    </button>
                    <button
                      className={selectedLayer.frames?.length ? 'active' : ''}
                      type="button"
                      onClick={() => setLayerFrames(selectedLayer.id, [currentFrameIndex()])}
                    >
                      仅当前帧
                    </button>
                    <button
                      type="button"
                      disabled={frameSelection.length === 0}
                      onClick={() =>
                        setLayerFrames(
                          selectedLayer.id,
                          frameSelection
                            .filter((frame) => frame >= 0 && frame < (gif?.frames.length ?? 0))
                            .sort((a, b) => a - b)
                        )
                      }
                    >
                      多选帧
                    </button>
                    <button
                      type="button"
                      title={`应用到画面页选定的帧范围（第 ${Math.min(rangeStart, rangeEnd)}-${Math.max(rangeStart, rangeEnd)} 帧）`}
                      onClick={() => setLayerFrames(selectedLayer.id, rangeFrameIndices())}
                    >
                      指定范围
                    </button>
                  </div>
                </div>
              )}
              <p className="editor-note">
                列表从上到下对应画面的上层到下层。锁定的图层不能拖动；标有「帧N」的图层只在对应帧显示。
              </p>
            </section>
          )}

          {tab === 'export' && (
            <>
              <section className="editor-section">
                <h5>导出</h5>
                <div className="editor-options">
                  <button
                    className={preset === 'wechat' ? 'active' : ''}
                    type="button"
                    onClick={() => choosePreset('wechat')}
                  >
                    微信表情
                  </button>
                  <button
                    className={preset === 'original' ? 'active' : ''}
                    type="button"
                    onClick={() => choosePreset('original')}
                  >
                    原图尺寸
                  </button>
                </div>
                <p className="editor-note">
                  {preset === 'wechat'
                    ? gif
                      ? '1:1 · 240×240 · GIF 动图，不超过 500KB；超限会自动降低颜色数与帧率，微信动图建议不超过 3 秒。'
                      : '1:1 · 240×240 · 不超过 500KB。超限时会自动转 JPEG，透明背景会丢失。'
                    : gif
                      ? `保持当前裁剪 ${cropInfo.width}×${cropInfo.height} · GIF 动图`
                      : `保持当前裁剪 ${cropInfo.width}×${cropInfo.height} · PNG`}
                </p>
                <h5>描边与裁边</h5>
                <label className="editor-check">
                  <input
                    type="checkbox"
                    checked={outlineOn}
                    onChange={(event) => setOutlineOn(event.target.checked)}
                  />
                  加描边
                </label>
                {outlineOn && (
                  <>
                    <div className="editor-swatches">
                      {['#ffffff', '#000000', '#ffd43b', '#ff5a3c', '#3b82f6'].map(
                        (color) => (
                          <button
                            key={color}
                            className={`editor-swatch ${outlineColor === color ? 'active' : ''}`}
                            type="button"
                            style={{ background: color }}
                            onClick={() => setOutlineColor(color)}
                            title={color}
                          />
                        )
                      )}
                      <input
                        className="editor-color"
                        type="color"
                        value={outlineColor}
                        onChange={(event) => setOutlineColor(event.target.value)}
                        title="自定义描边颜色"
                      />
                    </div>
                    <label className="editor-range">
                      <span>宽度</span>
                      <input
                        type="range"
                        min={1}
                        max={15}
                        step={1}
                        value={outlineWidth}
                        onChange={(event) =>
                          setOutlineWidth(Number(event.target.value) || 1)
                        }
                      />
                      <em>{outlineWidth}%</em>
                    </label>
                  </>
                )}
                <label className="editor-check">
                  <input
                    type="checkbox"
                    checked={trimOn}
                    onChange={(event) => setTrimOn(event.target.checked)}
                  />
                  裁掉透明边
                </label>
                <p className="editor-note">
                  只在导出、复制或保存时应用，画布预览不变；描边按透明区域向外扩展，裁边只去掉透明边距。
                </p>
                {exportError && <div className="editor-error">{exportError}</div>}
                <button
                  className="editor-save"
                  type="button"
                  onClick={() => void handleExport()}
                  disabled={saving || sending !== null || !work}
                >
                  {saving ? '导出中…' : '导出为新表情包'}
                </button>
              </section>

              <section className="editor-section">
                <h5>发送</h5>
                <div className="editor-tools">
                  {platform.capabilities.clipboardImage && (
                    <button
                      className="editor-tool"
                      type="button"
                      onClick={() => void handleCopyImage()}
                      disabled={sending !== null || saving || !work}
                    >
                      <Copy size={14} />
                      {sending === 'copy' ? '复制中…' : '复制图片'}
                    </button>
                  )}
                  <button
                    className="editor-tool"
                    type="button"
                    onClick={() => void handleSaveAs()}
                    disabled={sending !== null || saving || !work}
                  >
                    <Save size={14} />
                    {sending === 'save'
                      ? '保存中…'
                      : platform.capabilities.saveToAlbum
                        ? '保存到相册'
                        : '另存为'}
                  </button>
                  <button
                    className="editor-tool"
                    type="button"
                    onClick={() => void handleShare()}
                    disabled={sending !== null || saving || !work}
                  >
                    <Share2 size={14} />
                    {sending === 'share' ? '分享中…' : '分享'}
                  </button>
                </div>
                <p className="editor-note">
                  {platform.capabilities.systemShare
                    ? '不想入库时可以直接用这里：分享会打开系统面板，保存到相册会存一份原图。'
                    : '不想入库时可以直接用这里：复制图片后到聊天窗口粘贴，分享会复制文件。'}
                </p>
              </section>
            </>
          )}
        </aside>
      </div>

      {stickerPickerOpen && (
        <div
          className="editor-picker-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setStickerPickerOpen(false)
          }}
        >
          <div className="editor-picker">
            <div className="editor-picker-head">
              <div>
                <h4>从图库选择贴纸</h4>
                <p>选中后按原图比例加入画面；动图只取第一帧。</p>
              </div>
              <button
                className="icon-button"
                type="button"
                onClick={() => setStickerPickerOpen(false)}
                title="关闭"
              >
                <X size={16} />
              </button>
            </div>
            <input
              className="editor-picker-search"
              type="search"
              value={stickerPickerQuery}
              onChange={(event) => setStickerPickerQuery(event.target.value)}
              placeholder="搜索名称或标签"
              autoFocus
            />
            {pickerAssets.length === 0 ? (
              <p className="editor-note">没有找到可用的表情。</p>
            ) : (
              <div className="editor-picker-grid">
                {pickerAssets.map((asset) => (
                  <button
                    className="editor-picker-item"
                    key={asset.id}
                    type="button"
                    title={asset.name}
                    onClick={() => void useLibrarySticker(asset)}
                  >
                    <Thumb id={asset.id} />
                    <span>{asset.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {draftPrompt && (
        <div className="editor-confirm-backdrop">
          <div className="editor-confirm">
            <h4>发现上次未完成的编辑</h4>
            <p>
              保存于 {new Date(draftPrompt.updatedAt).toLocaleString('zh-CN')}。要接着改，还是从原图重新开始？
            </p>
            <div className="editor-confirm-actions">
              <button
                className="editor-tool"
                type="button"
                onClick={() => discardDraft(draftPrompt)}
              >
                从头开始
              </button>
              <button
                className="primary"
                type="button"
                onClick={() => restoreDraft(draftPrompt)}
              >
                恢复草稿
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmClose && (
        <div
          className="editor-confirm-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setConfirmClose(false)
          }}
        >
          <div className="editor-confirm">
            <h4>{autoDraft ? '关闭编辑器？' : '放弃这次编辑？'}</h4>
            <p>
              {autoDraft
                ? '编辑草稿已开启自动保存，下次打开可以接着修改；也可以放弃本次修改（会清除草稿）。'
                : '关闭后，裁剪、文字、贴纸、画笔和马赛克等修改都会丢失。'}
            </p>
            <div className="editor-confirm-actions">
              <button
                className="editor-tool"
                type="button"
                onClick={() => setConfirmClose(false)}
              >
                继续编辑
              </button>
              <button
                className={autoDraft ? 'editor-tool' : 'primary'}
                type="button"
                onClick={() => {
                  skipDraftSaveRef.current = true
                  void deleteDraft(asset.id).catch(() => {})
                  onClose()
                }}
              >
                放弃并关闭
              </button>
              {autoDraft && (
                <button
                  className="primary"
                  type="button"
                  onClick={() => void saveDraftAndClose()}
                >
                  保存草稿并关闭
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
