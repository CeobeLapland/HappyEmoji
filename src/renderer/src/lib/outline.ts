export type OutlineOptions = {
  color: string
  // 描边宽度占短边的比例，0 表示不描边。
  widthRatio: number
  trim?: boolean
  // 裁边后保留的透明留白，占短边的比例。
  paddingRatio?: number
}

type PixelBounds = {
  x: number
  y: number
  w: number
  h: number
}

type Rgb = {
  r: number
  g: number
  b: number
}

function parseHexColor(value: string): Rgb {
  const hex = value.trim().replace(/^#/, '')
  if (/^[0-9a-f]{3}$/i.test(hex)) {
    return {
      r: Number.parseInt(hex[0] + hex[0], 16),
      g: Number.parseInt(hex[1] + hex[1], 16),
      b: Number.parseInt(hex[2] + hex[2], 16)
    }
  }
  if (/^[0-9a-f]{6}$/i.test(hex)) {
    return {
      r: Number.parseInt(hex.slice(0, 2), 16),
      g: Number.parseInt(hex.slice(2, 4), 16),
      b: Number.parseInt(hex.slice(4, 6), 16)
    }
  }
  return { r: 255, g: 255, b: 255 }
}

export function alphaBounds(
  alpha: Uint8Array,
  width: number,
  height: number,
  threshold = 1
): PixelBounds | null {
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1

  for (let y = 0; y < height; y += 1) {
    const row = y * width
    for (let x = 0; x < width; x += 1) {
      if (alpha[row + x] < threshold) continue
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }

  if (maxX < minX || maxY < minY) return null
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 }
}

function maxFilterLine(
  src: Uint8Array,
  dst: Uint8Array,
  length: number,
  radius: number,
  srcStart: number,
  srcStride: number,
  dstStart: number,
  dstStride: number
): void {
  if (length <= 0) return

  const deque = new Int32Array(length)
  let head = 0
  let tail = 0

  for (let index = 0; index < length; index += 1) {
    const value = src[srcStart + index * srcStride]
    while (tail > head) {
      const previous = deque[tail - 1]
      if (src[srcStart + previous * srcStride] > value) break
      tail -= 1
    }
    deque[tail] = index
    tail += 1

    const outIndex = index - radius
    if (outIndex < 0) continue
    while (deque[head] < outIndex - radius) head += 1
    dst[dstStart + outIndex * dstStride] = src[srcStart + deque[head] * srcStride]
  }

  for (let outIndex = Math.max(0, length - radius); outIndex < length; outIndex += 1) {
    while (deque[head] < outIndex - radius) head += 1
    dst[dstStart + outIndex * dstStride] = src[srcStart + deque[head] * srcStride]
  }
}

// 可分离的最大值滤波：先横向再纵向，得到近似圆形的 alpha 膨胀。
export function dilateAlpha(
  alpha: Uint8Array,
  width: number,
  height: number,
  radius: number
): Uint8Array {
  if (radius <= 0) return alpha.slice()

  const horizontal = new Uint8Array(width * height)
  for (let y = 0; y < height; y += 1) {
    maxFilterLine(alpha, horizontal, width, radius, y * width, 1, y * width, 1)
  }

  const output = new Uint8Array(width * height)
  for (let x = 0; x < width; x += 1) {
    maxFilterLine(horizontal, output, height, radius, x, width, x, width)
  }
  return output
}

function canvasOf(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, width)
  canvas.height = Math.max(1, height)
  return canvas
}

function contextOf(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建画布')
  return ctx
}

function copyCanvas(source: HTMLCanvasElement): HTMLCanvasElement {
  const copy = canvasOf(source.width, source.height)
  contextOf(copy).drawImage(source, 0, 0)
  return copy
}

function readAlpha(canvas: HTMLCanvasElement): Uint8Array {
  const data = contextOf(canvas).getImageData(0, 0, canvas.width, canvas.height).data
  const alpha = new Uint8Array(canvas.width * canvas.height)
  for (let index = 0; index < alpha.length; index += 1) {
    alpha[index] = data[index * 4 + 3]
  }
  return alpha
}

function unionBounds(current: PixelBounds | null, next: PixelBounds): PixelBounds {
  if (!current) return next
  const x = Math.min(current.x, next.x)
  const y = Math.min(current.y, next.y)
  const right = Math.max(current.x + current.w, next.x + next.w)
  const bottom = Math.max(current.y + current.h, next.y + next.h)
  return { x, y, w: right - x, h: bottom - y }
}

export function outlineCanvas(
  source: HTMLCanvasElement,
  options: OutlineOptions
): HTMLCanvasElement {
  return outlineSequence([source], options)[0] ?? copyCanvas(source)
}

// 所有帧使用同一组边界，避免动图裁边后画面抖动。
export function outlineSequence(
  sources: HTMLCanvasElement[],
  options: OutlineOptions
): HTMLCanvasElement[] {
  if (sources.length === 0) return []
  const width = sources[0].width
  const height = sources[0].height
  if (width <= 0 || height <= 0) return sources.map(copyCanvas)

  const shortSide = Math.min(width, height)
  const pad = Math.max(0, Math.round(shortSide * Math.max(0, options.widthRatio)))
  const padding = options.trim
    ? Math.max(0, Math.round(shortSide * Math.max(0, options.paddingRatio ?? 0)))
    : 0
  const expand = pad + padding

  const works = sources.map((source) => {
    const work = canvasOf(width + expand * 2, height + expand * 2)
    contextOf(work).drawImage(source, expand, expand)
    return work
  })

  const alphas = works.map(readAlpha)
  let contentBounds: PixelBounds | null = null
  for (const alpha of alphas) {
    const bounds = alphaBounds(alpha, width + expand * 2, height + expand * 2)
    if (bounds) contentBounds = unionBounds(contentBounds, bounds)
  }

  if (!contentBounds) {
    return sources.map(copyCanvas)
  }

  const outputBounds: PixelBounds = options.trim
    ? {
        x: contentBounds.x - pad - padding,
        y: contentBounds.y - pad - padding,
        w: contentBounds.w + (pad + padding) * 2,
        h: contentBounds.h + (pad + padding) * 2
      }
    : {
        x: 0,
        y: 0,
        w: width + expand * 2,
        h: height + expand * 2
      }

  const outputWidth = Math.max(1, Math.round(outputBounds.w))
  const outputHeight = Math.max(1, Math.round(outputBounds.h))
  const color = parseHexColor(options.color)

  return works.map((work, index) => {
    const output = canvasOf(outputWidth, outputHeight)
    const ctx = contextOf(output)

    if (pad > 0) {
      const dilated = dilateAlpha(alphas[index], work.width, work.height, pad)
      const image = ctx.createImageData(outputWidth, outputHeight)

      for (let y = 0; y < outputHeight; y += 1) {
        const sourceY = outputBounds.y + y
        if (sourceY < 0 || sourceY >= work.height) continue
        const row = sourceY * work.width
        for (let x = 0; x < outputWidth; x += 1) {
          const sourceX = outputBounds.x + x
          if (sourceX < 0 || sourceX >= work.width) continue
          const alpha = dilated[row + sourceX]
          if (alpha === 0) continue
          const offset = (y * outputWidth + x) * 4
          image.data[offset] = color.r
          image.data[offset + 1] = color.g
          image.data[offset + 2] = color.b
          image.data[offset + 3] = alpha
        }
      }

      ctx.putImageData(image, 0, 0)
    }

    ctx.drawImage(work, -outputBounds.x, -outputBounds.y)
    return output
  })
}
