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
