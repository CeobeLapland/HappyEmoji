import { encodeGif } from './gif'
import { outlineCanvas, outlineSequence } from './outline'

export type TextAlign = 'left' | 'center' | 'right'

export type StickerKind = 'arrow' | 'circle' | 'question' | 'exclamation' | 'bubble'

export const STICKER_KINDS: StickerKind[] = ['arrow', 'circle', 'question', 'exclamation', 'bubble']

export const STICKER_LABELS: Record<StickerKind, string> = {
  arrow: '箭头',
  circle: '圆圈',
  question: '问号',
  exclamation: '感叹号',
  bubble: '气泡'
}

export type LayerBase = {
  id: string
  x: number
  y: number
  rotation: number
  visible: boolean
  locked: boolean
  // 只在这些动图帧上显示；不填表示全部帧。
  frames?: number[]
}

export type TextLayer = LayerBase & {
  kind: 'text'
  text: string
  size: number
  color: string
  strokeColor: string
  strokeWidth: number
  align: TextAlign
  fontFamily: string
  lineHeight: number
  background: string
  wrapWidth: number
}

export type StickerLayer = LayerBase & {
  kind: 'sticker'
  sticker: StickerKind
  size: number
  color: string
  strokeColor: string
  strokeWidth: number
}

export type ImageLayer = LayerBase & {
  kind: 'image'
  src: string
  aspect: number
  size: number
  name: string
}

export type MosaicStroke = {
  x: number
  y: number
  r: number
  frames?: number[]
}

export type MosaicState = {
  strokes: MosaicStroke[]
  blockSize: number
}

export type BrushTool = 'free' | 'line' | 'rect' | 'ellipse' | 'arrow' | 'erase'

export type BrushPoint = {
  x: number
  y: number
  // 压感笔（pointerType=pen）的笔压系数，0.2–1.6；鼠标/手指不填
  pressure?: number
}

export type BrushStroke = {
  tool: BrushTool
  color: string
  size: number
  opacity: number
  points: BrushPoint[]
  // 自定义笔刷的笔尖图片；不填表示普通圆头。
  tip?: string
  tipAspect?: number
}

export type BrushState = {
  strokes: BrushStroke[]
}

export type BrushLayer = LayerBase & {
  kind: 'brush'
  strokes: BrushStroke[]
}

export type Layer = TextLayer | StickerLayer | ImageLayer | BrushLayer

export type Rect = {
  x: number
  y: number
  w: number
  h: number
}

export type CropHandleName = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'move'

export type CropHandle = {
  name: CropHandleName
  x: number
  y: number
}

export type EditorRenderState = {
  crop: Rect
  layers: Layer[]
  mosaic: MosaicState
  selectedLayerId: string | null
  rotation: number
  flipH: boolean
  flipV: boolean
  images?: Map<string, HTMLImageElement>
}

export type ExportPreset = 'wechat' | 'original'

export type ExportPolish = {
  outline?: {
    color: string
    widthRatio: number
  }
  trim?: boolean
}

export type AspectMode = 'free' | 'original' | 'square' | '4:3' | '16:9'

export type EditorDraftState = {
  title: string
  rotation: number
  flipH: boolean
  flipV: boolean
  crop: Rect
  aspectMode: AspectMode
  preset: ExportPreset
  layers: Layer[]
  mosaic: MosaicState
  selectedLayerId?: string | null
}

export type ExportResult = {
  blob: Blob
  width: number
  height: number
  format: 'png' | 'jpeg' | 'gif'
}

export type TextBox = {
  width: number
  height: number
  left: number
  fontSize: number
  lineHeight: number
  lines: string[]
}

export const FONT_OPTIONS = [
  {
    label: '微软雅黑',
    value: '"Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", sans-serif'
  },
  { label: '黑体', value: '"SimHei", "Microsoft YaHei", sans-serif' },
  { label: '宋体', value: '"SimSun", "Songti SC", serif' },
  { label: '楷体', value: '"KaiTi", "STKaiti", serif' },
  { label: 'Arial', value: 'Arial, "Microsoft YaHei", sans-serif' },
  {
    label: 'Impact',
    value: 'Impact, "Arial Black", "Microsoft YaHei", sans-serif'
  }
]

export const DEFAULT_FONT_FAMILY = FONT_OPTIONS[0].value

const FONT_FAMILY = DEFAULT_FONT_FAMILY
const WECHAT_MAX_BYTES = 500 * 1024
const MIN_CROP = 16

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function buildWorkingCanvasFromSource(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  rotation: number,
  flipH: boolean,
  flipV: boolean
): HTMLCanvasElement {
  const swapped = rotation % 180 !== 0
  const width = swapped ? sourceHeight : sourceWidth
  const height = swapped ? sourceWidth : sourceHeight

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height

  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建画布')

  ctx.translate(width / 2, height / 2)
  ctx.rotate((rotation * Math.PI) / 180)
  ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1)
  ctx.drawImage(source, -sourceWidth / 2, -sourceHeight / 2)

  return canvas
}

export function buildWorkingCanvas(
  bitmap: ImageBitmap,
  rotation: number,
  flipH: boolean,
  flipV: boolean
): HTMLCanvasElement {
  return buildWorkingCanvasFromSource(
    bitmap,
    bitmap.width,
    bitmap.height,
    rotation,
    flipH,
    flipV
  )
}

