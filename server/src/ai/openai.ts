import { config } from '../config.js'
import {
  AiError,
  randomSeed,
  type AiEditRequest,
  type AiGenerateRequest,
  type AiGenerateResult,
  type AiImage,
  type AiProvider
} from './types.js'

export type OpenAiCompatOptions = {
  baseUrl?: string
  apiKey?: string
  model?: string
  timeoutMs?: number
}

type OpenAiPayload = {
  data?: Array<{ b64_json?: string; url?: string }>
  images?: Array<{ b64_json?: string; url?: string }>
  error?: { message?: string } | string
}

// OpenAI 兼容的 images API 适配器（文生图 + 参考图编辑）：后续接云端（OpenAI / 硅基流动等兼容网关）时用
export class OpenAiCompatProvider implements AiProvider {
  id = 'openai'
  label = 'OpenAI 兼容'
  capabilities = { generate: true, edit: true, caption: false }
  features = { maxRefImages: 3, supportsSize: true, supportsNegative: true, editSlow: false }
  private options: OpenAiCompatOptions

  constructor(options: OpenAiCompatOptions = {}) {
    this.options = options
  }

  get model(): string {
    return (this.options.model ?? config.aiModel ?? '') || '未配置模型'
  }

  private resolved(): { baseUrl: string; apiKey: string; model: string; timeoutMs: number } {
    const baseUrl =
      (this.options.baseUrl ?? config.aiBaseUrl ?? 'https://api.openai.com/v1').replace(/\/+$/, '') ||
      'https://api.openai.com/v1'
    const apiKey = this.options.apiKey ?? config.aiApiKey
    const model = this.options.model ?? config.aiModel
    const timeoutMs = this.options.timeoutMs ?? config.aiTimeoutMs
    if (!apiKey || !model) {
      throw new AiError(
        503,
        'AI_NOT_CONFIGURED',
        '服务端未配置云端生图：请在 server/.env 设置 AI_API_KEY 和 AI_MODEL'
      )
    }
    return { baseUrl, apiKey, model, timeoutMs }
  }

  private async post(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
    try {
      return await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(Math.max(1000, timeoutMs))
      })
    } catch (error) {
      if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        throw new AiError(504, 'AI_TIMEOUT', '云端生图超时，请稍后重试')
      }
      throw new AiError(502, 'AI_NETWORK', '连不上云端生图服务，请检查 AI_BASE_URL 与网络')
    }
  }

  private async parseImages(response: Response, count: number): Promise<AiImage[]> {
    const text = await response.text()
    let payload: OpenAiPayload | null = null
    try {
      payload = text ? (JSON.parse(text) as OpenAiPayload) : null
    } catch {
      payload = null
    }
    if (!response.ok) {
      const message =
        typeof payload?.error === 'string'
          ? payload.error
          : payload?.error?.message ?? `HTTP ${response.status}`
      throw new AiError(502, 'AI_PROVIDER_ERROR', `云端生图失败：${message}`.slice(0, 300))
    }

    const items = Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload?.images)
        ? payload.images
        : []
    const images: AiImage[] = []
    for (const item of items.slice(0, count)) {
      if (typeof item?.b64_json === 'string') {
        images.push({ data: Buffer.from(item.b64_json, 'base64'), mime: 'image/png' })
      } else if (typeof item?.url === 'string') {
        try {
          const imageResponse = await fetch(item.url, { signal: AbortSignal.timeout(30000) })
          if (!imageResponse.ok) continue
          const contentType = imageResponse.headers.get('content-type') ?? 'image/png'
          images.push({
            data: Buffer.from(await imageResponse.arrayBuffer()),
            mime: contentType.split(';')[0].trim() || 'image/png'
          })
        } catch {
          // 单张下载失败时跳过，其余结果仍可用
        }
      }
    }
    if (images.length === 0) {
      throw new AiError(502, 'AI_PROVIDER_ERROR', '云端生图没有返回图片')
    }
    return images
  }

  async generate(request: AiGenerateRequest): Promise<AiGenerateResult> {
    const { baseUrl, apiKey, model, timeoutMs } = this.resolved()
    const size = request.size && request.size >= 768 ? 1024 : 512
    const seed = request.seed ?? randomSeed()
    const response = await this.post(
      `${baseUrl}/images/generations`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model,
          prompt: request.prompt,
          n: request.count,
          size: `${size}x${size}`,
          response_format: 'b64_json'
        })
      },
      timeoutMs
    )
    const images = await this.parseImages(response, request.count)
    return { images, seed, model }
  }

  async edit(request: AiEditRequest): Promise<AiGenerateResult> {
    const { baseUrl, apiKey, model, timeoutMs } = this.resolved()
    if (request.images.length === 0) {
      throw new AiError(400, 'AI_EDIT_NO_IMAGE', '请先上传一张参考图')
    }
    const size = request.size && request.size >= 768 ? 1024 : 512
    const seed = request.seed ?? randomSeed()
    const form = new FormData()
    form.append('model', model)
    form.append('prompt', request.prompt)
    form.append('n', String(request.count))
    form.append('size', `${size}x${size}`)
    form.append('response_format', 'b64_json')
    request.images.forEach((image, index) => {
      const ext = image.mime.includes('jpeg') ? 'jpg' : image.mime.includes('webp') ? 'webp' : 'png'
      const field = request.images.length > 1 ? 'image[]' : 'image'
      form.append(
        field,
        new Blob([new Uint8Array(image.data)], { type: image.mime }),
        `reference-${index + 1}.${ext}`
      )
    })
    const response = await this.post(
      `${baseUrl}/images/edits`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form
      },
      timeoutMs
    )
    const images = await this.parseImages(response, request.count)
    return { images, seed, model }
  }
}
