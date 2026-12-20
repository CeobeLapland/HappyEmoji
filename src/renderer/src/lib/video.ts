import { encodeGif, type GifFrame } from './gif'

const MP4_BRANDS = new Set([
  'isom',
  'iso2',
  'iso4',
  'iso5',
  'mp41',
  'mp42',
  'avc1',
  'M4V ',
  'qt  ',
  'dash',
  'MSNV'
])

/**
 * Android / Google Motion Photo 把 MP4 追加在 JPEG 后面。
 * 这里不解析 XMP，直接从 JPEG 里找第一个可信的 `ftyp` box。
 * Apple Live Photo 的 HEIC 不包含视频，需直接选择导出的 .mov。
 */
export function extractMotionPhotoVideo(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < 16) return null
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null

  const limit = bytes.length - 12
  for (let index = 4; index <= limit; index += 1) {
    if (
      bytes[index] !== 0x66 ||
      bytes[index + 1] !== 0x74 ||
      bytes[index + 2] !== 0x79 ||
      bytes[index + 3] !== 0x70
    ) {
      continue
    }

    const brand = String.fromCharCode(
      bytes[index + 4],
      bytes[index + 5],
      bytes[index + 6],
      bytes[index + 7]
    )
    if (!MP4_BRANDS.has(brand)) continue

    const start = index - 4
    if (start <= 0) continue
    const size =
      ((bytes[start] << 24) |
        (bytes[start + 1] << 16) |
        (bytes[start + 2] << 8) |
        bytes[start + 3]) >>>
      0
    if (size !== 0 && size < 8) continue

    return bytes.subarray(start)
  }

  return null
}

const VIDEO_EXTENSION_MIME: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  ogv: 'video/ogg'
}

export function videoMimeForName(name: string): string | null {
  const extension = name.split('.').pop()?.toLowerCase() ?? ''
  return VIDEO_EXTENSION_MIME[extension] ?? null
}

export type VideoToGifOptions = {
  fps?: number
  maxDuration?: number
  maxSide?: number
  maxFrames?: number
  maxBytes?: number
  background?: 'white' | 'black'
}

// 无界面把一段视频转成 GIF：给 Apple Live Photo（同名 HEIC+MOV）自动配对复用
export async function videoBlobToGif(
  source: Blob,
  options: VideoToGifOptions = {}
): Promise<{ blob: Blob; frames: number; width: number; height: number }> {
  const url = URL.createObjectURL(source)
  try {
    const video = await new Promise<HTMLVideoElement>((resolve, reject) => {
      const element = document.createElement('video')
      element.preload = 'auto'
      element.muted = true
      element.playsInline = true
      element.onloadedmetadata = () => resolve(element)
      element.onerror = () => reject(new Error('无法解码视频'))
      element.src = url
    })
    if (!Number.isFinite(video.duration) || video.duration <= 0) {
      throw new Error('视频时长读取失败')
    }

    const fps = options.fps ?? 10
    const maxDuration = options.maxDuration ?? 3
    const maxSide = options.maxSide ?? 320
    const maxFrames = options.maxFrames ?? 60
    const end = Math.min(video.duration, maxDuration)
    const frameCount = Math.max(2, Math.min(maxFrames, Math.ceil(end * fps)))
    const step = end / frameCount
    const delay = Math.max(20, Math.round(step * 1000))
    const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight))
    const width = Math.max(1, Math.round(video.videoWidth * scale))
    const height = Math.max(1, Math.round(video.videoHeight * scale))
    const background = (options.background ?? 'white') === 'white' ? '#ffffff' : '#000000'

    const frames: GifFrame[] = []
    for (let index = 0; index < frameCount; index += 1) {
      const time = (index + 0.5) * step
      await new Promise<void>((resolve, reject) => {
        const onSeeked = (): void => {
          cleanup()
          resolve()
        }
        const onError = (): void => {
          cleanup()
          reject(new Error('视频抽帧失败，可能是编码不受支持'))
        }
        const cleanup = (): void => {
          video.removeEventListener('seeked', onSeeked)
          video.removeEventListener('error', onError)
        }
        video.addEventListener('seeked', onSeeked)
        video.addEventListener('error', onError)
        video.currentTime = Math.max(0, Math.min(time, video.duration - 0.01))
      })

      // 每帧新建画布，复用同一画布会只剩最后一帧
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('无法创建动图画布')
      ctx.fillStyle = background
      ctx.fillRect(0, 0, width, height)
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(video, 0, 0, width, height)
      frames.push({ canvas, delay })
    }

    const blob = await encodeGif(frames, options.maxBytes)
    return { blob, frames: frames.length, width, height }
  } finally {
    URL.revokeObjectURL(url)
  }
}