export function clampCrop(
  rect: Rect,
  imageWidth: number,
  imageHeight: number,
  minSize = MIN_CROP
): Rect {
  const minW = Math.min(minSize, imageWidth)
  const minH = Math.min(minSize, imageHeight)
  const w = Math.min(imageWidth, Math.max(minW, rect.w))
  const h = Math.min(imageHeight, Math.max(minH, rect.h))
  return {
    x: Math.min(imageWidth - w, Math.max(0, rect.x)),
    y: Math.min(imageHeight - h, Math.max(0, rect.y)),
    w,
    h
  }
}

export function aspectCrop(
  imageWidth: number,
  imageHeight: number,
  aspect: number,
  centerX: number,
  centerY: number
): Rect {
  let w = imageWidth
  let h = imageHeight
  if (imageWidth / imageHeight > aspect) {
    w = imageHeight * aspect
    h = imageHeight
  } else {
    w = imageWidth
    h = imageWidth / aspect
  }
  return {
    x: clamp(centerX - w / 2, 0, imageWidth - w),
    y: clamp(centerY - h / 2, 0, imageHeight - h),
    w,
    h
  }
}

export function squareCrop(rect: Rect, imageWidth: number, imageHeight: number): Rect {
  const side = Math.max(1, Math.min(rect.w, rect.h, imageWidth, imageHeight))
  return {
    x: clamp(rect.x + (rect.w - side) / 2, 0, imageWidth - side),
    y: clamp(rect.y + (rect.h - side) / 2, 0, imageHeight - side),
    w: side,
    h: side
  }
}

export function cropHandles(crop: Rect): CropHandle[] {
  const cx = crop.x + crop.w / 2
  const cy = crop.y + crop.h / 2
  return [
    { name: 'nw', x: crop.x, y: crop.y },
    { name: 'n', x: cx, y: crop.y },
    { name: 'ne', x: crop.x + crop.w, y: crop.y },
    { name: 'e', x: crop.x + crop.w, y: cy },
    { name: 'se', x: crop.x + crop.w, y: crop.y + crop.h },
    { name: 's', x: cx, y: crop.y + crop.h },
    { name: 'sw', x: crop.x, y: crop.y + crop.h },
    { name: 'w', x: crop.x, y: cy }
  ]
}

export function resizeCrop(
  start: Rect,
  handle: CropHandleName,
  dx: number,
  dy: number,
  imageWidth: number,
  imageHeight: number,
  aspect: number | null
): Rect {
  if (handle === 'move') {
    return {
      ...start,
      x: clamp(start.x + dx, 0, imageWidth - start.w),
      y: clamp(start.y + dy, 0, imageHeight - start.h)
    }
  }

  const minW = Math.min(MIN_CROP, imageWidth)
  const minH = Math.min(MIN_CROP, imageHeight)

  if (!aspect) {
    let x = start.x
    let y = start.y
    let w = start.w
    let h = start.h

    if (handle.includes('w')) {
      const nextX = clamp(start.x + dx, 0, start.x + start.w - minW)
      w = start.x + start.w - nextX
      x = nextX
    }
    if (handle.includes('e')) {
      w = clamp(start.w + dx, minW, imageWidth - start.x)
    }
    if (handle.includes('n')) {
      const nextY = clamp(start.y + dy, 0, start.y + start.h - minH)
      h = start.y + start.h - nextY
      y = nextY
    }
    if (handle.includes('s')) {
      h = clamp(start.h + dy, minH, imageHeight - start.y)
    }

    return { x, y, w, h }
  }

  if (handle === 'e' || handle === 'w') {
    const cx = start.x + start.w / 2
    const cy = start.y + start.h / 2
    let w =
      handle === 'e'
        ? clamp(start.w + dx * 2, minW, (imageWidth - cx) * 2)
        : clamp(start.w - dx * 2, minW, cx * 2)
    let h = w / aspect
    if (h > imageHeight) {
      h = imageHeight
      w = h * aspect
    }
    return {
      x: clamp(cx - w / 2, 0, imageWidth - w),
      y: clamp(cy - h / 2, 0, imageHeight - h),
      w,
      h
    }
  }

  if (handle === 'n' || handle === 's') {
    const cx = start.x + start.w / 2
    const cy = start.y + start.h / 2
    let h =
      handle === 's'
        ? clamp(start.h + dy * 2, minH, (imageHeight - cy) * 2)
        : clamp(start.h - dy * 2, minH, cy * 2)
    let w = h * aspect
    if (w > imageWidth) {
      w = imageWidth
      h = w / aspect
    }
    return {
      x: clamp(cx - w / 2, 0, imageWidth - w),
      y: clamp(cy - h / 2, 0, imageHeight - h),
      w,
      h
    }
  }

  const anchorX = handle.includes('w') ? start.x + start.w : start.x
  const anchorY = handle.includes('n') ? start.y + start.h : start.y
  const nextW = handle.includes('e') ? start.w + dx : start.w - dx
  const nextH = handle.includes('s') ? start.h + dy : start.h - dy

  let w = Math.max(nextW, nextH * aspect, minW)
  let h = w / aspect

  const maxW = handle.includes('w') ? anchorX : imageWidth - anchorX
  const maxH = handle.includes('n') ? anchorY : imageHeight - anchorY

  if (w > maxW) {
    w = maxW
    h = w / aspect
  }
  if (h > maxH) {
    h = maxH
    w = h * aspect
  }
  if (w < minW) {
    w = minW
    h = w / aspect
  }
  if (h < minH) {
    h = minH
    w = h * aspect
  }

  return {
    x: handle.includes('w') ? anchorX - w : anchorX,
    y: handle.includes('n') ? anchorY - h : anchorY,
    w,
    h
  }
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.length > 0 ? text.split('\n') : ['']
  const lines: string[] = []

  for (const paragraph of paragraphs) {
    if (paragraph.length === 0) {
      lines.push('')
      continue
    }

    let current = ''
    for (const char of paragraph) {
      const next = current + char
      if (current && ctx.measureText(next).width > maxWidth) {
        lines.push(current)
        current = char
      } else {
        current = next
      }
    }
    lines.push(current)
  }

  return lines
}

