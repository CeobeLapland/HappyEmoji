const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp'
}

export function mimeOf(name: string): string | undefined {
  const ext = name.split('.').pop()?.toLowerCase()
  return ext ? MIME_BY_EXT[ext] : undefined
}

export function displayName(name: string): string {
  const withoutExt = name.replace(/\.[^.]+$/, '')
  return withoutExt.trim() || '未命名'
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  const bytes = new Uint8Array(data)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export type DecodedImage = {
  width: number
  height: number
  thumb: Blob
}

export async function makeThumbnail(blob: Blob, maxSide = 320): Promise<DecodedImage> {
  const bitmap = await createImageBitmap(blob)
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height

  const context = canvas.getContext('2d')
  if (!context) {
    bitmap.close()
    throw new Error('无法创建画布')
  }

  context.drawImage(bitmap, 0, 0, width, height)
  const originalWidth = bitmap.width
  const originalHeight = bitmap.height
  bitmap.close()

  const thumb = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => (result ? resolve(result) : reject(new Error('缩略图生成失败'))),
      'image/webp',
      0.82
    )
  })

  return { width: originalWidth, height: originalHeight, thumb }
}
