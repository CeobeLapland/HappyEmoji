export type AiCharacterCard = {
  id: string
  name: string
  // 压缩后的参考图 data URL（最长边 512 的 WebP），本机 localStorage + 云端同步副本
  image: string
  prompt: string
  seed: string
  createdAt: number
  // 最近一次修改时间（改名 / 云同步按它做最后写入优先；旧数据没有时回退 createdAt）
  updatedAt?: number
}

export type AiCardTombstone = { id: string; deletedAt: number }

const CARDS_KEY = 'happyemoji:ai-character-cards'
const CARDS_DELETED_KEY = 'happyemoji:ai-character-cards-deleted'
// 用户可在「设置 → AI 工坊」调上限（默认 30，见 lib/aiSettings.ts）；这里只留一个硬上限防极端写爆 localStorage
export const AI_CARDS_HARD_MAX = 500
const TOMBSTONE_MAX = 1000

function normalizeCard(raw: unknown): AiCharacterCard | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Partial<AiCharacterCard>
  if (typeof item.id !== 'string' || !item.id.trim()) return null
  if (typeof item.name !== 'string' || typeof item.image !== 'string') return null
  if (!item.image.startsWith('data:image/')) return null
  const createdAt = Number(item.createdAt) || 0
  return {
    id: item.id.trim().slice(0, 80),
    name: item.name.slice(0, 40),
    image: item.image,
    prompt: typeof item.prompt === 'string' ? item.prompt.slice(0, 2000) : '',
    seed: typeof item.seed === 'string' ? item.seed.slice(0, 40) : '',
    createdAt,
    updatedAt: Number(item.updatedAt) || createdAt
  }
}

// 清洗角色卡数组：去非法项、按 id 去重、截断到硬上限（本地 / 云端同步 / 备份恢复共用）
export function normalizeAiCards(raw: unknown): AiCharacterCard[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const cards: AiCharacterCard[] = []
  for (const item of raw) {
    const card = normalizeCard(item)
    if (!card || seen.has(card.id)) continue
    seen.add(card.id)
    cards.push(card)
    if (cards.length >= AI_CARDS_HARD_MAX) break
  }
  return cards
}

export function readAiCards(): AiCharacterCard[] {
  try {
    const raw = window.localStorage.getItem(CARDS_KEY)
    if (!raw) return []
    return normalizeAiCards(JSON.parse(raw))
  } catch {
    return []
  }
}

export function writeAiCards(cards: AiCharacterCard[]): void {
  try {
    window.localStorage.setItem(CARDS_KEY, JSON.stringify(normalizeAiCards(cards)))
  } catch {
    // localStorage 配额不足时忽略，卡片仍保留在当前会话
  }
}

export function normalizeAiCardTombstones(raw: unknown): AiCardTombstone[] {
  if (!Array.isArray(raw)) return []
  const byId = new Map<string, number>()
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const id = (item as { id?: unknown }).id
    const deletedAt = Number((item as { deletedAt?: unknown }).deletedAt)
    if (typeof id !== 'string' || !id.trim() || !Number.isFinite(deletedAt) || deletedAt <= 0) continue
    const key = id.trim().slice(0, 80)
    byId.set(key, Math.max(byId.get(key) ?? 0, deletedAt))
  }
  return Array.from(byId, ([id, deletedAt]) => ({ id, deletedAt }))
    .sort((a, b) => a.deletedAt - b.deletedAt)
    .slice(-TOMBSTONE_MAX)
}

export function readAiCardTombstones(): AiCardTombstone[] {
  try {
    const raw = window.localStorage.getItem(CARDS_DELETED_KEY)
    if (!raw) return []
    return normalizeAiCardTombstones(JSON.parse(raw))
  } catch {
    return []
  }
}

export function writeAiCardTombstones(tombstones: AiCardTombstone[]): void {
  try {
    window.localStorage.setItem(CARDS_DELETED_KEY, JSON.stringify(normalizeAiCardTombstones(tombstones)))
  } catch {
    // 忽略配额错误
  }
}

export function recordAiCardDeletion(id: string, deletedAt = Date.now()): void {
  const list = readAiCardTombstones().filter((item) => item.id !== id)
  list.push({ id, deletedAt })
  writeAiCardTombstones(list)
}

export function clearAiCardTombstones(): void {
  try {
    window.localStorage.removeItem(CARDS_DELETED_KEY)
  } catch {
    // 忽略
  }
}

export function addAiCard(input: {
  name: string
  image: string
  prompt: string
  seed: string
}): AiCharacterCard[] {
  const now = Date.now()
  const card: AiCharacterCard = {
    ...input,
    id: crypto.randomUUID(),
    createdAt: now,
    updatedAt: now
  }
  const next = [card, ...readAiCards()].slice(0, AI_CARDS_HARD_MAX)
  writeAiCards(next)
  return next
}

export function removeAiCard(id: string): AiCharacterCard[] {
  const next = readAiCards().filter((card) => card.id !== id)
  writeAiCards(next)
  // 记一条删除墓碑，下次云同步把删除同步到其它设备
  recordAiCardDeletion(id)
  return next
}

export function renameAiCard(id: string, name: string): AiCharacterCard[] {
  const clean = name.trim().slice(0, 24)
  const now = Date.now()
  const next = readAiCards().map((card) =>
    card.id === id ? { ...card, name: clean || card.name, updatedAt: now } : card
  )
  writeAiCards(next)
  return next
}

// 合并角色卡（备份导入 / 恢复用）：按 id 合并，较新的 updatedAt 覆盖旧的；恢复被删过的卡时更新时间戳让它能再次同步
export function mergeAiCards(incoming: unknown): {
  cards: AiCharacterCard[]
  added: number
  updated: number
} {
  const current = readAiCards()
  const byId = new Map(current.map((card) => [card.id, card]))
  const tombstones = new Map(readAiCardTombstones().map((item) => [item.id, item.deletedAt]))
  const revived = new Set<string>()
  let added = 0
  let updated = 0

  for (const card of normalizeAiCards(incoming)) {
    const existing = byId.get(card.id)
    const deletedAt = tombstones.get(card.id) ?? 0
    const stamp = Math.max(card.updatedAt || 0, card.createdAt || 0)
    if (existing) {
      if (stamp > Math.max(existing.updatedAt || 0, existing.createdAt || 0)) {
        byId.set(card.id, { ...existing, ...card, updatedAt: deletedAt ? Math.max(stamp, Date.now()) : stamp })
        updated += 1
        if (deletedAt) revived.add(card.id)
      } else if (deletedAt) {
        // 本地这张卡删过但备份里还有：恢复它并更新时间戳，避免下次云同步又被云端墓碑删掉
        byId.set(card.id, { ...existing, updatedAt: Date.now() })
        updated += 1
        revived.add(card.id)
      }
      continue
    }
    byId.set(card.id, deletedAt ? { ...card, updatedAt: Math.max(stamp, Date.now()) } : card)
    if (deletedAt) revived.add(card.id)
    added += 1
  }

  const cards = Array.from(byId.values())
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, AI_CARDS_HARD_MAX)
  writeAiCards(cards)
  if (revived.size > 0) {
    writeAiCardTombstones(
      readAiCardTombstones().filter((item) => !revived.has(item.id))
    )
  }
  return { cards, added, updated }
}