function fontOf(layer: TextLayer, fontSize: number): string {
  return `700 ${fontSize}px ${layer.fontFamily || FONT_FAMILY}`
}

function measureTextLayer(
  ctx: CanvasRenderingContext2D,
  layer: TextLayer,
  width: number,
  height: number
): TextBox {
  const fontSize = Math.max(1, layer.size * height)
  ctx.font = fontOf(layer, fontSize)

  const wrapWidth = layer.wrapWidth > 0 ? layer.wrapWidth : 1
  const lines = wrapTextLines(ctx, layer.text, Math.max(1, wrapWidth * width))
  const lineHeight = fontSize * (layer.lineHeight > 0 ? layer.lineHeight : 1.25)
  const textWidth = Math.max(1, ...lines.map((line) => ctx.measureText(line).width))
  const boxHeight = lineHeight * lines.length
  const left =
    layer.align === 'center' ? -textWidth / 2 : layer.align === 'right' ? -textWidth : 0

  return { width: textWidth, height: boxHeight, left, fontSize, lineHeight, lines }
}

function textBackgroundPad(layer: TextLayer, box: TextBox): number {
  return layer.background ? box.fontSize * 0.35 : 0
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  const r = Math.min(radius, width / 2, height / 2)
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + width - r, y)
  ctx.arcTo(x + width, y, x + width, y + r, r)
  ctx.lineTo(x + width, y + height - r)
  ctx.arcTo(x + width, y + height, x + width - r, y + height, r)
  ctx.lineTo(x + r, y + height)
  ctx.arcTo(x, y + height, x, y + height - r, r)
  ctx.lineTo(x, y + r)
  ctx.arcTo(x, y, x + r, y, r)
  ctx.closePath()
}

function drawTextLayer(
  ctx: CanvasRenderingContext2D,
  layer: TextLayer,
  width: number,
  height: number
): void {
  const box = measureTextLayer(ctx, layer, width, height)
  const bgPad = textBackgroundPad(layer, box)

  ctx.save()
  ctx.translate(layer.x * width, layer.y * height)
  ctx.rotate((layer.rotation * Math.PI) / 180)
  ctx.font = fontOf(layer, box.fontSize)
  ctx.textAlign = layer.align
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'

  if (layer.background) {
    ctx.fillStyle = layer.background
    ctx.beginPath()
    roundedRectPath(
      ctx,
      box.left - bgPad,
      -box.height / 2 - bgPad,
      box.width + bgPad * 2,
      box.height + bgPad * 2,
      box.fontSize * 0.22
    )
    ctx.fill()
  }

  ctx.fillStyle = layer.color

  const strokeWidth = layer.strokeWidth * height
  if (strokeWidth > 0) {
    ctx.lineWidth = strokeWidth
    ctx.strokeStyle = layer.strokeColor
  }

  const startY = -((box.lines.length - 1) * box.lineHeight) / 2
  box.lines.forEach((line, index) => {
    const lineY = startY + index * box.lineHeight
    if (strokeWidth > 0) ctx.strokeText(line, 0, lineY)
    ctx.fillText(line, 0, lineY)
  })
  ctx.restore()
}

