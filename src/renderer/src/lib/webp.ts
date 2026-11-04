import { isMobile } from '../platform'
import { GifTooLargeError, type DecodedGif, type GifDecodeLimits, type GifFrame } from './gif'

const WEBP_LIMITS: GifDecodeLimits = isMobile
  ? { maxFrames: 80, maxPixels: 20_000_000 }
  : { maxFrames: 400, maxPixels: 120_000_000 }

export async function decodeAnimatedWebp(
  bytes: Uint8Array,
  limits: GifDecodeLimits = WEBP_LIMITS
): Promise<DecodedGif> {
  if (typeof ImageDecoder === 'undefined') {
    throw new Error('当前环境不支持 WebP 动图解码')
  }

  const decoder = new ImageDecoder({
    data: bytes,
    type: 'image/webp',
    preferAnimation: true
  })

  try {
    await decoder.tracks.ready
    const track = decoder.tracks.selectedTrack
    if (!track || track.frameCount <= 0) throw new Error('无法读取 WebP 动图')

    const first = await decoder.decode({ frameIndex: 0, completeFramesOnly: true })
    const width = first.image.displayWidth
    const height = first.image.displayHeight
    if (width <= 0 || height <= 0) throw new Error('WebP 动图尺寸无效')

    if (
      track.frameCount > limits.maxFrames ||
      width * height * track.frameCount > limits.maxPixels
    ) {
      first.image.close()
      throw new GifTooLargeError(width, height, track.frameCount)
    }

    const frames: GifFrame[] = []
    for (let index = 0; index < track.frameCount; index += 1) {
      const image =
        index === 0
          ? first.image
          : (await decoder.decode({ frameIndex: index, completeFramesOnly: true })).image

      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        image.close()
        throw new Error('无法创建画布')
      }
      ctx.drawImage(image as unknown as CanvasImageSource, 0, 0, width, height)

      const duration = Number(image.duration) || 0
      frames.push({
        canvas,
        delay: duration > 0 ? Math.max(20, Math.round(duration / 1000)) : 100
      })
      image.close()
    }

    return { width, height, frames }
  } finally {
    decoder.close()
  }
}
