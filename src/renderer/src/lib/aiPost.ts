import { alphaBounds, outlineCanvas } from './outline'

export type AiOutline = 'none' | 'white' | 'black'

// 输出规格：original = 保持生成图比例（长边 512）；square512 / square240 = 正方形；
// custom = 自定义宽高（主体按比例居中，不拉伸）
export type AiOutputSpec = 'original' | 'square512' | 'square240' | 'custom'

export type AiPostOptions = {
  removeBackground: boolean
  outline: AiOutline
  outputSpec?: AiOutputSpec
  customWidth?: number
  customHeight?: number
}

const OUTPUT_MIN_SIDE = 16
const OUTPUT_MAX_SIDE = 2048

function clampSide(value: number | undefined, fallback: number): number {
  const num = Math.round(Number(value))
  if (!Number.isFinite(num)) return fallback
  return Math.min(OUTPUT_MAX_SIDE, Math.max(OUTPUT_MIN_SIDE, num))
}

// 按输出规格算最终像素尺寸
export function resolveOutputDimensions(
  sourceWidth: number,
  sourceHeight: number,
  outputSpec: AiOutputSpec | undefined,
  customWidth?: number,
  customHeight?: number
): { width: number; height: number } {
  if (outputSpec === 'square512') return { width: 512, height: 512 }
  if (outputSpec === 'square240') return { width: 240, height: 240 }
  if (outputSpec === 'custom') {
    return { width: clampSide(customWidth, 512), height: clampSide(customHeight, 512) }
  }
  const longSide = Math.max(sourceWidth, sourceHeight, 1)
  const scale = 512 / longSide
  return {
    width: Math.max(1, Math.round(sourceWidth * scale)),
    height: Math.max(1, Math.round(sourceHeight * scale))
  }
}

const BG_TOLERANCE = 32
const OUTLINE_WIDTH_RATIO = 0.045
const CONTENT_PADDING = 0.06

function colorDistance(
  r: number,
  g: number,
  b: number,
  bgR: number,
  bgG: number,
  bgB: number
): number {
  return Math.max(Math.abs(r - bgR), Math.abs(g - bgG), Math.abs(b - bgB))
}

// 从四边洪泛去掉与边缘主色相近的背景像素，保留主体内部同色区域；返回移除的像素数
export function removeBorderBackground(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  tolerance = BG_TOLERANCE
): number {
  const total = width * height
  if (total === 0 || data.length < total * 4) return 0

  // 四角任一是透明就认为已经是透明底，不再处理
  const corners = [
    0,
    width - 1,
    (height - 1) * width,
    height * width - 1
  ]
  for (const corner of corners) {
    if (data[corner * 4 + 3] < 16) return 0
  }

  let bgR = 0
  let bgG = 0
  let bgB = 0
  for (const corner of corners) {
    bgR += data[corner * 4]
    bgG += data[corner * 4 + 1]
    bgB += data[corner * 4 + 2]
  }
  bgR = Math.round(bgR / corners.length)
  bgG = Math.round(bgG / corners.length)
  bgB = Math.round(bgB / corners.length)

  const mask = new Uint8Array(total)
  const queue = new Int32Array(total)
  let head = 0
  let tail = 0

  const push = (index: number): void => {
    if (mask[index]) return
    const offset = index * 4
    if (data[offset + 3] < 16) return
    if (colorDistance(data[offset], data[offset + 1], data[offset + 2], bgR, bgG, bgB) > tolerance) {
      return
    }
    mask[index] = 1
    queue[tail] = index
    tail += 1
  }

  for (let x = 0; x < width; x += 1) {
    push(x)
    push((height - 1) * width + x)
  }
  for (let y = 1; y < height - 1; y += 1) {
    push(y * width)
    push(y * width + width - 1)
  }

  while (head < tail) {
    const index = queue[head]
    head += 1
    const x = index % width
    const y = (index / width) | 0
    if (x > 0) push(index - 1)
    if (x < width - 1) push(index + 1)
    if (y > 0) push(index - width)
    if (y < height - 1) push(index + width)
  }

  // 全图几乎都被判成背景（空白图/纯色图）或几乎没移除时放弃，避免误伤
  if (tail < total * 0.01 || tail > total * 0.92) return 0

  for (let index = 0; index < total; index += 1) {
    if (mask[index]) data[index * 4 + 3] = 0
  }

  // 边缘抗锯齿：紧贴背景的非背景像素按与背景色的距离给半透明，减轻白边残留
  const featherLimit = tolerance * 1.8
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x
      if (mask[index]) continue
      const touchesBackground =
        (x > 0 && mask[index - 1]) ||
        (x < width - 1 && mask[index + 1]) ||
        (y > 0 && mask[index - width]) ||
        (y < height - 1 && mask[index + width])
      if (!touchesBackground) continue
      const offset = index * 4
      const distance = colorDistance(
        data[offset],
        data[offset + 1],
        data[offset + 2],
        bgR,
        bgG,
        bgB
      )
      if (distance >= featherLimit) continue
      const ratio = Math.max(0, Math.min(1, (distance - tolerance * 0.6) / (tolerance * 1.2)))
      const alpha = Math.round(255 * ratio)
      if (alpha < data[offset + 3]) data[offset + 3] = alpha
    }
  }

  return tail
}

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, width)
  canvas.height = Math.max(1, height)
  return canvas
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('导出图片失败'))
    }, 'image/png')
  })
}

