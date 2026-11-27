import type { Asset } from './types'

export const GRID_GAP = 12
export const TILE_SIZE_MIN = 96
export const TILE_SIZE_MAX = 208
export const TILE_SIZE_DEFAULT = 148

export type SortKey = 'newest' | 'oldest' | 'name' | 'size' | 'used'

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'newest', label: '最新' },
  { value: 'oldest', label: '最早' },
  { value: 'name', label: '名称' },
  { value: 'size', label: '体积' },
  { value: 'used', label: '最常用' }
]

function sortTime(asset: Asset): number {
  return asset.deletedAt ?? asset.createdAt
}

export function sortAssets(assets: Asset[], sort: SortKey): Asset[] {
  const items = [...assets]

  if (sort === 'name') {
    return items.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
  }
  if (sort === 'size') {
    return items.sort((a, b) => b.bytes - a.bytes)
  }
  if (sort === 'used') {
    return items.sort((a, b) => {
      const recent = (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0)
      if (recent !== 0) return recent
      const count = (b.useCount ?? 0) - (a.useCount ?? 0)
      if (count !== 0) return count
      return sortTime(b) - sortTime(a)
    })
  }
  if (sort === 'oldest') {
    return items.sort((a, b) => sortTime(a) - sortTime(b))
  }
  return items.sort((a, b) => sortTime(b) - sortTime(a))
}

const TILE_STORAGE_KEY = 'happyemoji:tile-size'
const SORT_STORAGE_KEY = 'happyemoji:sort'

export function readTileSize(fallback = TILE_SIZE_DEFAULT): number {
  const saved = Number(window.localStorage.getItem(TILE_STORAGE_KEY))
  if (!Number.isFinite(saved) || saved < TILE_SIZE_MIN || saved > TILE_SIZE_MAX) {
    return fallback
  }
  return Math.round(saved)
}

export function readSort(): SortKey {
  const saved = window.localStorage.getItem(SORT_STORAGE_KEY)
  return SORT_OPTIONS.some((option) => option.value === saved) ? (saved as SortKey) : 'newest'
}

export function rememberTileSize(size: number): void {
  window.localStorage.setItem(TILE_STORAGE_KEY, String(size))
}

export function rememberSort(sort: SortKey): void {
  window.localStorage.setItem(SORT_STORAGE_KEY, sort)
}
