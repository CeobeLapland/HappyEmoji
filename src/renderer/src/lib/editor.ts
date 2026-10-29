export type TextAlign = 'left' | 'center' | 'right'

export type TextLayer = {
  id: string
  text: string
  x: number
  y: number
  size: number
  color: string
  strokeColor: string
  strokeWidth: number
  align: TextAlign
}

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
  texts: TextLayer[]
  selectedTextId: string | null
}

export type ExportPreset = 'wechat' | 'original'

export type ExportResult = {
  blob: Blob
  width: number
  height: number
  format: 'png' | 'jpeg'
}

export type TextBox = Rect & {
  fontSize: number
  lineHeight: number
  lines: string[]
}

const FONT_FAMILY = '"Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", sans-serif'
const WECHAT_MAX_BYTES = 500 * 1024
const MIN_CROP = 16

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function buildWorkingCanvas(
  bitmap: ImageBitmap,
  rotation: number,
  flipH: boolean,
  flipV: boolean
): HTMLCanvasElement {
  const swapped = rotation % 180 !== 0
  const width = swapped ? bitmap.height : bitmap.width
  const height = swapped ? bitmap.width : bitmap.height

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height

  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建画布')

  ctx.translate(width / 2, height / 2)
  ctx.rotate((rotation * Math.PI) / 180)
  ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1)
  ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2)

  return canvas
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

export function measureTextLayer(
  ctx: CanvasRenderingContext2D,
  layer: TextLayer,
  width: number,
  height: number
): TextBox {
  const fontSize = Math.max(1, layer.size * height)
  ctx.font = `700 ${fontSize}px ${FONT_FAMILY}`

  const lines = layer.text.length > 0 ? layer.text.split('\n') : ['']
  const lineHeight = fontSize * 1.25
  const textWidth = Math.max(1, ...lines.map((line) => ctx.measureText(line).width))
  const textHeight = lineHeight * lines.length

  const anchorX = layer.x * width
  const x =
    layer.align === 'center'
      ? anchorX - textWidth / 2
      : layer.align === 'right'
        ? anchorX - textWidth
        : anchorX

  return {
    x,
    y: layer.y * height - textHeight / 2,
    w: textWidth,
    h: textHeight,
    fontSize,
    lineHeight,
    lines
  }
}

export function drawTextLayers(
  ctx: CanvasRenderingContext2D,
  layers: TextLayer[],
  width: number,
  height: number,
  selectedId: string | null
): void {
  for (const layer of layers) {
    const box = measureTextLayer(ctx, layer, width, height)
    ctx.font = `700 ${box.fontSize}px ${FONT_FAMILY}`
    ctx.textAlign = layer.align
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    ctx.fillStyle = layer.color

    const strokeWidth = layer.strokeWidth * height
    if (strokeWidth > 0) {
      ctx.lineWidth = strokeWidth
      ctx.strokeStyle = layer.strokeColor
    }

    const startY = layer.y * height - ((box.lines.length - 1) * box.lineHeight) / 2
    box.lines.forEach((line, index) => {
      const lineY = startY + index * box.lineHeight
      if (strokeWidth > 0) ctx.strokeText(line, layer.x * width, lineY)
      ctx.fillText(line, layer.x * width, lineY)
    })
  }

  if (!selectedId) return
  const selected = layers.find((layer) => layer.id === selectedId)
  if (!selected) return

  const box = measureTextLayer(ctx, selected, width, height)
  const pad = Math.max(4, height * 0.008)

  ctx.save()
  ctx.strokeStyle = '#c4472b'
  ctx.lineWidth = Math.max(1.5, height * 0.003)
  ctx.setLineDash([height * 0.012, height * 0.008])
  ctx.strokeRect(box.x - pad, box.y - pad, box.w + pad * 2, box.h + pad * 2)
  ctx.restore()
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
  maxSide = 900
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
  drawTextLayers(ctx, state.texts, width, height, state.selectedTextId)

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

export function hitTestText(
  ctx: CanvasRenderingContext2D,
  layers: TextLayer[],
  width: number,
  height: number,
  x: number,
  y: number
): string | null {
  const pad = Math.max(6, height * 0.012)
  for (let index = layers.length - 1; index >= 0; index -= 1) {
    const box = measureTextLayer(ctx, layers[index], width, height)
    if (
      x >= box.x - pad &&
      x <= box.x + box.w + pad &&
      y >= box.y - pad &&
      y <= box.y + box.h + pad
    ) {
      return layers[index].id
    }
  }
  return null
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

export async function renderExport(
  work: HTMLCanvasElement,
  state: EditorRenderState,
  preset: ExportPreset
): Promise<ExportResult> {
  const crop =
    preset === 'wechat'
      ? squareCrop(state.crop, work.width, work.height)
      : clampCrop(state.crop, work.width, work.height)

  const base = document.createElement('canvas')
  base.width = Math.max(1, Math.round(crop.w))
  base.height = Math.max(1, Math.round(crop.h))

  const ctx = base.getContext('2d')
  if (!ctx) throw new Error('无法创建画布')

  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(work, crop.x, crop.y, crop.w, crop.h, 0, 0, base.width, base.height)
  drawTextLayers(ctx, state.texts, base.width, base.height, null)

  const out = preset === 'wechat' ? resizeSquare(base, 240) : base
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
