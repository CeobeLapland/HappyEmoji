import type { OcrResult } from '@shared/types'
import { platform } from '../platform'
import { getOriginal } from './db'

const MAX_OCR_SIDE = 1600
const MAX_CANDIDATES = 5
const CANDIDATE_MAX_LENGTH = 12
const ANALYSIS_SIDE = 220

export type OcrCropRect = { x: number; y: number; width: number; height: number }

export type OcrOptions = {
  autoCrop?: boolean
  rotate?: 0 | 90 | 180 | 270
  rect?: OcrCropRect | null
  autoRotate?: boolean
}

type PixelRect = { x: number; y: number; width: number; height: number }

function normalizeRect(rect: OcrCropRect | null | undefined): OcrCropRect | null {
  if (!rect) return null
  const x = Math.max(0, Math.min(1, rect.x))
  const y = Math.max(0, Math.min(1, rect.y))
  const width = Math.max(0, Math.min(1 - x, rect.width))
  const height = Math.max(0, Math.min(1 - y, rect.height))
  if (width < 0.01 || height < 0.01) return null
  return { x, y, width, height }
}

// 估算内容区域：把四周接近纯色的边距 / 聊天背景裁掉（截图状态栏、输入栏、大片底色）
function detectContentRect(bitmap: ImageBitmap): PixelRect | null {
  const scale = Math.min(1, ANALYSIS_SIDE / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(8, Math.round(bitmap.width * scale))
  const height = Math.max(8, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(bitmap, 0, 0, width, height)
  const { data } = ctx.getImageData(0, 0, width, height)

  // 边缘像素主色作为背景色（按 4bit 量化统计）
  const buckets = new Map<number, { count: number; r: number; g: number; b: number }>()
  const addSample = (px: number, py: number): void => {
    const i = (py * width + px) * 4
    if (data[i + 3] < 16) return
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4)
    const bucket = buckets.get(key) ?? { count: 0, r: 0, g: 0, b: 0 }
    bucket.count += 1
    bucket.r += data[i]
    bucket.g += data[i + 1]
    bucket.b += data[i + 2]
    buckets.set(key, bucket)
  }
  for (let x = 0; x < width; x += 1) {
    addSample(x, 0)
    addSample(x, height - 1)
  }
  for (let y = 0; y < height; y += 1) {
    addSample(0, y)
    addSample(width - 1, y)
  }
  let best: { count: number; r: number; g: number; b: number } | null = null
  for (const bucket of buckets.values()) {
    if (!best || bucket.count > best.count) best = bucket
  }
  if (!best) return null
  const bgR = best.r / best.count
  const bgG = best.g / best.count
  const bgB = best.b / best.count

  const rowDiff = new Array<number>(height).fill(0)
  const colDiff = new Array<number>(width).fill(0)
  const threshold = 46
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4
      if (data[i + 3] < 16) continue
      const diff =
        Math.abs(data[i] - bgR) + Math.abs(data[i + 1] - bgG) + Math.abs(data[i + 2] - bgB)
      if (diff > threshold) {
        rowDiff[y] += 1
        colDiff[x] += 1
      }
    }
  }

  const minRowPixels = Math.max(2, Math.round(width * 0.02))
  const minColPixels = Math.max(2, Math.round(height * 0.02))
  let top = -1
  let bottom = -1
  let left = -1
  let right = -1
  for (let y = 0; y < height; y += 1) {
    if (rowDiff[y] >= minRowPixels) {
      if (top === -1) top = y
      bottom = y
    }
  }
  for (let x = 0; x < width; x += 1) {
    if (colDiff[x] >= minColPixels) {
      if (left === -1) left = x
      right = x
    }
  }
  if (top === -1 || left === -1) return null

  const padX = Math.round(width * 0.02)
  const padY = Math.round(height * 0.02)
  left = Math.max(0, left - padX)
  right = Math.min(width - 1, right + padX)
  top = Math.max(0, top - padY)
  bottom = Math.min(height - 1, bottom + padY)
  const bw = right - left + 1
  const bh = bottom - top + 1
  const coverage = (bw * bh) / (width * height)
  if (coverage > 0.94 || coverage < 0.04) return null

  return {
    x: Math.round((left / width) * bitmap.width),
    y: Math.round((top / height) * bitmap.height),
    width: Math.max(1, Math.round((bw / width) * bitmap.width)),
    height: Math.max(1, Math.round((bh / height) * bitmap.height))
  }
}