// 给「历史生成」列表做小缩略图（data URL，WebP 优先，不支持时退回 PNG）
export async function makeThumbDataUrl(source: Blob, maxSide = 160): Promise<string> {
  try {
    const bitmap = await createImageBitmap(source)
    try {
      const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
      const canvas = createCanvas(
        Math.max(1, Math.round(bitmap.width * scale)),
        Math.max(1, Math.round(bitmap.height * scale))
      )
      const ctx = canvas.getContext('2d')
      if (!ctx) return ''
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const webp = canvas.toDataURL('image/webp', 0.78)
      return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/png')
    } finally {
      bitmap.close()
    }
  } catch {
    return ''
  }
}

export type AiProcessedImage = {
  blob: Blob
  // 去白底是否真的生效（没识别到纯色背景 / 已经是透明底时为 false，界面要提示）
  backgroundRemoved: boolean
}

export async function processAiImage(
  source: Blob,
  options: AiPostOptions
): Promise<AiProcessedImage> {
  const bitmap = await createImageBitmap(source)
  const sourceWidth = bitmap.width
  const sourceHeight = bitmap.height
  const canvas = createCanvas(sourceWidth, sourceHeight)
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    bitmap.close()
    throw new Error('无法创建画布')
  }
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close()

  const output = resolveOutputDimensions(
    sourceWidth,
    sourceHeight,
    options.outputSpec,
    options.customWidth,
    options.customHeight
  )

  let work = canvas
  let backgroundRemoved = false
  if (options.removeBackground) {
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
    // 透明直出的图（四角已透明）跳过洪泛去底，直接按透明底做裁边 / 居中 / 描边
    const corners = [
      0,
      canvas.width - 1,
      (canvas.height - 1) * canvas.width,
      canvas.width * canvas.height - 1
    ]
    const alreadyTransparent = corners.every((index) => image.data[index * 4 + 3] < 16)
    const removed = alreadyTransparent
      ? 0
      : removeBorderBackground(image.data, canvas.width, canvas.height, BG_TOLERANCE)
    if (alreadyTransparent || removed > 0) {
      backgroundRemoved = true
      if (!alreadyTransparent) ctx.putImageData(image, 0, 0)
      const alpha = new Uint8Array(canvas.width * canvas.height)
      for (let index = 0; index < alpha.length; index += 1) {
        alpha[index] = image.data[index * 4 + 3]
      }
      const bounds = alphaBounds(alpha, canvas.width, canvas.height, 8)
      if (bounds) {
        // 按输出尺寸的比例做画布：去底后的主体居中放进去、四周留 6% 内边距。
        // 这样「原始比例 / 自定义宽高」都能保留原比例（不再硬塞进正方形）
        const targetRatio = output.width / output.height
        const pad = Math.max(bounds.w, bounds.h) * CONTENT_PADDING
        const availW = bounds.w + pad * 2
        const availH = bounds.h + pad * 2
        let frameW = Math.max(availW, availH * targetRatio)
        let frameH = frameW / targetRatio
        if (frameH < availH) {
          frameH = availH
          frameW = frameH * targetRatio
        }
        frameW = Math.max(1, Math.round(frameW))
        frameH = Math.max(1, Math.round(frameH))
        const framed = createCanvas(frameW, frameH)
        const framedCtx = framed.getContext('2d')
        if (!framedCtx) throw new Error('无法创建画布')
        framedCtx.drawImage(
          canvas,
          bounds.x,
          bounds.y,
          bounds.w,
          bounds.h,
          Math.round((frameW - bounds.w) / 2),
          Math.round((frameH - bounds.h) / 2),
          bounds.w,
          bounds.h
        )
        work = framed
      }
      if (options.outline !== 'none') {
        work = outlineCanvas(work, {
          color: options.outline === 'white' ? '#ffffff' : '#111111',
          widthRatio: OUTLINE_WIDTH_RATIO,
          trim: false
        })
      }
    }
  }

  const result = createCanvas(output.width, output.height)
  const resultCtx = result.getContext('2d')
  if (!resultCtx) throw new Error('无法创建画布')
  resultCtx.imageSmoothingQuality = 'high'
  const scale = Math.min(output.width / work.width, output.height / work.height)
  const drawWidth = Math.max(1, Math.round(work.width * scale))
  const drawHeight = Math.max(1, Math.round(work.height * scale))
  resultCtx.drawImage(
    work,
    Math.round((output.width - drawWidth) / 2),
    Math.round((output.height - drawHeight) / 2),
    drawWidth,
    drawHeight
  )
  return { blob: await canvasToPngBlob(result), backgroundRemoved }
}
