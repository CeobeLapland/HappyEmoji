// 批量生成的自定义指令库：把常用的（名称 + 指令）收藏到本机,下次点一下就能加进批量条目
// 存 localStorage 纯文本（每条几百字节）,不设数量上限；按 id 更新 / 删除
export type AiCustomPrompt = {
  id: string
  label: string
  prompt: string
  createdAt: number
  updatedAt: number
}

const STORAGE_KEY = 'happyemoji:ai-custom-prompts'
const MAX_LABEL = 16
const MAX_PROMPT = 300

function normalizeList(raw: unknown): AiCustomPrompt[] {
  if (!Array.isArray(raw)) return []
  const list: AiCustomPrompt[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const entry = item as Partial<AiCustomPrompt>
    if (typeof entry.prompt !== 'string' || !entry.prompt.trim()) continue
    const prompt = entry.prompt.trim().slice(0, MAX_PROMPT)
    const label = (typeof entry.label === 'string' ? entry.label.trim() : '').slice(0, MAX_LABEL) || prompt.slice(0, 12)
    list.push({
      id: typeof entry.id === 'string' && entry.id ? entry.id : crypto.randomUUID(),
      label,
      prompt,
      createdAt: Number(entry.createdAt) || Date.now(),
      updatedAt: Number(entry.updatedAt) || Number(entry.createdAt) || Date.now()
    })
  }
  return list
}

function writeList(list: AiCustomPrompt[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list))
  } catch {
    // localStorage 不可用时静默忽略（下次打开不保留）
  }
}

export function readCustomPrompts(): AiCustomPrompt[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    return normalizeList(JSON.parse(raw))
  } catch {
    return []
  }
}

// 无 id 新增（新记录排最前）；有 id 则原地更新 label / prompt
export function saveCustomPrompt(input: { id?: string; label: string; prompt: string }): AiCustomPrompt[] {
  const prompt = input.prompt.trim().slice(0, MAX_PROMPT)
  if (!prompt) return readCustomPrompts()
  const label = input.label.trim().slice(0, MAX_LABEL) || prompt.slice(0, 12)
  const current = readCustomPrompts()
  const now = Date.now()
  if (input.id) {
    const index = current.findIndex((item) => item.id === input.id)
    if (index >= 0) {
      const next = [...current]
      next[index] = { ...next[index], label, prompt, updatedAt: now }
      writeList(next)
      return next
    }
  }
  // 新增时如果已有同内容的指令,只刷新它的名称并挪到最前,避免重复
  const duplicate = current.find((item) => item.prompt === prompt)
  if (duplicate) {
    const merged: AiCustomPrompt = { ...duplicate, label, updatedAt: now }
    const next = [merged, ...current.filter((item) => item.id !== duplicate.id)]
    writeList(next)
    return next
  }
  const created: AiCustomPrompt = { id: crypto.randomUUID(), label, prompt, createdAt: now, updatedAt: now }
  const next = [created, ...current]
  writeList(next)
  return next
}

export function removeCustomPrompt(id: string): AiCustomPrompt[] {
  const next = readCustomPrompts().filter((item) => item.id !== id)
  writeList(next)
  return next
}
