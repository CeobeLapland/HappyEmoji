import { EMOJI_ITEMS, type EmojiItem } from './emojiCatalog'

// Emoji 厨房：选两个 Twemoji 贴纸（主角 + 搭配 / 道具），让改图模型把它们融合成一个新贴纸

export type AiKitchenPreset = {
  id: string
  label: string
  emojiA: string
  emojiB: string
  idea: string
}

const EMOJI_BY_ID = new Map(EMOJI_ITEMS.map((item) => [item.id, item]))
const EMOJI_BY_CHAR = new Map(EMOJI_ITEMS.map((item) => [item.emoji, item]))

export function findEmojiById(id: string): EmojiItem | undefined {
  return EMOJI_BY_ID.get(id)
}

export function findEmojiByChar(char: string): EmojiItem | undefined {
  return EMOJI_BY_CHAR.get(char)
}

// 预设里的 Emoji 用字符写，素材库缺哪个就自动跳过（素材由脚本生成，可能调整）
const RAW_PRESETS: Array<{ id: string; label: string; a: string; b: string; idea: string }> = [
  { id: 'milk-tea-cat', label: '奶茶续命', a: '🧋', b: '🐱', idea: '猫猫抱着珍珠奶茶猛吸，一脸满足到冒泡' },
  { id: 'angry-fire', label: '怒火攻心', a: '😡', b: '🔥', idea: '怒火中烧的卡通小人，头顶和身后都冒着火' },
  { id: 'worker-cry', label: '打工人破防', a: '😭', b: '💼', idea: '一边放声大哭一边拎着公文包的打工人' },
  { id: 'sour-lemon', label: '酸成柠檬', a: '🍋', b: '😭', idea: '一颗柠檬把眼睛酸到飙泪的夸张表情' },
  { id: 'beer-sad', label: '借酒消愁', a: '🍺', b: '😩', idea: '端着啤酒、一脸疲惫的借酒消愁表情' },
  { id: 'love-brain', label: '恋爱脑', a: '🥰', b: '🧠', idea: '脑袋里装满爱心、笑得甜甜的恋爱脑' },
  { id: 'sleepy-boom', label: '困到爆炸', a: '🥱', b: '💥', idea: '张嘴打哈欠、脑袋旁边炸开一团烟的困倦表情' },
  { id: 'clown-melt', label: '小丑是我', a: '🤡', b: '🫠', idea: '画着小丑脸、身体却快融化掉的无奈表情' },
  { id: 'muscle-cat', label: '猛男猫', a: '💪', b: '🐱', idea: '举起肌肉手臂的猛男猫猫，表情自信' },
  { id: 'shock-skull', label: '吓到升天', a: '😱', b: '💀', idea: '吓得脸色发白、灵魂快要出窍的夸张表情' }
]

export const AI_KITCHEN_PRESETS: AiKitchenPreset[] = RAW_PRESETS.flatMap((preset) => {
  const a = findEmojiByChar(preset.a)
  const b = findEmojiByChar(preset.b)
  return a && b
    ? [{ id: preset.id, label: preset.label, emojiA: a.id, emojiB: b.id, idea: preset.idea }]
    : []
})

export const KITCHEN_DEFAULT_IDEA = '保留两个元素最有辨识度的特征，创意组合成一个有梗、夸张可爱的贴纸角色'

// 提示词：明确图1 / 图2 各是什么，要求 Q 版贴纸风、纯色背景、不要文字
export function buildKitchenPrompt(a: EmojiItem, b: EmojiItem, idea: string): string {
  const extra = idea.trim() || KITCHEN_DEFAULT_IDEA
  return `把图1（${a.label} ${a.emoji}）和图2（${b.label} ${b.emoji}）融合成一个全新的表情包贴纸：${extra}。Q 版卡通贴纸风格，线条干净、主体居中清晰、纯色背景，不要出现任何文字。`
}

export type KitchenPrefs = {
  aId: string
  bId: string
  idea: string
  count: number
}

const KITCHEN_KEY = 'happyemoji:ai-kitchen'

function defaultPrefs(): KitchenPrefs {
  return {
    aId: findEmojiByChar('🐱')?.id ?? EMOJI_ITEMS[0]?.id ?? '',
    bId: findEmojiByChar('🧋')?.id ?? EMOJI_ITEMS[1]?.id ?? EMOJI_ITEMS[0]?.id ?? '',
    idea: '',
    count: 2
  }
}

// Emoji 厨房上次的选择（主角 / 搭配 / 补充想法 / 张数）存本机 localStorage，不占 AI 草稿
export function readKitchenPrefs(): KitchenPrefs {
  const fallback = defaultPrefs()
  try {
    const raw = localStorage.getItem(KITCHEN_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<KitchenPrefs>
    return {
      aId:
        typeof parsed.aId === 'string' && EMOJI_BY_ID.has(parsed.aId) ? parsed.aId : fallback.aId,
      bId:
        typeof parsed.bId === 'string' && EMOJI_BY_ID.has(parsed.bId) ? parsed.bId : fallback.bId,
      idea: typeof parsed.idea === 'string' ? parsed.idea.slice(0, 120) : '',
      count: [1, 2, 4].includes(Number(parsed.count)) ? Number(parsed.count) : 2
    }
  } catch {
    return fallback
  }
}

export function saveKitchenPrefs(prefs: KitchenPrefs): void {
  try {
    localStorage.setItem(KITCHEN_KEY, JSON.stringify(prefs))
  } catch {
    // 存不下不影响使用
  }
}
