import { isMobile } from '../platform'
import { getOriginal } from './db'
import { decodeGif, encodeGif, type GifFrame } from './gif'
import { outlineCanvas, outlineSequence } from './outline'

export type BatchMode = 'wechat' | 'resize' | 'outline'

export type BatchOptions = {
  mode: BatchMode
  maxSide: number
  trashOriginal?: boolean
  outlineColor?: string
  outlineWidth?: number
  outlineTrim?: boolean
  trimGifMs?: number
}

export type BatchImageResult = {
  blob: Blob
  mime: 'image/png' | 'image/jpeg' | 'image/gif'
  width: number
  height: number
}

const WECHAT_MAX_BYTES = 500 * 1024
const GIF_LIMITS = isMobile
  ? { maxFrames: 80, maxPixels: 20_000_000 }
  : { maxFrames: 400, maxPixels: 120_000_000 }

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('处理失败'))),
      type,
      quality
    )
  })
}

async function encodeWechat(canvas: HTMLCanvasElement): Promise<BatchImageResult> {
  const png = await canvasToBlob(canvas, 'image/png')
  if (png.size <= WECHAT_MAX_BYTES) {
    return { blob: png, mime: 'image/png', width: canvas.width, height: canvas.height }
  }

  const flat = document.createElement('canvas')
  flat.width = canvas.width
  flat.height = canvas.height
  const ctx = flat.getContext('2d')
  if (!ctx) throw new Error('处理失败')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, flat.width, flat.height)
  ctx.drawImage(canvas, 0, 0)

  for (const quality of [0.92, 0.85, 0.75, 0.65]) {
    const jpeg = await canvasToBlob(flat, 'image/jpeg', quality)
    if (jpeg.size <= WECHAT_MAX_BYTES) {
      return { blob: jpeg, mime: 'image/jpeg', width: flat.width, height: flat.height }
    }
  }

  throw new Error('压缩后仍超过 500KB')
}

export async function renderBatchImage(
  assetId: string,
  options: BatchOptions
): Promise<BatchImageResult> {
  const original = await getOriginal(assetId)
  if (!original) throw new Error('原图不存在')

  const bitmap = await createImageBitmap(original)

  try {
    let sourceX = 0
    let sourceY = 0
    let sourceW = bitmap.width
    let sourceH = bitmap.height
    let outW = bitmap.width
    let outH = bitmap.height

    if (options.mode === 'wechat') {
      const side = Math.min(bitmap.width, bitmap.height)
      sourceX = (bitmap.width - side) / 2
      sourceY = (bitmap.height - side) / 2
      sourceW = side
      sourceH = side
      outW = 240
      outH = 240
    } else {
      const target = Math.max(32, Math.min(2048, Math.round(options.maxSide)))
      const scale = Math.min(1, target / Math.max(bitmap.width, bitmap.height))
      outW = Math.max(1, Math.round(bitmap.width * scale))
      outH = Math.max(1, Math.round(bitmap.height * scale))
    }

    const canvas = document.createElement('canvas')
    canvas.width = outW
    canvas.height = outH
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('处理失败')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, sourceX, sourceY, sourceW, sourceH, 0, 0, outW, outH)

    if (options.mode === 'wechat') return await encodeWechat(canvas)

    if (options.mode === 'outline') {
      const outlined = outlineCanvas(canvas, {
        color: options.outlineColor ?? '#ffffff',
        widthRatio: options.outlineWidth ?? 0.04,
        trim: options.outlineTrim ?? true
      })
      const png = await canvasToBlob(outlined, 'image/png')
      return {
        blob: png,
        mime: 'image/png',
        width: outlined.width,
        height: outlined.height
      }
    }

    const png = await canvasToBlob(canvas, 'image/png')
    return { blob: png, mime: 'image/png', width: outW, height: outH }
  } finally {
    bitmap.close()
  }
}

function scaleFrame(
  frame: GifFrame,
  mode: BatchMode,
  maxSide: number
): { canvas: HTMLCanvasElement; delay: number } {
  const source = frame.canvas
  let sourceX = 0
  let sourceY = 0
  let sourceW = source.width
  let sourceH = source.height
  let outW = source.width
  let outH = source.height

  if (mode === 'wechat') {
    const side = Math.min(source.width, source.height)
    sourceX = (source.width - side) / 2
    sourceY = (source.height - side) / 2
    sourceW = side
    sourceH = side
    outW = 240
    outH = 240
  } else {
    const target = Math.max(32, Math.min(2048, Math.round(maxSide)))
    const scale = Math.min(1, target / Math.max(source.width, source.height))
    outW = Math.max(1, Math.round(source.width * scale))
    outH = Math.max(1, Math.round(source.height * scale))
  }

  const canvas = document.createElement('canvas')
  canvas.width = outW
  canvas.height = outH
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('处理失败')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, sourceX, sourceY, sourceW, sourceH, 0, 0, outW, outH)

  return { canvas, delay: frame.delay }
}

function trimFramesByDuration(frames: GifFrame[], maxMs: number): GifFrame[] {
  if (maxMs <= 0) return frames

  const trimmed: GifFrame[] = []
  let total = 0

  for (const frame of frames) {
    if (total >= maxMs) break
    const remaining = maxMs - total
    if (frame.delay <= remaining) {
      trimmed.push(frame)
      total += frame.delay
    } else {
      trimmed.push({ canvas: frame.canvas, delay: Math.max(20, remaining) })
      total += remaining
      break
    }
  }

  return trimmed.length > 0 ? trimmed : frames.slice(0, 1)
}

export async function renderBatchAnimatedImage(
  assetId: string,
  options: BatchOptions
): Promise<BatchImageResult> {
  const original = await getOriginal(assetId)
  if (!original) throw new Error('原图不存在')

  const decoded = await decodeGif(original, GIF_LIMITS)
  if (!decoded || decoded.frames.length === 0) throw new Error('无法解码动图')

  let frames = options.trimGifMs
    ? trimFramesByDuration(decoded.frames, options.trimGifMs)
    : decoded.frames

  if (options.mode === 'outline') {
    const outlined = outlineSequence(
      frames.map((frame) => frame.canvas),
      {
        color: options.outlineColor ?? '#ffffff',
        widthRatio: options.outlineWidth ?? 0.04,
        trim: options.outlineTrim ?? true
      }
    )
    frames = outlined.map((canvas, index) => ({
      canvas,
      delay: frames[index]?.delay ?? 100
    }))
    const blob = await encodeGif(frames)
    return {
      blob,
      mime: 'image/gif',
      width: frames[0].canvas.width,
      height: frames[0].canvas.height
    }
  }

  const scaled = frames.map((frame) =>
    scaleFrame(frame, options.mode, options.maxSide)
  )
  const blob = await encodeGif(
    scaled,
    options.mode === 'wechat' ? WECHAT_MAX_BYTES : undefined
  )

  return {
    blob,
    mime: 'image/gif',
    width: scaled[0].canvas.width,
    height: scaled[0].canvas.height
  }
}
