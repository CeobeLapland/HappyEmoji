import type { Asset } from './types'

export const GRID_GAP = 12
export const TILE_SIZE_MIN = 72
export const TILE_SIZE_MAX = 320
export const TILE_SIZE_DEFAULT = 148
export const TILE_PRESET_XL = 288
export const TILE_PRESET_SM = 84

export type GridLayoutMode = 'icons' | 'tiles'

export type SortKey = 'newest' | 'oldest' | 'name' | 'size' | 'dims' | 'used' | 'manual'

export type SortDir = 'asc' | 'desc'

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'newest', label: '最新' },
  { value: 'oldest', label: '最早' },
  { value: 'name', label: '名称' },
  { value: 'size', label: '体积' },
  { value: 'dims', label: '尺寸' },
  { value: 'used', label: '最常用' },
  { value: 'manual', label: '手动排序' }
]

export function defaultSortDir(sort: SortKey): SortDir {
  return sort === 'name' || sort === 'oldest' ? 'asc' : 'desc'
}

function sortTime(asset: Asset): number {
  return asset.deletedAt ?? asset.createdAt
}

function assetArea(asset: Asset): number {
  return asset.width * asset.height
}

export function sortAssets(
  assets: Asset[],
  sort: SortKey,
  manualOrder: string[] = [],
  dir: SortDir = defaultSortDir(sort)
): Asset[] {
  const items = [...assets]

  if (sort === 'manual') {
    const index = new Map<string, number>()
    manualOrder.forEach((id, position) => {
      if (!index.has(id)) index.set(id, position)
    })
    const fallback = items.sort((a, b) => sortTime(b) - sortTime(a))
    return fallback.sort((a, b) => {
      const aIndex = index.get(a.id)
      const bIndex = index.get(b.id)
      if (aIndex !== undefined && bIndex !== undefined) return aIndex - bIndex
      if (aIndex !== undefined) return -1
      if (bIndex !== undefined) return 1
      return 0
    })
  }

  let sorted: Asset[]
  if (sort === 'name') {
    sorted = items.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
  } else if (sort === 'size') {
    sorted = items.sort((a, b) => b.bytes - a.bytes)
  } else if (sort === 'dims') {
    sorted = items.sort(
      (a, b) => assetArea(b) - assetArea(a) || sortTime(b) - sortTime(a)
    )
  } else if (sort === 'used') {
    sorted = items.sort((a, b) => {
      const recent = (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0)
      if (recent !== 0) return recent
      const count = (b.useCount ?? 0) - (a.useCount ?? 0)
      if (count !== 0) return count
      return sortTime(b) - sortTime(a)
    })
  } else if (sort === 'oldest') {
    sorted = items.sort((a, b) => sortTime(a) - sortTime(b))
  } else {
    sorted = items.sort((a, b) => sortTime(b) - sortTime(a))
  }

  return dir === defaultSortDir(sort) ? sorted : sorted.reverse()
}

const TILE_STORAGE_KEY = 'happyemoji:tile-size'
const GRID_LAYOUT_STORAGE_KEY = 'happyemoji:grid-layout-mode'
const SORT_STORAGE_KEY = 'happyemoji:sort'
const SORT_DIR_STORAGE_KEY = 'happyemoji:sort-dir'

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

export function readGridLayoutMode(): GridLayoutMode {
  return window.localStorage.getItem(GRID_LAYOUT_STORAGE_KEY) === 'tiles'
    ? 'tiles'
    : 'icons'
}

export function rememberGridLayoutMode(mode: GridLayoutMode): void {
  window.localStorage.setItem(GRID_LAYOUT_STORAGE_KEY, mode)
}

export function rememberSort(sort: SortKey): void {
  window.localStorage.setItem(SORT_STORAGE_KEY, sort)
}

export function readSortDir(sort: SortKey): SortDir {
  if (sort === 'manual') return defaultSortDir(sort)
  const saved = window.localStorage.getItem(SORT_DIR_STORAGE_KEY)
  return saved === 'asc' || saved === 'desc' ? saved : defaultSortDir(sort)
}

export function rememberSortDir(dir: SortDir): void {
  window.localStorage.setItem(SORT_DIR_STORAGE_KEY, dir)
}
