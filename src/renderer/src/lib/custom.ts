export type CustomSticker = {
  id: string
  name: string
  src: string
  aspect: number
  createdAt: number
}

export type CustomBrush = {
  id: string
  name: string
  tip: string
  aspect: number
  color: string
  size: number
  opacity: number
  createdAt: number
}

const STICKER_KEY = 'happyemoji:custom-stickers'
const BRUSH_KEY = 'happyemoji:custom-brushes'
const MAX_STICKERS = 24
const MAX_BRUSHES = 20

export const STICKER_IMAGE_MAX_SIDE = 320
export const BRUSH_IMAGE_MAX_SIDE = 128

function writeList(key: string, value: unknown[]): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    try {
      window.localStorage.setItem(key, JSON.stringify(value.slice(0, 6)))
    } catch {
      // 本地存储写满时不阻塞编辑，新贴纸/笔刷只在本次会话可用。
    }
  }
}

function isCustomSticker(value: unknown): value is CustomSticker {
  if (typeof value !== 'object' || value === null) return false
  const item = value as CustomSticker
  return (
    typeof item.id === 'string' &&
    typeof item.name === 'string' &&
    typeof item.src === 'string' &&
    item.src.startsWith('data:image/') &&
    typeof item.aspect === 'number' &&
    item.aspect > 0 &&
    typeof item.createdAt === 'number'
  )
}

function isCustomBrush(value: unknown): value is CustomBrush {
  if (typeof value !== 'object' || value === null) return false
  const item = value as CustomBrush
  return (
    typeof item.id === 'string' &&
    typeof item.name === 'string' &&
    typeof item.tip === 'string' &&
    item.tip.startsWith('data:image/') &&
    typeof item.aspect === 'number' &&
    item.aspect > 0 &&
    typeof item.color === 'string' &&
    typeof item.size === 'number' &&
    typeof item.opacity === 'number' &&
    typeof item.createdAt === 'number'
  )
}

function readList<T>(key: string, valid: (value: unknown) => value is T): T[] {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(valid)
  } catch {
    return []
  }
}

export function readCustomStickers(): CustomSticker[] {
  return readList(STICKER_KEY, isCustomSticker)
}

export function addCustomSticker(input: {
  name: string
  src: string
  aspect: number
}): CustomSticker[] {
  const sticker: CustomSticker = {
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    name: input.name,
    src: input.src,
    aspect: input.aspect
  }
  const next = [
    sticker,
    ...readCustomStickers().filter((item) => item.src !== input.src)
  ].slice(0, MAX_STICKERS)
  writeList(STICKER_KEY, next)
  return next
}

export function deleteCustomSticker(id: string): CustomSticker[] {
  const next = readCustomStickers().filter((item) => item.id !== id)
  writeList(STICKER_KEY, next)
  return next
}

export function readCustomBrushes(): CustomBrush[] {
  return readList(BRUSH_KEY, isCustomBrush)
}

export function addCustomBrush(input: {
  name: string
  tip: string
  aspect: number
  color: string
  size: number
  opacity: number
}): CustomBrush[] {
  const brush: CustomBrush = {
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    ...input
  }
  const next = [
    brush,
    ...readCustomBrushes().filter((item) => item.tip !== input.tip)
  ].slice(0, MAX_BRUSHES)
  writeList(BRUSH_KEY, next)
  return next
}

export function deleteCustomBrush(id: string): CustomBrush[] {
  const next = readCustomBrushes().filter((item) => item.id !== id)
  writeList(BRUSH_KEY, next)
  return next
}

export function imageNameFromFile(name: string): string {
  return name.replace(/\.[^.]+$/, '').trim().slice(0, 24) || '自定义图片'
}

export async function imageAssetFromBlob(
  blob: Blob,
  maxSide: number
): Promise<{ src: string; aspect: number }> {
  const bitmap = await createImageBitmap(blob)
  try {
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法创建贴纸画布')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, width, height)

    const webp = canvas.toDataURL('image/webp', 0.92)
    return {
      src: webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/png'),
      aspect: bitmap.width / bitmap.height
    }
  } finally {
    bitmap.close()
  }
}

const imageCache = new Map<string, HTMLImageElement>()
const imagePending = new Map<string, Promise<HTMLImageElement>>()

export function cachedImage(src: string): HTMLImageElement | null {
  return imageCache.get(src) ?? null
}

export function loadImageSource(src: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(src)
  if (cached) return Promise.resolve(cached)
  const pending = imagePending.get(src)
  if (pending) return pending

  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => {
      imageCache.set(src, image)
      imagePending.delete(src)
      resolve(image)
    }
    image.onerror = () => {
      imagePending.delete(src)
      reject(new Error('自定义图片加载失败'))
    }
    image.src = src
  })
  imagePending.set(src, promise)
  return promise
}

export function imageCacheMap(): Map<string, HTMLImageElement> {
  return imageCache
}
