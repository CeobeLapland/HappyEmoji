import { pinyin } from 'pinyin-pro'
import type { Asset } from './types'

type SearchEntry = {
  signature: string
  text: string
  pinyinFull?: string
  pinyinInitials?: string
}

const CACHE_LIMIT = 2000
const cache = new Map<string, SearchEntry>()

function normalize(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
}

function signatureOf(asset: Asset): string {
  return `${asset.name}\u0000${(asset.tags ?? []).join('\u0000')}\u0000${asset.note ?? ''}\u0000${asset.ocrText ?? ''}`
}

function remember(id: string, entry: SearchEntry): void {
  if (cache.has(id)) cache.delete(id)
  cache.set(id, entry)
  while (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) break
    cache.delete(oldest)
  }
}

function getEntry(asset: Asset): SearchEntry {
  const signature = signatureOf(asset)
  const cached = cache.get(asset.id)
  if (cached && cached.signature === signature) {
    remember(asset.id, cached)
    return cached
  }

  const entry: SearchEntry = {
    signature,
    text: normalize(
      [asset.name, ...(asset.tags ?? []), asset.note ?? '', asset.ocrText ?? ''].join(' ')
    )
  }
  remember(asset.id, entry)
  return entry
}

function ensurePinyin(entry: SearchEntry): { full: string; initials: string } {
  if (entry.pinyinFull !== undefined && entry.pinyinInitials !== undefined) {
    return { full: entry.pinyinFull, initials: entry.pinyinInitials }
  }

  const syllables = pinyin(entry.text, {
    toneType: 'none',
    type: 'array',
    nonZh: 'consecutive'
  })
  const parts = syllables
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
  const full = parts.join('').replace(/\s+/g, '')
  const initials = parts.map((part) => part[0] ?? '').join('')

  entry.pinyinFull = full
  entry.pinyinInitials = initials
  return { full, initials }
}

function isSubsequence(haystack: string, needle: string): boolean {
  let cursor = 0
  for (const char of haystack) {
    if (char === needle[cursor]) cursor += 1
    if (cursor === needle.length) return true
  }
  return needle.length === 0
}

export function tokenizeQuery(query: string): string[] {
  const normalized = normalize(query)
  if (!normalized) return []
  return normalized.split(' ').filter((token) => token.length > 0)
}

export type SearchSizeOperator = '>' | '<' | '>=' | '<=' | '='

export type SearchFilters = {
  tags: string[]
  favorite?: boolean
  gif?: boolean
  size?: { op: SearchSizeOperator; bytes: number }
  before?: number
}

export type ParsedSearchQuery = {
  tokens: string[]
  filters: SearchFilters
}

function parseFlag(value: string): boolean | null {
  if (!value || ['1', 'true', 'yes', 'on'].includes(value)) return true
  if (['0', 'false', 'no', 'off'].includes(value)) return false
  return null
}

function sizeUnit(value: string | undefined): number {
  if (!value) return 1
  const unit = value.toLowerCase()
  if (unit === 'k' || unit === 'kb') return 1024
  if (unit === 'm' || unit === 'mb') return 1024 * 1024
  return 1
}

function parseSize(value: string): { op: SearchSizeOperator; bytes: number } | null {
  const match = /^(>=|<=|>|<|=)?(\d+(?:\.\d+)?)(b|k|kb|m|mb)?$/i.exec(
    value.trim()
  )
  if (!match) return null
  const amount = Number(match[2])
  if (!Number.isFinite(amount) || amount < 0) return null
  return {
    op: (match[1] as SearchSizeOperator | undefined) ?? '=',
    bytes: Math.round(amount * sizeUnit(match[3]))
  }
}

function parseBefore(value: string): number | null {
  const match = /^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?$/.exec(value.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = match[2] ? Number(match[2]) - 1 : 0
  const day = match[3] ? Number(match[3]) : 1
  const date = new Date(year, month, day)
  if (
    Number.isNaN(date.getTime()) ||
    date.getFullYear() !== year ||
    date.getMonth() !== month ||
    date.getDate() !== day
  ) {
    return null
  }
  return date.getTime()
}

export function parseSearchQuery(query: string): ParsedSearchQuery {
  const filters: SearchFilters = { tags: [] }
  const tokens: string[] = []

  for (const token of tokenizeQuery(query)) {
    if (token.startsWith('tag:') && token.length > 4) {
      filters.tags.push(token.slice(4))
      continue
    }

    if (token.startsWith('fav:')) {
      const flag = parseFlag(token.slice(4))
      if (flag !== null) {
        filters.favorite = flag
        continue
      }
    }

    if (token.startsWith('gif:')) {
      const flag = parseFlag(token.slice(4))
      if (flag !== null) {
        filters.gif = flag
        continue
      }
    }

    if (token.startsWith('size:')) {
      const size = parseSize(token.slice(5))
      if (size) {
        filters.size = size
        continue
      }
    }

    if (token.startsWith('before:')) {
      const before = parseBefore(token.slice(7))
      if (before !== null) {
        filters.before = before
        continue
      }
    }

    tokens.push(token)
  }

  return { tokens, filters }
}

export function matchesSearchFilters(asset: Asset, filters: SearchFilters): boolean {
  if (filters.tags.length > 0) {
    const tags = (asset.tags ?? []).map(normalize)
    if (
      !filters.tags.every((target) =>
        tags.some((tag) => tag.includes(normalize(target)))
      )
    ) {
      return false
    }
  }

  if (filters.favorite !== undefined && Boolean(asset.favorite) !== filters.favorite) {
    return false
  }

  if (filters.gif !== undefined) {
    const isGif = (asset.format || '').toLowerCase() === 'gif'
    if (isGif !== filters.gif) return false
  }

  if (filters.size) {
    const bytes = Number(asset.bytes) || 0
    const { op, bytes: target } = filters.size
    if (op === '>' && !(bytes > target)) return false
    if (op === '<' && !(bytes < target)) return false
    if (op === '>=' && !(bytes >= target)) return false
    if (op === '<=' && !(bytes <= target)) return false
    if (op === '=' && bytes !== target) return false
  }

  if (filters.before !== undefined && Number(asset.createdAt) >= filters.before) {
    return false
  }

  return true
}

export function matchesSearchTokens(asset: Asset, tokens: string[]): boolean {
  if (tokens.length === 0) return true

  const entry = getEntry(asset)
  return tokens.every((token) => {
    if (entry.text.includes(token)) return true

    // 中文、带标点的词先走字面匹配；纯英文/数字再尝试拼音。
    if (!/^[a-z0-9]+$/.test(token)) return false
    const { full, initials } = ensurePinyin(entry)
    return (
      full.includes(token) ||
      initials.includes(token) ||
      (token.length >= 2 && isSubsequence(full, token))
    )
  })
}
