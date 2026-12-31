import { config } from '../config.js'
import { ArkProvider } from './ark.js'
import { ComfyUiProvider } from './comfyui.js'
import { MockProvider } from './mock.js'
import { OpenAiCompatProvider } from './openai.js'
import { SiliconFlowProvider } from './siliconflow.js'
import type { AiProvider } from './types.js'

export type AiProviderOption = {
  id: string
  label: string
  configured: boolean
  default: boolean
}

const PROVIDER_LABELS: Record<string, string> = {
  siliconflow: '硅基流动',
  ark: '火山方舟',
  comfyui: '本地 ComfyUI',
  openai: 'OpenAI 兼容',
  mock: '演示模式（Mock）'
}

// 给用户选择时的排列顺序：常用云端在前
const PROVIDER_ORDER = ['siliconflow', 'ark', 'comfyui', 'openai', 'mock']

// 规范化 provider 名称（小写、别名归一）；空字符串表示「没指定」
export function normalizeProviderId(value: string | undefined | null): string {
  const name = (value ?? '').trim().toLowerCase()
  if (!name) return ''
  if (name === 'openai-compatible') return 'openai'
  return name
}

function defaultProviderId(): string {
  const name = normalizeProviderId(config.aiProvider)
  return PROVIDER_ORDER.includes(name) ? name : 'mock'
}

export function aiProviderLabel(id: string): string {
  return PROVIDER_LABELS[id] ?? id
}

// 服务端（或用户自带 Key）是否具备该 provider 的最低配置（Key / 模型）；comfyui 是本机服务，不要求配置
// userKeyProviders：当前用户填了自己 Key 的 provider 集合（siliconflow / ark），可以补足服务端没配的 Key
export function isAiProviderConfigured(
  name: string,
  userKeyProviders?: ReadonlySet<string>
): boolean {
  const id = normalizeProviderId(name)
  if (id === 'mock' || id === 'comfyui') return true
  if (id === 'siliconflow') {
    return Boolean((config.aiApiKey || userKeyProviders?.has('siliconflow')) && config.aiModel)
  }
  if (id === 'ark') {
    return Boolean(
      (config.arkApiKey || userKeyProviders?.has('ark')) && (config.arkModel || config.arkModelEdit)
    )
  }
  if (id === 'openai') {
    // OpenAI 兼容与硅基流动共用 AI_* 字段：只有默认就是 openai 时才按已配置列出来
    return defaultProviderId() === 'openai' && Boolean(config.aiApiKey && config.aiModel)
  }
  return false
}

// 当前服务商可选的模型列表：目前只有火山方舟支持（ARK_MODEL 默认模型在最前 + ARK_MODEL_OPTIONS 去重）
export function aiModelOptions(name: string): string[] {
  const id = normalizeProviderId(name)
  if (id === 'ark') {
    const list: string[] = []
    if (config.arkModel) list.push(config.arkModel)
    for (const item of config.arkModelOptions) {
      if (item && !list.includes(item)) list.push(item)
    }
    return list
  }
  return []
}

// 支持 AI 配文的 Provider（看图的视觉模型）：comfyui / openai 暂不支持
const CAPTION_PROVIDERS = ['siliconflow', 'ark', 'mock']

// 自动挑选配文服务商：服务端默认是 mock（演示模式）时用 mock；
// 否则按「默认 → siliconflow → ark」找第一个已配置的，都没有返回空（路由层提示去配置 Key，不静默用 mock）
export function resolveCaptionProviderId(userKeyProviders?: ReadonlySet<string>): string {
  const def = defaultProviderId()
  if (def === 'mock') return 'mock'
  for (const id of [def, 'siliconflow', 'ark']) {
    if (!CAPTION_PROVIDERS.includes(id)) continue
    if (isAiProviderConfigured(id, userKeyProviders)) return id
  }
  return ''
}

// model：模型覆盖（仅对支持模型列表的 provider 生效；方舟文生 / 改图共用所选模型）
// options.apiKey：用户自带的 API Key（覆盖服务端 .env 的 Key；目前支持 siliconflow / ark）
export function createAiProvider(
  name: string,
  model?: string,
  options?: { apiKey?: string }
): AiProvider {
  const clean = (model ?? '').trim()
  const userKey = (options?.apiKey ?? '').trim()
  if (name === 'comfyui') return new ComfyUiProvider()
  if (name === 'siliconflow') {
    return new SiliconFlowProvider(userKey ? { apiKey: userKey } : {})
  }
  if (name === 'ark') {
    return new ArkProvider({
      ...(clean ? { model: clean, editModel: clean } : {}),
      ...(userKey ? { apiKey: userKey } : {})
    })
  }
  if (name === 'openai') return new OpenAiCompatProvider()
  return new MockProvider()
}

// 不传 name 时用服务端默认 AI_PROVIDER；未知名称回退到 mock（与旧行为一致）
export function getAiProvider(
  name?: string,
  model?: string,
  options?: { apiKey?: string }
): AiProvider {
  const target = normalizeProviderId(name) || defaultProviderId()
  if (!PROVIDER_ORDER.includes(target)) return new MockProvider()
  return createAiProvider(target, model, options)
}

// 供客户端展示的 provider 列表（含是否已配置、哪个是服务端默认）
export function listAiProviders(userKeyProviders?: ReadonlySet<string>): AiProviderOption[] {
  const def = defaultProviderId()
  return PROVIDER_ORDER.map((id) => ({
    id,
    label: aiProviderLabel(id),
    configured: isAiProviderConfigured(id, userKeyProviders),
    default: id === def
  }))
}