function drawStickerLayer(
  ctx: CanvasRenderingContext2D,
  layer: StickerLayer,
  width: number,
  height: number
): void {
  const side = Math.max(8, layer.size * Math.min(width, height))
  const lineWidth = Math.max(1, layer.strokeWidth * height)

  ctx.save()
  ctx.translate(layer.x * width, layer.y * height)
  ctx.rotate((layer.rotation * Math.PI) / 180)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.fillStyle = layer.color
  ctx.strokeStyle = layer.strokeColor
  ctx.lineWidth = lineWidth

  if (layer.sticker === 'arrow') {
    const points: [number, number][] = [
      [-0.45, -0.1],
      [0.08, -0.1],
      [0.08, -0.32],
      [0.45, 0],
      [0.08, 0.32],
      [0.08, 0.1],
      [-0.45, 0.1]
    ]
    ctx.beginPath()
    points.forEach(([x, y], index) => {
      if (index === 0) ctx.moveTo(x * side, y * side)
      else ctx.lineTo(x * side, y * side)
    })
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  } else if (layer.sticker === 'circle') {
    ctx.strokeStyle = layer.strokeColor
    ctx.lineWidth = Math.max(2, lineWidth * 1.6)
    ctx.beginPath()
    ctx.arc(0, 0, side / 2, 0, Math.PI * 2)
    ctx.stroke()

    ctx.strokeStyle = layer.color
    ctx.lineWidth = Math.max(1, lineWidth * 0.8)
    ctx.beginPath()
    ctx.arc(0, 0, Math.max(1, side / 2 - lineWidth * 0.6), 0, Math.PI * 2)
    ctx.stroke()
  } else if (layer.sticker === 'question' || layer.sticker === 'exclamation') {
    const glyph = layer.sticker === 'question' ? '?' : '!'
    ctx.font = `900 ${side * 0.92}px ${FONT_FAMILY}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    if (lineWidth > 0) {
      ctx.strokeStyle = layer.strokeColor
      ctx.lineWidth = lineWidth
      ctx.strokeText(glyph, 0, 0)
    }
    ctx.fillStyle = layer.color
    ctx.fillText(glyph, 0, 0)
  } else {
    const bubbleWidth = side * 0.9
    const bubbleHeight = side * 0.62
    const left = -bubbleWidth / 2
    const top = -bubbleHeight / 2 - side * 0.05

    ctx.beginPath()
    roundedRectPath(ctx, left, top, bubbleWidth, bubbleHeight, side * 0.16)
    ctx.fill()
    ctx.stroke()

    ctx.beginPath()
    ctx.moveTo(-side * 0.16, top + bubbleHeight - 1)
    ctx.lineTo(-side * 0.06, top + bubbleHeight + side * 0.18)
    ctx.lineTo(side * 0.08, top + bubbleHeight - 1)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  }

  ctx.restore()
}

function imageLayerBox(
  layer: ImageLayer,
  width: number,
  height: number
): { w: number; h: number } {
  const side = Math.max(8, layer.size * Math.min(width, height))
  const aspect = layer.aspect > 0 ? layer.aspect : 1
  return aspect >= 1
    ? { w: side, h: side / aspect }
    : { w: side * aspect, h: side }
}

function drawImageLayer(
  ctx: CanvasRenderingContext2D,
  layer: ImageLayer,
  width: number,
  height: number,
  images: Map<string, HTMLImageElement> | undefined
): void {
  const image = images?.get(layer.src)
  if (!image) return

  const { w, h } = imageLayerBox(layer, width, height)
  ctx.save()
  ctx.translate(layer.x * width, layer.y * height)
  ctx.rotate((layer.rotation * Math.PI) / 180)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, -w / 2, -h / 2, w, h)
  ctx.restore()
}

function drawLayerSelection(
  ctx: CanvasRenderingContext2D,
  layer: Layer,
  width: number,
  height: number
): void {
  if (layer.kind === 'brush') return

  const pad = Math.max(4, height * 0.008)

  ctx.save()
  ctx.translate(layer.x * width, layer.y * height)
  ctx.rotate((layer.rotation * Math.PI) / 180)
  ctx.strokeStyle = '#c4472b'
  ctx.lineWidth = Math.max(1.5, height * 0.003)
  ctx.setLineDash([height * 0.012, height * 0.008])

  if (layer.kind === 'text') {
    const box = measureTextLayer(ctx, layer, width, height)
    const bgPad = textBackgroundPad(layer, box)
    ctx.strokeRect(
      box.left - pad - bgPad,
      -box.height / 2 - pad - bgPad,
      box.width + (pad + bgPad) * 2,
      box.height + (pad + bgPad) * 2
    )
  } else if (layer.kind === 'image') {
    const { w, h } = imageLayerBox(layer, width, height)
    ctx.strokeRect(-w / 2 - pad, -h / 2 - pad, w + pad * 2, h + pad * 2)
  } else {
    const side = Math.max(8, layer.size * Math.min(width, height))
    ctx.strokeRect(-side / 2 - pad, -side / 2 - pad, side + pad * 2, side + pad * 2)
  }

  ctx.restore()
}

export type LayerView = {
  crop: Rect
  workWidth: number
  workHeight: number
  rotation: number
  flipH: boolean
  flipV: boolean
  frameIndex?: number
  images?: Map<string, HTMLImageElement>
}

export function layerOnFrame(
  frames: number[] | undefined,
  frameIndex: number | undefined
): boolean {
  if (!frames || frames.length === 0) return true
  if (frameIndex === undefined) return true
  return frames.includes(frameIndex)
}

export function drawLayers(
  ctx: CanvasRenderingContext2D,
  layers: Layer[],
  width: number,
  height: number,
  selectedId: string | null,
  view: LayerView
): void {
  for (const layer of layers) {
    if (!layer.visible) continue
    if (!layerOnFrame(layer.frames, view.frameIndex)) continue
    if (layer.kind === 'text') {
      drawTextLayer(ctx, layer, width, height)
    } else if (layer.kind === 'sticker') {
      drawStickerLayer(ctx, layer, width, height)
    } else if (layer.kind === 'image') {
      drawImageLayer(ctx, layer, width, height, view.images)
    } else {
      drawBrush(
        ctx.canvas,
        { strokes: layer.strokes },
        view.crop,
        view.workWidth,
        view.workHeight,
        view.rotation,
        view.flipH,
        view.flipV,
        view.images
      )
    }
  }

  if (!selectedId) return
  const selected = layers.find((layer) => layer.id === selectedId)
  if (
    !selected ||
    !selected.visible ||
    selected.kind === 'brush' ||
    !layerOnFrame(selected.frames, view.frameIndex)
  ) {
    return
  }

  drawLayerSelection(ctx, selected, width, height)
}

export function mosaicSourceToWork(
  stroke: MosaicStroke,
  rotation: number,
  flipH: boolean,
  flipV: boolean
): MosaicStroke {
  const rad = (rotation * Math.PI) / 180
  const dx = (flipH ? -1 : 1) * (stroke.x - 0.5)
  const dy = (flipV ? -1 : 1) * (stroke.y - 0.5)

  return {
    x: 0.5 + Math.cos(rad) * dx - Math.sin(rad) * dy,
    y: 0.5 + Math.sin(rad) * dx + Math.cos(rad) * dy,
    r: stroke.r
  }
}

export function mosaicWorkToSource(
  stroke: MosaicStroke,
  rotation: number,
  flipH: boolean,
  flipV: boolean
): MosaicStroke {
  const rad = (rotation * Math.PI) / 180
  const dx = stroke.x - 0.5
  const dy = stroke.y - 0.5
  const rx = Math.cos(rad) * dx + Math.sin(rad) * dy
  const ry = -Math.sin(rad) * dx + Math.cos(rad) * dy

  return {
    x: 0.5 + rx * (flipH ? -1 : 1),
    y: 0.5 + ry * (flipV ? -1 : 1),
    r: stroke.r
  }
}

export function drawMosaic(
  base: HTMLCanvasElement,
  work: HTMLCanvasElement,
  crop: Rect,
  mosaic: MosaicState,
  rotation: number,
  flipH: boolean,
  flipV: boolean,
  frameIndex?: number
): void {
  const strokes = mosaic.strokes.filter((stroke) =>
    layerOnFrame(stroke.frames, frameIndex)
  )
  if (strokes.length === 0) return

  const ctx = base.getContext('2d')
  if (!ctx) return

  const scaleX = base.width / crop.w
  const scaleY = base.height / crop.h
  const minWork = Math.min(work.width, work.height)
  const blockSize = Math.max(2, Math.round(mosaic.blockSize * Math.min(base.width, base.height)))

  const small = document.createElement('canvas')
  small.width = Math.max(1, Math.ceil(base.width / blockSize))
  small.height = Math.max(1, Math.ceil(base.height / blockSize))
  const smallCtx = small.getContext('2d')
  if (!smallCtx) return
  smallCtx.imageSmoothingQuality = 'high'
  smallCtx.drawImage(base, 0, 0, small.width, small.height)

  ctx.save()
  ctx.beginPath()
  for (const stroke of strokes) {
    const mapped = mosaicSourceToWork(stroke, rotation, flipH, flipV)
    const cx = (mapped.x * work.width - crop.x) * scaleX
    const cy = (mapped.y * work.height - crop.y) * scaleY
    const rx = Math.max(1, stroke.r * minWork * scaleX)
    const ry = Math.max(1, stroke.r * minWork * scaleY)
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2)
  }
  ctx.clip()
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(small, 0, 0, base.width, base.height)
  ctx.restore()
}

function brushPointToTarget(
  point: BrushPoint,
  crop: Rect,
  workWidth: number,
  workHeight: number,
  scaleX: number,
  scaleY: number,
  rotation: number,
  flipH: boolean,
  flipV: boolean
): BrushPoint {
  const mapped = mosaicSourceToWork({ ...point, r: 0 }, rotation, flipH, flipV)
  return {
    x: (mapped.x * workWidth - crop.x) * scaleX,
    y: (mapped.y * workHeight - crop.y) * scaleY
  }
}

function drawBrushTipStroke(
  ctx: CanvasRenderingContext2D,
  stroke: BrushStroke,
  points: BrushPoint[],
  image: HTMLImageElement,
  minWork: number,
  lineScale: number
): void {
  const size = Math.max(1, stroke.size * minWork * lineScale)
  const aspect = stroke.tipAspect && stroke.tipAspect > 0 ? stroke.tipAspect : 1
  const drawWidth = aspect >= 1 ? size : size * aspect
  const drawHeight = aspect >= 1 ? size / aspect : size
  const spacing = Math.max(1, Math.min(drawWidth, drawHeight) * 0.22)

  const stamp = (x: number, y: number, angle: number): void => {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(angle)
    ctx.drawImage(image, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight)
    ctx.restore()
  }

  if (points.length === 1) {
    stamp(points[0].x, points[0].y, 0)
    return
  }

  let carry = 0
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1]
    const to = points[index]
    const dx = to.x - from.x
    const dy = to.y - from.y
    const length = Math.hypot(dx, dy)
    if (length < 0.001) continue

    const angle = Math.atan2(dy, dx)
    let distance = carry
    while (distance <= length) {
      const ratio = distance / length
      stamp(from.x + dx * ratio, from.y + dy * ratio, angle)
      distance += spacing
    }
    carry = distance - length
  }
}

export function drawBrush(
  target: HTMLCanvasElement,
  brush: BrushState,
  crop: Rect,
  workWidth: number,
  workHeight: number,
  rotation: number,
  flipH: boolean,
  flipV: boolean,
  images?: Map<string, HTMLImageElement>
): void {
  if (brush.strokes.length === 0) return

  const layer = document.createElement('canvas')
  layer.width = target.width
  layer.height = target.height
  const ctx = layer.getContext('2d')
  if (!ctx) return

  const scaleX = target.width / crop.w
  const scaleY = target.height / crop.h
  const lineScale = (scaleX + scaleY) / 2
  const minWork = Math.min(workWidth, workHeight)

  const mapPoint = (point: BrushPoint) =>
    brushPointToTarget(
      point,
      crop,
      workWidth,
      workHeight,
      scaleX,
      scaleY,
      rotation,
      flipH,
      flipV
    )

  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  for (const stroke of brush.strokes) {
    if (stroke.points.length === 0) continue

    ctx.globalAlpha = clamp(stroke.opacity, 0, 1)
    ctx.globalCompositeOperation = stroke.tool === 'erase' ? 'destination-out' : 'source-over'
    ctx.strokeStyle = stroke.color
    ctx.fillStyle = stroke.color
    ctx.lineWidth = Math.max(1, stroke.size * minWork * lineScale)

    const points = stroke.points.map(mapPoint)
    const first = points[0]
    const last = points[points.length - 1]

    if (stroke.tool === 'free' && stroke.tip) {
      const image = images?.get(stroke.tip)
      if (image) {
        drawBrushTipStroke(ctx, stroke, points, image, minWork, lineScale)
        continue
      }
    }

    if (stroke.tool === 'free' || stroke.tool === 'erase') {
      const hasPressure = stroke.points.some((point) => typeof point.pressure === 'number')
      if (hasPressure) {
        // 压感笔画：按每个点的笔压画圆 + 梯形连接，避免粗细突变
        const baseWidth = Math.max(1, stroke.size * minWork * lineScale)
        const radiusOf = (point: BrushPoint): number =>
          Math.max(0.5, (baseWidth * Math.max(0.2, Math.min(1.6, point.pressure ?? 1))) / 2)
        for (let index = 0; index < points.length; index += 1) {
          const mapped = points[index]
          const radius = radiusOf(stroke.points[index])
          ctx.beginPath()
          ctx.arc(mapped.x, mapped.y, radius, 0, Math.PI * 2)
          ctx.fill()
          if (index > 0) {
            const prevMapped = points[index - 1]
            const prevRadius = radiusOf(stroke.points[index - 1])
            const dx = mapped.x - prevMapped.x
            const dy = mapped.y - prevMapped.y
            const length = Math.hypot(dx, dy)
            if (length > 0.01) {
              const ux = -dy / length
              const uy = dx / length
              ctx.beginPath()
              ctx.moveTo(prevMapped.x + ux * prevRadius, prevMapped.y + uy * prevRadius)
              ctx.lineTo(mapped.x + ux * radius, mapped.y + uy * radius)
              ctx.lineTo(mapped.x - ux * radius, mapped.y - uy * radius)
              ctx.lineTo(prevMapped.x - ux * prevRadius, prevMapped.y - uy * prevRadius)
              ctx.closePath()
              ctx.fill()
            }
          }
        }
      } else {
        ctx.beginPath()
        ctx.moveTo(first.x, first.y)
        if (points.length === 1) {
          ctx.lineTo(first.x + 0.01, first.y)
        } else {
          for (let index = 1; index < points.length; index += 1) {
            ctx.lineTo(points[index].x, points[index].y)
          }
        }
        ctx.stroke()
      }
    } else if (stroke.tool === 'line' || stroke.tool === 'arrow') {
      ctx.beginPath()
      ctx.moveTo(first.x, first.y)
      ctx.lineTo(last.x, last.y)
      ctx.stroke()

      if (stroke.tool === 'arrow') {
        const length = Math.hypot(last.x - first.x, last.y - first.y)
        if (length > 1) {
          const angle = Math.atan2(last.y - first.y, last.x - first.x)
          const head = Math.min(ctx.lineWidth * 4, length * 0.45)
          const spread = Math.PI / 7
          ctx.beginPath()
          ctx.moveTo(last.x, last.y)
          ctx.lineTo(
            last.x - head * Math.cos(angle - spread),
            last.y - head * Math.sin(angle - spread)
          )
          ctx.moveTo(last.x, last.y)
          ctx.lineTo(
            last.x - head * Math.cos(angle + spread),
            last.y - head * Math.sin(angle + spread)
          )
          ctx.stroke()
        }
      }
    } else if (stroke.tool === 'rect') {
      ctx.strokeRect(
        Math.min(first.x, last.x),
        Math.min(first.y, last.y),
        Math.abs(last.x - first.x),
        Math.abs(last.y - first.y)
      )
    } else if (stroke.tool === 'ellipse') {
      ctx.beginPath()
      ctx.ellipse(
        (first.x + last.x) / 2,
        (first.y + last.y) / 2,
        Math.abs(last.x - first.x) / 2,
        Math.abs(last.y - first.y) / 2,
        0,
        0,
        Math.PI * 2
      )
      ctx.stroke()
    }
  }

  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'

  const targetCtx = target.getContext('2d')
  if (!targetCtx) return
  targetCtx.drawImage(layer, 0, 0)
}

export function hitTestLayer(
  ctx: CanvasRenderingContext2D,
  layers: Layer[],
  width: number,
  height: number,
  x: number,
  y: number,
  frameIndex?: number
): string | null {
  const pad = Math.max(6, height * 0.012)

  for (let index = layers.length - 1; index >= 0; index -= 1) {
    const layer = layers[index]
    if (!layer.visible || layer.kind === 'brush') continue
    if (!layerOnFrame(layer.frames, frameIndex)) continue

    const dx = x - layer.x * width
    const dy = y - layer.y * height
    const rad = (-layer.rotation * Math.PI) / 180
    const localX = dx * Math.cos(rad) - dy * Math.sin(rad)
    const localY = dx * Math.sin(rad) + dy * Math.cos(rad)

    if (layer.kind === 'text') {
      const box = measureTextLayer(ctx, layer, width, height)
      const hitPad = pad + textBackgroundPad(layer, box)
      if (
        localX >= box.left - hitPad &&
        localX <= box.left + box.width + hitPad &&
        localY >= -box.height / 2 - hitPad &&
        localY <= box.height / 2 + hitPad
      ) {
        return layer.id
      }
    } else if (layer.kind === 'image') {
      const { w, h } = imageLayerBox(layer, width, height)
      if (Math.abs(localX) <= w / 2 + pad && Math.abs(localY) <= h / 2 + pad) {
        return layer.id
      }
    } else {
      const half = Math.max(8, layer.size * Math.min(width, height)) / 2
      if (Math.abs(localX) <= half + pad && Math.abs(localY) <= half + pad) {
        return layer.id
      }
    }
  }

  return null
}

export type PreviewInfo = {
  crop: Rect
  width: number
  height: number
}

export function drawEditor(
  canvas: HTMLCanvasElement,
  work: HTMLCanvasElement,
  state: EditorRenderState,
  maxSide = 900,
  frameIndex?: number
): PreviewInfo {
  const crop = clampCrop(state.crop, work.width, work.height)
  const scale = Math.min(1, maxSide / Math.max(crop.w, crop.h))
  const width = Math.max(1, Math.round(crop.w * scale))
  const height = Math.max(1, Math.round(crop.h * scale))

  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height

  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建画布')

  ctx.clearRect(0, 0, width, height)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(work, crop.x, crop.y, crop.w, crop.h, 0, 0, width, height)
  drawMosaic(canvas, work, crop, state.mosaic, state.rotation, state.flipH, state.flipV, frameIndex)
  drawLayers(ctx, state.layers, width, height, state.selectedLayerId, {
    crop,
    workWidth: work.width,
    workHeight: work.height,
    rotation: state.rotation,
    flipH: state.flipH,
    flipV: state.flipV,
    frameIndex,
    images: state.images
  })

  return { crop, width, height }
}

export function drawCropEditor(
  canvas: HTMLCanvasElement,
  work: HTMLCanvasElement,
  crop: Rect,
  maxSide = 900
): void {
  const scale = Math.min(1, maxSide / Math.max(work.width, work.height))
  const width = Math.max(1, Math.round(work.width * scale))
  const height = Math.max(1, Math.round(work.height * scale))

  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height

  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建画布')

  ctx.clearRect(0, 0, width, height)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(work, 0, 0, width, height)

  const x = crop.x * scale
  const y = crop.y * scale
  const w = crop.w * scale
  const h = crop.h * scale

  ctx.fillStyle = 'rgba(20, 19, 17, 0.52)'
  ctx.fillRect(0, 0, width, y)
  ctx.fillRect(0, y + h, width, height - (y + h))
  ctx.fillRect(0, y, x, h)
  ctx.fillRect(x + w, y, width - (x + w), h)

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)'
  ctx.lineWidth = 2
  ctx.strokeRect(x + 1, y + 1, Math.max(0, w - 2), Math.max(0, h - 2))

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(x + w / 3, y)
  ctx.lineTo(x + w / 3, y + h)
  ctx.moveTo(x + (w * 2) / 3, y)
  ctx.lineTo(x + (w * 2) / 3, y + h)
  ctx.moveTo(x, y + h / 3)
  ctx.lineTo(x + w, y + h / 3)
  ctx.moveTo(x, y + (h * 2) / 3)
  ctx.lineTo(x + w, y + (h * 2) / 3)
  ctx.stroke()

  const handleRadius = Math.max(4, Math.min(7, width * 0.008))
  for (const handle of cropHandles(crop)) {
    const hx = handle.x * scale
    const hy = handle.y * scale
    ctx.beginPath()
    ctx.arc(hx, hy, handleRadius, 0, Math.PI * 2)
    ctx.fillStyle = '#ffffff'
    ctx.fill()
    ctx.strokeStyle = '#c4472b'
    ctx.lineWidth = 2
    ctx.stroke()
  }
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('导出失败'))),
      type,
      quality
    )
  })
}

function resizeSquare(source: HTMLCanvasElement, size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建画布')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, 0, 0, size, size)
  return canvas
}

function fitSquareContain(source: HTMLCanvasElement, size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建画布')
  const scale = Math.min(size / source.width, size / source.height)
  const width = Math.max(1, Math.round(source.width * scale))
  const height = Math.max(1, Math.round(source.height * scale))
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, (size - width) / 2, (size - height) / 2, width, height)
  return canvas
}

function applyPolish(
  source: HTMLCanvasElement,
  polish: ExportPolish | undefined
): HTMLCanvasElement {
  if (!polish || (!polish.outline && !polish.trim)) return source
  return outlineCanvas(source, {
    color: polish.outline?.color ?? '#ffffff',
    widthRatio: polish.outline?.widthRatio ?? 0,
    trim: polish.trim ?? false
  })
}

function drawExportFrame(
  work: HTMLCanvasElement,
  state: EditorRenderState,
  crop: Rect,
  frameIndex?: number
): HTMLCanvasElement {
  const base = document.createElement('canvas')
  base.width = Math.max(1, Math.round(crop.w))
  base.height = Math.max(1, Math.round(crop.h))

  const ctx = base.getContext('2d')
  if (!ctx) throw new Error('无法创建画布')

  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(work, crop.x, crop.y, crop.w, crop.h, 0, 0, base.width, base.height)
  drawMosaic(
    base,
    work,
    crop,
    state.mosaic,
    state.rotation,
    state.flipH,
    state.flipV,
    frameIndex
  )
  drawLayers(ctx, state.layers, base.width, base.height, null, {
    crop,
    workWidth: work.width,
    workHeight: work.height,
    rotation: state.rotation,
    flipH: state.flipH,
    flipV: state.flipV,
    frameIndex,
    images: state.images
  })

  return base
}

export async function renderExport(
  work: HTMLCanvasElement,
  state: EditorRenderState,
  preset: ExportPreset,
  polish?: ExportPolish
): Promise<ExportResult> {
  const crop =
    preset === 'wechat'
      ? squareCrop(state.crop, work.width, work.height)
      : clampCrop(state.crop, work.width, work.height)

  const base = drawExportFrame(work, state, crop)
  const hasPolish = Boolean(polish && (polish.outline || polish.trim))
  const polished = applyPolish(base, polish)
  const out =
    preset === 'wechat'
      ? hasPolish
        ? fitSquareContain(polished, 240)
        : resizeSquare(base, 240)
      : polished
  const png = await canvasToBlob(out, 'image/png')

  if (preset === 'original' || png.size <= WECHAT_MAX_BYTES) {
    return { blob: png, width: out.width, height: out.height, format: 'png' }
  }

  const flat = document.createElement('canvas')
  flat.width = out.width
  flat.height = out.height
  const flatCtx = flat.getContext('2d')
  if (!flatCtx) throw new Error('无法创建画布')
  flatCtx.fillStyle = '#ffffff'
  flatCtx.fillRect(0, 0, flat.width, flat.height)
  flatCtx.drawImage(out, 0, 0)

  for (const quality of [0.92, 0.85, 0.75, 0.65]) {
    const jpeg = await canvasToBlob(flat, 'image/jpeg', quality)
    if (jpeg.size <= WECHAT_MAX_BYTES) {
      return {
        blob: jpeg,
        width: flat.width,
        height: flat.height,
        format: 'jpeg'
      }
    }
  }

  throw new Error('导出后仍超过 500KB，请换一张更简单的图')
}

export async function renderAnimatedExport(
  workFrames: HTMLCanvasElement[],
  delays: number[],
  state: EditorRenderState,
  preset: ExportPreset,
  polish?: ExportPolish
): Promise<ExportResult> {
  const first = workFrames[0]
  if (!first) throw new Error('没有可导出的动图帧')

  const crop =
    preset === 'wechat'
      ? squareCrop(state.crop, first.width, first.height)
      : clampCrop(state.crop, first.width, first.height)

  const baseFrames = workFrames.map((work, index) => {
    const base = drawExportFrame(work, state, crop, index)
    return {
      canvas: base,
      delay: Math.max(20, delays[index] ?? 100)
    }
  })

  let frames = baseFrames
  if (polish && (polish.outline || polish.trim)) {
    const outlined = outlineSequence(
      baseFrames.map((frame) => frame.canvas),
      {
        color: polish.outline?.color ?? '#ffffff',
        widthRatio: polish.outline?.widthRatio ?? 0,
        trim: polish.trim ?? false
      }
    )
    frames = outlined.map((canvas, index) => ({
      canvas,
      delay: baseFrames[index].delay
    }))
  }

  if (preset === 'wechat') {
    frames = frames.map((frame) => ({
      canvas: fitSquareContain(frame.canvas, 240),
      delay: frame.delay
    }))
  }

  const blob = await encodeGif(
    frames,
    preset === 'wechat' ? WECHAT_MAX_BYTES : undefined
  )

  return {
    blob,
    width: frames[0].canvas.width,
    height: frames[0].canvas.height,
    format: 'gif'
  }
}
