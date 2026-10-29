import { getOriginal, getThumb } from './db'
import { detectImageMime } from './image'
import type { Asset } from './types'

export type SendPayload = {
  data: Uint8Array
  mime: string
  fileName: string
}

const EXTENSION_BY_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp'
}

const MIME_BY_FORMAT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp'
}

function extensionForMime(mime: string): string {
  return EXTENSION_BY_MIME[mime] ?? 'png'
}

export async function payloadFromBlob(blob: Blob, name: string): Promise<SendPayload> {
  const mime = EXTENSION_BY_MIME[blob.type] ? blob.type : 'image/png'
  const base = name.replace(/\.(png|jpe?g|gif|webp)$/i, '')
  return {
    data: new Uint8Array(await blob.arrayBuffer()),
    mime,
    fileName: `${base}.${extensionForMime(mime)}`
  }
}

export async function payloadFromAsset(asset: Asset): Promise<SendPayload> {
  const original = await getOriginal(asset.id)
  if (!original) throw new Error('原图读取失败')

  const bytes = new Uint8Array(await original.arrayBuffer())
  const mime =
    detectImageMime(bytes) ??
    MIME_BY_FORMAT[asset.format.toLowerCase()] ??
    'image/png'
  return payloadFromBlob(new Blob([bytes], { type: mime }), asset.name)
}

export async function dragIconFromAsset(asset: Asset): Promise<string | undefined> {
  const thumb = await getThumb(asset.id)
  if (!thumb) return undefined

  const bitmap = await createImageBitmap(thumb)
  try {
    const size = 64
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const context = canvas.getContext('2d')
    if (!context) return undefined

    const scale = Math.min(size / bitmap.width, size / bitmap.height)
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    context.drawImage(
      bitmap,
      Math.round((size - width) / 2),
      Math.round((size - height) / 2),
      width,
      height
    )
    return canvas.toDataURL('image/png')
  } finally {
    bitmap.close()
  }
}

async function clipboardImage(payload: SendPayload): Promise<SendPayload> {
  if (payload.mime === 'image/png' || payload.mime === 'image/jpeg') return payload

  const bitmap = await createImageBitmap(
    new Blob([new Uint8Array(payload.data)], { type: payload.mime })
  )
  try {
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height

    const context = canvas.getContext('2d')
    if (!context) throw new Error('无法创建画布')
    context.drawImage(bitmap, 0, 0)

    const png = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => (result ? resolve(result) : reject(new Error('图片转换失败'))),
        'image/png'
      )
    })

    return {
      data: new Uint8Array(await png.arrayBuffer()),
      mime: 'image/png',
      fileName: payload.fileName.replace(/\.(gif|webp)$/i, '.png')
    }
  } finally {
    bitmap.close()
  }
}

export async function copyImageToClipboard(payload: SendPayload): Promise<void> {
  if (!window.happy?.copyImage) throw new Error('当前环境不支持系统剪贴板')
  const ready = await clipboardImage(payload)
  await window.happy.copyImage(ready.data, ready.mime)
}

export async function savePayloadAs(payload: SendPayload): Promise<string | null> {
  if (!window.happy?.saveImage) throw new Error('当前环境不支持另存为')
  return window.happy.saveImage(payload.data, payload.fileName, payload.mime)
}

export async function sharePayload(payload: SendPayload): Promise<void> {
  if (!window.happy?.copyFile) throw new Error('当前环境不支持分享')
  await window.happy.copyFile(payload.data, payload.fileName, payload.mime)
}

export function baseNameOfPath(path: string): string {
  return path.split(/[\\/]/).pop() ?? path
}
