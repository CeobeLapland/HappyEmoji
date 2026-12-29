import type { EmojiItem } from './emojiCatalog'

export const EMOJI_STICKER_TAG = 'Emoji'
export type EmojiStickerSize = 240 | 512
export type EmojiStickerBackground = 'transparent' | 'white'

// 素材随包离线内置：Vite 以 raw 方式把 SVG 字符串打进渲染层
const svgModules = import.meta.glob('../assets/emoji/*.svg', {
  query: '?raw',
  import: 'default',
  eager: true
}) as Record<string, string>

const svgByFile = new Map<string, string>()
for (const [filePath, svg] of Object.entries(svgModules)) {
  const base = filePath.slice(filePath.lastIndexOf('/') + 1)
  svgByFile.set(base.replace(/\.svg$/, ''), svg)
}

const previewUrlCache = new Map<string, string>()

function encodeSvg(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

function svgForItem(item: EmojiItem): string {
  const svg = svgByFile.get(item.file)
  if (!svg) throw new Error('缺少 Emoji 素材')
  return svg
}

export function emojiPreviewUrl(item: EmojiItem): string {
  const cached = previewUrlCache.get(item.file)
  if (cached) return cached
  const url = encodeSvg(svgForItem(item))
  previewUrlCache.set(item.file, url)
  return url
}

export function emojiSearchText(item: EmojiItem): string {
  return `${item.emoji} ${item.label} ${item.keywords.join(' ')} ${item.id}`.toLowerCase()
}

export function emojiStickerName(item: EmojiItem): string {
  const safe = item.label.replace(/[\\/:*?"<>|]/g, '_').trim().slice(0, 40) || item.id
  return `Emoji_${safe}.png`
}

export async function renderEmojiPng(
  item: EmojiItem,
  options: { size: EmojiStickerSize; background: EmojiStickerBackground }
): Promise<Blob> {
  const { size, background } = options
  const svg = svgForItem(item).replace(
    '<svg ',
    `<svg width="${size}" height="${size}" `
  )
  const img = new Image()
  img.decoding = 'async'
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve()
    img.onerror = () => reject(new Error('Emoji 渲染失败'))
    img.src = encodeSvg(svg)
  })

  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建画布')
  if (background === 'white') {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, size, size)
  }
  ctx.imageSmoothingEnabled = true
  ctx.drawImage(img, 0, 0, size, size)

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((value) => resolve(value), 'image/png')
  })
  if (!blob) throw new Error('PNG 导出失败')
  return blob
}
