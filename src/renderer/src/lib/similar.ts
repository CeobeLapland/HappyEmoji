import { getOriginal, getThumb } from './db'
import type { Asset } from './types'

export * from './similarHash'

const HASH_WIDTH = 9
const HASH_HEIGHT = 8

export async function computeDHash(blob: Blob): Promise<string> {
  const bitmap = await createImageBitmap(blob)
  try {
    const canvas = document.createElement('canvas')
    canvas.width = HASH_WIDTH
    canvas.height = HASH_HEIGHT
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('无法创建画布')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, HASH_WIDTH, HASH_HEIGHT)
    context.drawImage(bitmap, 0, 0, HASH_WIDTH, HASH_HEIGHT)

    const data = context.getImageData(0, 0, HASH_WIDTH, HASH_HEIGHT).data
    let bits = ''
    for (let y = 0; y < HASH_HEIGHT; y += 1) {
      for (let x = 0; x < HASH_WIDTH - 1; x += 1) {
        const left = (y * HASH_WIDTH + x) * 4
        const right = left + 4
        const leftGray =
          data[left] * 0.299 + data[left + 1] * 0.587 + data[left + 2] * 0.114
        const rightGray =
          data[right] * 0.299 + data[right + 1] * 0.587 + data[right + 2] * 0.114
        bits += leftGray > rightGray ? '1' : '0'
      }
    }

    let hash = ''
    for (let index = 0; index < 64; index += 4) {
      hash += parseInt(bits.slice(index, index + 4), 2).toString(16)
    }
    return hash
  } finally {
    bitmap.close()
  }
}

export async function computeAssetPhash(asset: Asset): Promise<string | null> {
  const blob = (await getThumb(asset.id)) ?? (await getOriginal(asset.id))
  if (!blob) return null
  return computeDHash(blob)
}
