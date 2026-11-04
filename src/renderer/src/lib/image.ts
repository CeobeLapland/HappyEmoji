const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heic'
}

export function mimeOf(name: string): string | undefined {
  const ext = name.split('.').pop()?.toLowerCase()
  return ext ? MIME_BY_EXT[ext] : undefined
}

function asciiAt(data: Uint8Array, offset: number, length: number): string {
  if (data.length < offset + length) return ''
  let text = ''
  for (let index = 0; index < length; index += 1) {
    text += String.fromCharCode(data[offset + index])
  }
  return text
}

export function detectImageMime(data: Uint8Array): string | undefined {
  const gifHeader = asciiAt(data, 0, 6)
  if (gifHeader === 'GIF87a' || gifHeader === 'GIF89a') return 'image/gif'

  if (
    data.length >= 8 &&
    data[0] === 0x89 &&
    data[1] === 0x50 &&
    data[2] === 0x4e &&
    data[3] === 0x47 &&
    data[4] === 0x0d &&
    data[5] === 0x0a &&
    data[6] === 0x1a &&
    data[7] === 0x0a
  ) {
    return 'image/png'
  }

  if (
    data.length >= 3 &&
    data[0] === 0xff &&
    data[1] === 0xd8 &&
    data[2] === 0xff
  ) {
    return 'image/jpeg'
  }

  if (asciiAt(data, 0, 4) === 'RIFF' && asciiAt(data, 8, 4) === 'WEBP') {
    return 'image/webp'
  }

  if (asciiAt(data, 4, 4) === 'ftyp') {
    const brand = asciiAt(data, 8, 4).toLowerCase()
    if (
      ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)
    ) {
      return 'image/heic'
    }
  }

  return undefined
}

export function isAnimatedWebp(data: Uint8Array): boolean {
  if (asciiAt(data, 0, 4) !== 'RIFF' || asciiAt(data, 8, 4) !== 'WEBP') return false
  if (asciiAt(data, 12, 4) === 'VP8X' && data.length >= 21) {
    return (data[20] & 0x02) !== 0
  }
  return asciiAt(data, 12, 4) === 'ANIM'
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
