export type AiCharacterCard = {
  id: string
  name: string
  // 压缩后的参考图 data URL（最长边 512 的 WebP），只存本机 localStorage
  image: string
  prompt: string
  seed: string
  createdAt: number
}

const CARDS_KEY = 'happyemoji:ai-character-cards'
// 用户可在「设置 → AI 工坊」调上限（默认 30，见 lib/aiSettings.ts）；这里只留一个硬上限防极端写爆 localStorage
export const AI_CARDS_HARD_MAX = 500

export function readAiCards(): AiCharacterCard[] {
  try {
    const raw = window.localStorage.getItem(CARDS_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (item): item is AiCharacterCard =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as AiCharacterCard).id === 'string' &&
          typeof (item as AiCharacterCard).name === 'string' &&
          typeof (item as AiCharacterCard).image === 'string' &&
          (item as AiCharacterCard).image.startsWith('data:image/')
      )
      .map((item) => ({
        id: item.id,
        name: item.name,
        image: item.image,
        prompt: typeof item.prompt === 'string' ? item.prompt : '',
        seed: typeof item.seed === 'string' ? item.seed : '',
        createdAt: Number(item.createdAt) || 0
      }))
      .slice(0, AI_CARDS_HARD_MAX)
  } catch {
    return []
  }
}

function writeAiCards(cards: AiCharacterCard[]): void {
  try {
    window.localStorage.setItem(CARDS_KEY, JSON.stringify(cards.slice(0, AI_CARDS_HARD_MAX)))
  } catch {
    // localStorage 配额不足时忽略，卡片仍保留在当前会话
  }
}

export function addAiCard(input: {
  name: string
  image: string
  prompt: string
  seed: string
}): AiCharacterCard[] {
  const card: AiCharacterCard = {
    ...input,
    id: crypto.randomUUID(),
    createdAt: Date.now()
  }
  const next = [card, ...readAiCards()].slice(0, AI_CARDS_HARD_MAX)
  writeAiCards(next)
  return next
}

export function removeAiCard(id: string): AiCharacterCard[] {
  const next = readAiCards().filter((card) => card.id !== id)
  writeAiCards(next)
  return next
}

export function renameAiCard(id: string, name: string): AiCharacterCard[] {
  const clean = name.trim().slice(0, 24)
  const next = readAiCards().map((card) =>
    card.id === id ? { ...card, name: clean || card.name } : card
  )
  writeAiCards(next)
  return next
}
