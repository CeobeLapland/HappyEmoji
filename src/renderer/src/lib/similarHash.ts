import type { Asset } from './types'

export const SIMILAR_DISTANCE = 10
export const DUPLICATE_DISTANCE = 6

export type SimilarMatch = {
  asset: Asset
  distance: number
}

export type SimilarGroup = {
  items: SimilarMatch[]
}

function popcount(value: number): number {
  let v = value >>> 0
  v -= (v >>> 1) & 0x55555555
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333)
  v = (v + (v >>> 4)) & 0x0f0f0f0f
  return (v * 0x01010101) >>> 24
}

export function hammingDistanceHex(a: string, b: string): number {
  if (a.length !== 16 || b.length !== 16) return 64
  let distance = 0
  for (let index = 0; index < 16; index += 8) {
    const left = parseInt(a.slice(index, index + 8), 16)
    const right = parseInt(b.slice(index, index + 8), 16)
    distance += popcount(left ^ right)
  }
  return distance
}

export function similarityPercent(distance: number): number {
  return Math.max(0, Math.min(100, Math.round((1 - distance / 64) * 100)))
}

export function rankSimilarAssets(
  assets: Asset[],
  phash: string,
  options: { limit?: number; maxDistance?: number; excludeId?: string } = {}
): SimilarMatch[] {
  const limit = options.limit ?? 12
  const matches = assets
    .filter(
      (asset) =>
        asset.deletedAt === undefined && asset.phash && asset.id !== options.excludeId
    )
    .map((asset) => ({
      asset,
      distance: hammingDistanceHex(phash, asset.phash as string)
    }))
    .filter((match) =>
      options.maxDistance === undefined ? true : match.distance <= options.maxDistance
    )
    .sort((a, b) => a.distance - b.distance)
  return matches.slice(0, limit)
}

export function groupSimilarAssets(
  assets: Asset[],
  threshold = DUPLICATE_DISTANCE
): SimilarGroup[] {
  const usable = assets.filter(
    (asset) => asset.deletedAt === undefined && asset.phash
  )
  const groups: { representative: string; items: SimilarMatch[] }[] = []

  for (const asset of usable) {
    const phash = asset.phash as string
    let best: { group: (typeof groups)[number]; distance: number } | null = null

    for (const group of groups) {
      const distance = hammingDistanceHex(phash, group.representative)
      if (distance <= threshold && (!best || distance < best.distance)) {
        best = { group, distance }
      }
    }

    if (best) {
      best.group.items.push({ asset, distance: best.distance })
    } else {
      groups.push({
        representative: phash,
        items: [{ asset, distance: 0 }]
      })
    }
  }

  return groups
    .filter((group) => group.items.length > 1)
    .map((group) => ({ items: group.items }))
    .sort((a, b) => b.items.length - a.items.length)
}
