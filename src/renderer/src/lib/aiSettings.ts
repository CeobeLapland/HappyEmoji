// AI 工坊的本机偏好：角色卡上限与历史生成上限（0 = 不限制）
// 放在 localStorage，和设置里的其它本机偏好一样；调低不会删已有数据，只影响之后的保存 / 归档。
export type AiLimits = {
  cardsLimit: number
  historyLimit: number
}

export const AI_LIMITS_DEFAULT: AiLimits = { cardsLimit: 30, historyLimit: 50 }
export const AI_LIMITS_MAX = 500

const AI_LIMITS_KEY = 'happyemoji:ai-limits'

function clampLimit(value: unknown, fallback: number): number {
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.min(AI_LIMITS_MAX, Math.max(0, Math.floor(num)))
}

export function readAiLimits(): AiLimits {
  try {
    if (typeof window === 'undefined') return { ...AI_LIMITS_DEFAULT }
    const raw = window.localStorage.getItem(AI_LIMITS_KEY)
    if (!raw) return { ...AI_LIMITS_DEFAULT }
    const parsed = JSON.parse(raw) as Partial<AiLimits>
    return {
      cardsLimit: clampLimit(parsed.cardsLimit, AI_LIMITS_DEFAULT.cardsLimit),
      historyLimit: clampLimit(parsed.historyLimit, AI_LIMITS_DEFAULT.historyLimit)
    }
  } catch {
    return { ...AI_LIMITS_DEFAULT }
  }
}

export function saveAiLimits(patch: Partial<AiLimits>): AiLimits {
  const merged = { ...readAiLimits(), ...patch }
  const next: AiLimits = {
    cardsLimit: clampLimit(merged.cardsLimit, AI_LIMITS_DEFAULT.cardsLimit),
    historyLimit: clampLimit(merged.historyLimit, AI_LIMITS_DEFAULT.historyLimit)
  }
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(AI_LIMITS_KEY, JSON.stringify(next))
    }
  } catch {
    // localStorage 不可用时忽略
  }
  return next
}

// AI 服务商偏好（本机）：空字符串 = 跟随服务端默认 AI_PROVIDER；否则是 provider id（如 siliconflow / ark / comfyui）
const AI_PROVIDER_KEY = 'happyemoji:ai-provider'

export function readAiProviderPreference(): string {
  try {
    if (typeof window === 'undefined') return ''
    return (window.localStorage.getItem(AI_PROVIDER_KEY) ?? '').trim().toLowerCase()
  } catch {
    return ''
  }
}

export function saveAiProviderPreference(providerId: string): string {
  const value = providerId.trim().toLowerCase()
  try {
    if (typeof window !== 'undefined') {
      if (value) window.localStorage.setItem(AI_PROVIDER_KEY, value)
      else window.localStorage.removeItem(AI_PROVIDER_KEY)
    }
  } catch {
    // localStorage 不可用时忽略
  }
  return value
}

// 每个服务商的模型偏好（本机）：{ [providerId]: modelId }
const AI_MODEL_PREF_KEY = 'happyemoji:ai-model-prefs'

function readModelPrefs(): Record<string, string> {
  try {
    if (typeof window === 'undefined') return {}
    const raw = window.localStorage.getItem(AI_MODEL_PREF_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const result: Record<string, string> = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'string' && value.trim()) result[key] = value.trim()
    }
    return result
  } catch {
    return {}
  }
}

export function readAiModelPreference(providerId: string): string {
  const id = providerId.trim().toLowerCase()
  if (!id) return ''
  return readModelPrefs()[id] ?? ''
}

export function saveAiModelPreference(providerId: string, modelId: string): string {
  const id = providerId.trim().toLowerCase()
  const model = modelId.trim()
  if (!id) return ''
  const prefs = readModelPrefs()
  if (model) prefs[id] = model
  else delete prefs[id]
  try {
    if (typeof window !== 'undefined') {
      if (Object.keys(prefs).length > 0) {
        window.localStorage.setItem(AI_MODEL_PREF_KEY, JSON.stringify(prefs))
      } else {
        window.localStorage.removeItem(AI_MODEL_PREF_KEY)
      }
    }
  } catch {
    // localStorage 不可用时忽略
  }
  return model
}
