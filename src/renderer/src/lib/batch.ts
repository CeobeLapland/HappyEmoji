import { getOriginal } from './db'

export type BatchMode = 'wechat' | 'resize'

export type BatchOptions = {
  mode: BatchMode
  maxSide: number
  trashOriginal?: boolean
}

export type BatchImageResult = {
  blob: Blob
  mime: 'image/png' | 'image/jpeg'
  width: number
  height: number
}

const WECHAT_MAX_BYTES = 500 * 1024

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

    const png = await canvasToBlob(canvas, 'image/png')
    return { blob: png, mime: 'image/png', width: outW, height: outH }
  } finally {
    bitmap.close()
  }
}
