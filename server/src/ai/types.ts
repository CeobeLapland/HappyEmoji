export type AiGenerateRequest = {
  prompt: string
  negative: string
  count: number
  size?: number
  seed?: number
  // 画面比例（'1:1' / '3:4' / '16:9' 等）；仅云端模型支持（见 features.supportsAspect）
  aspect?: string
  // 透明背景直出（原生 RGBA）；仅支持的模型（见 features.supportsTransparent）
  transparent?: boolean
}

export type AiImage = {
  data: Buffer
  mime: string
}

export type AiGenerateResult = {
  images: AiImage[]
  seed: number
  model: string
}

export type AiReferenceImage = {
  data: Buffer
  mime: string
}

export type AiEditRequest = {
  prompt: string
  negative: string
  count: number
  size?: number
  seed?: number
  aspect?: string
  transparent?: boolean
  images: AiReferenceImage[]
}

export type AiCapabilities = {
  generate: boolean
  edit: boolean
}

// 给客户端决定参数面板与提示的能力元信息（缺省值见 routes/ai.ts）
export type AiFeatures = {
  // 参考图改图最多支持几张参考图
  maxRefImages: number
  // 生成尺寸参数是否生效（硅基流动等按模型固定推荐尺寸时为 false）
  supportsSize: boolean
  // 负面词是否生效
  supportsNegative: boolean
  // 改图单张很慢（分钟级），界面提示少张并弱化批量
  editSlow: boolean
  // 是否支持按画面比例生成（如 3:4、16:9）；缺省 false
  supportsAspect?: boolean
  // 是否支持透明背景直出（原生 RGBA）；缺省 false
  supportsTransparent?: boolean
}

export type AiProbe = {
  online: boolean
  detail?: string
}

export type AiProvider = {
  id: string
  label: string
  model: string
  capabilities: AiCapabilities
  features?: Partial<AiFeatures>
  probe?: () => Promise<AiProbe>
  // signal：客户端断开（取消）时中止上游请求，避免云端继续跑并计费
  generate: (request: AiGenerateRequest, signal?: AbortSignal) => Promise<AiGenerateResult>
  edit?: (request: AiEditRequest, signal?: AbortSignal) => Promise<AiGenerateResult>
}

export class AiError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'AiError'
    this.status = status
    this.code = code
  }
}

export function randomSeed(): number {
  return Math.floor(Math.random() * 2147483647)
}
