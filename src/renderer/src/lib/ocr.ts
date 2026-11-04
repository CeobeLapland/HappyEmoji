import type { OcrResult } from '@shared/types'
import { platform } from '../platform'
import { getOriginal } from './db'

const MAX_OCR_SIDE = 1600
const MAX_CANDIDATES = 5
const CANDIDATE_MAX_LENGTH = 12

async function preparePng(blob: Blob): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(blob)

  try {
    const scale = Math.min(1, MAX_OCR_SIDE / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法创建画布')

    // OCR 对透明背景不友好，统一铺白底；动图取第一帧。
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, width, height)

    const png = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => (result ? resolve(result) : reject(new Error('OCR 图片准备失败'))),
        'image/png'
      )
    })
    return new Uint8Array(await png.arrayBuffer())
  } finally {
    bitmap.close()
  }
}

export async function recognizeAsset(assetId: string): Promise<OcrResult> {
  const original = await getOriginal(assetId)
  if (!original) throw new Error('原图不存在')
  return platform.ocrImage(await preparePng(original))
}

function trimPunctuation(value: string): string {
  return value.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
}

export function tagCandidates(text: string): string[] {
  if (!text.trim()) return []

  const parts = text.split(/[\s,，。．.!！?？、;；:：/|\\()（）[\]【】<>《》"“”'‘’]+/u)
  const candidates: string[] = []

  for (const part of parts) {
    const value = trimPunctuation(part).trim()
    if (!value) continue
    if (value.length > CANDIDATE_MAX_LENGTH) continue
    if (!/\p{L}|\p{N}/u.test(value)) continue
    if (candidates.includes(value)) continue
    candidates.push(value)
    if (candidates.length >= MAX_CANDIDATES) break
  }

  return candidates
}