async function preparePng(blob: Blob, options: OcrOptions): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(blob)
  try {
    let sx = 0
    let sy = 0
    let sw = bitmap.width
    let sh = bitmap.height
    const rect = normalizeRect(options.rect)
    if (rect) {
      sx = Math.round(rect.x * bitmap.width)
      sy = Math.round(rect.y * bitmap.height)
      sw = Math.max(1, Math.round(rect.width * bitmap.width))
      sh = Math.max(1, Math.round(rect.height * bitmap.height))
    } else if (options.autoCrop !== false) {
      const content = detectContentRect(bitmap)
      if (content) {
        sx = content.x
        sy = content.y
        sw = content.width
        sh = content.height
      }
    }

    const rotate = options.rotate ?? 0
    const swapped = rotate === 90 || rotate === 270
    const outWidth = swapped ? sh : sw
    const outHeight = swapped ? sw : sh
    const scale = Math.min(1, MAX_OCR_SIDE / Math.max(outWidth, outHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(outWidth * scale))
    canvas.height = Math.max(1, Math.round(outHeight * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法创建画布')

    // OCR 对透明背景不友好，统一铺白底；动图取第一帧。
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.imageSmoothingQuality = 'high'
    ctx.translate(canvas.width / 2, canvas.height / 2)
    if (rotate) ctx.rotate((rotate * Math.PI) / 180)
    const drawWidth = sw * scale
    const drawHeight = sh * scale
    ctx.drawImage(bitmap, sx, sy, sw, sh, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight)

    const png = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => (result ? resolve(result) : reject(new Error('OCR 图片准备失败'))),
        'image/png'
      )
    })
    return new Uint8Array(await png.arrayBuffer())
  } finally {
    bitmap.close()
  }
}

function scoreResult(result: OcrResult): number {
  const length = result.text.replace(/\s+/g, '').length
  return length * (0.3 + Math.max(0, Math.min(100, result.confidence)) / 100)
}

export async function recognizeAsset(
  assetId: string,
  options: OcrOptions = {}
): Promise<OcrResult> {
  const original = await getOriginal(assetId)
  if (!original) throw new Error('原图不存在')
  const explicitRotate =
    options.rotate === 90 || options.rotate === 180 || options.rotate === 270
  if (explicitRotate || options.autoRotate === false) {
    return platform.ocrImage(await preparePng(original, { ...options, rotate: options.rotate }))
  }

  // 先按正向识别；结果很弱时自动尝试其他方向（方向纠正）
  const first = await platform.ocrImage(await preparePng(original, { ...options, rotate: 0 }))
  const weak = first.text.replace(/\s+/g, '').length < 4 || first.confidence < 65
  if (!weak) return first

  let best = first
  let bestScore = scoreResult(first)
  for (const rotate of [90, 180, 270] as const) {
    try {
      const result = await platform.ocrImage(await preparePng(original, { ...options, rotate }))
      const score = scoreResult(result)
      if (score > bestScore * 1.15) {
        best = result
        bestScore = score
      }
    } catch {
      // 某个方向失败忽略
    }
  }
  return best
}

function trimPunctuation(value: string): string {
  return value.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
}

export function tagCandidates(text: string): string[] {
  if (!text.trim()) return []

  const parts = text.split(/[\s,，。．.!！?？、;；:：/|\\()（）[\]【】<>《》"“”'‘’]+/u)
  const candidates: string[] = []

  for (const part of parts) {
    const value = trimPunctuation(part).trim()
    if (!value) continue
    if (value.length > CANDIDATE_MAX_LENGTH) continue
    if (!/\p{L}|\p{N}/u.test(value)) continue
    if (candidates.includes(value)) continue
    candidates.push(value)
    if (candidates.length >= MAX_CANDIDATES) break
  }

  return candidates
}
