import { decompressFrames, parseGIF } from 'gifuct-js'
import { applyPalette, GIFEncoder, quantize } from 'gifenc'

export type GifFrame = {
  canvas: HTMLCanvasElement
  delay: number
}

export type DecodedGif = {
  width: number
  height: number
  frames: GifFrame[]
}

const WECHAT_MAX_BYTES = 500 * 1024

export type GifDecodeLimits = {
  maxFrames: number
  maxPixels: number
}

export class GifTooLargeError extends Error {
  width: number
  height: number
  frames: number

  constructor(width: number, height: number, frames: number) {
    super(
      `动图 ${width}×${height}、${frames} 帧，超出当前设备编辑上限；可以返回后直接分享或另存。`
    )
    this.name = 'GifTooLargeError'
    this.width = width
    this.height = height
    this.frames = frames
  }
}

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, width)
  canvas.height = Math.max(1, height)
  return canvas
}

export async function gifDurationMs(blob: Blob): Promise<number | null> {
  const buffer = await blob.arrayBuffer()
  const parsed = parseGIF(buffer)
  let total = 0

  for (const frame of parsed.frames) {
    if (!('gce' in frame) || !frame.gce) continue
    total += Math.max(20, (frame.gce.delay || 10) * 10)
  }

  return total > 0 ? total : null
}

export async function decodeGif(
  blob: Blob,
  limits?: GifDecodeLimits
): Promise<DecodedGif | null> {
  const buffer = await blob.arrayBuffer()
  const parsed = parseGIF(buffer)

  const width = parsed.lsd.width
  const height = parsed.lsd.height
  if (width <= 0 || height <= 0) return null

  if (limits) {
    const frameCount = parsed.frames.length
    const totalPixels = width * height * frameCount
    if (frameCount > limits.maxFrames || totalPixels > limits.maxPixels) {
      throw new GifTooLargeError(width, height, frameCount)
    }
  }

  const frames = decompressFrames(parsed, true)
  if (frames.length === 0) return null

  const base = createCanvas(width, height)
  const ctx = base.getContext('2d')
  if (!ctx) return null

  const result: GifFrame[] = []
  let previousDisposal = 0
  let previousDims: { left: number; top: number; width: number; height: number } | null = null
  let restore: ImageData | null = null

  for (const frame of frames) {
    if (previousDisposal === 2 && previousDims) {
      ctx.clearRect(previousDims.left, previousDims.top, previousDims.width, previousDims.height)
    } else if (previousDisposal === 3 && restore) {
      ctx.putImageData(restore, 0, 0)
    }

    if (frame.disposalType === 3) {
      restore = ctx.getImageData(0, 0, width, height)
    }

    const { left, top, width: patchWidth, height: patchHeight } = frame.dims
    const patch = createCanvas(patchWidth, patchHeight)
    const patchCtx = patch.getContext('2d')
    if (!patchCtx) return null
    const imageData = patchCtx.createImageData(patchWidth, patchHeight)
    imageData.data.set(frame.patch)
    patchCtx.putImageData(imageData, 0, 0)
    ctx.drawImage(patch, left, top)

    const snapshot = createCanvas(width, height)
    const snapshotCtx = snapshot.getContext('2d')
    if (!snapshotCtx) return null
    snapshotCtx.drawImage(base, 0, 0)

    result.push({
      canvas: snapshot,
      delay: Math.max(20, frame.delay || 100)
    })

    previousDisposal = frame.disposalType ?? 0
    previousDims = frame.dims
  }

  return { width, height, frames: result }
}

function sampleFrames(frames: GifFrame[], step: number): GifFrame[] {
  if (step <= 1) return frames

  const sampled: GifFrame[] = []
  for (let index = 0; index < frames.length; index += step) {
    let delay = 0
    for (let offset = 0; offset < step && index + offset < frames.length; offset += 1) {
      delay += frames[index + offset].delay
    }
    sampled.push({ canvas: frames[index].canvas, delay })
  }
  return sampled
}

function encodeOnce(frames: GifFrame[], maxColors: number): Blob {
  const encoder = GIFEncoder()
  const width = frames[0].canvas.width
  const height = frames[0].canvas.height

  frames.forEach((frame) => {
    const ctx = frame.canvas.getContext('2d')
    if (!ctx) throw new Error('无法读取动图帧')
    const { data } = ctx.getImageData(0, 0, width, height)
    const palette = quantize(data, maxColors, { format: 'rgba4444', oneBitAlpha: true })
    const index = applyPalette(data, palette, 'rgba4444')
    const transparentIndex = palette.findIndex(
      (color) => color.length > 3 && (color[3] ?? 255) === 0
    )

    if (transparentIndex > 0) {
      const transparentColor = palette[transparentIndex]
      palette[transparentIndex] = palette[0]
      palette[0] = transparentColor
      for (let pixel = 0; pixel < index.length; pixel += 1) {
        if (index[pixel] === 0) index[pixel] = transparentIndex
        else if (index[pixel] === transparentIndex) index[pixel] = 0
      }
    }

    encoder.writeFrame(index, width, height, {
      palette,
      delay: frame.delay,
      repeat: 0,
      transparent: transparentIndex >= 0,
      transparentIndex: transparentIndex >= 0 ? 0 : undefined
    })
  })

  encoder.finish()
  const bytes = encoder.bytes()
  const buffer = new ArrayBuffer(bytes.length)
  new Uint8Array(buffer).set(bytes)
  return new Blob([buffer], { type: 'image/gif' })
}

export async function encodeGif(
  frames: GifFrame[],
  maxBytes?: number
): Promise<Blob> {
  if (frames.length === 0) throw new Error('没有可导出的动图帧')

  const budgetStep = Math.max(1, Math.ceil(frames.length / 30))
  const steps = maxBytes
    ? Array.from(new Set([1, Math.max(2, budgetStep), Math.max(3, budgetStep * 2)]))
    : [1]
  const colorCounts = maxBytes ? [256, 128, 64, 32] : [256]
  const limit = maxBytes ?? WECHAT_MAX_BYTES

  for (const step of steps) {
    const sampled = sampleFrames(frames, step)
    for (const colors of colorCounts) {
      const blob = encodeOnce(sampled, colors)
      if (!maxBytes || blob.size <= limit) return blob
    }
  }

  throw new Error('动图压缩后仍超过 500KB，试试缩小裁剪范围或减少帧数')
}
