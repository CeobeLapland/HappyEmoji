import { config } from '../config.js'
import {
  AiError,
  randomSeed,
  type AiCapabilities,
  type AiCaptionRequest,
  type AiCaptionResult,
  type AiEditRequest,
  type AiFeatures,
  type AiGenerateRequest,
  type AiGenerateResult,
  type AiImage,
  type AiProvider
} from './types.js'
import { requestVisionCaption } from './caption.js'

export type SiliconFlowOptions = {
  baseUrl?: string
  apiKey?: string
  model?: string
  editModel?: string
  // 视觉模型（AI 配文 / 自动打标）；留空读 config.aiCaptionModel
  captionModel?: string
  timeoutMs?: number
}

type SiliconFlowPayload = {
  images?: Array<{ url?: string; b64_json?: string }>
  data?: Array<{ url?: string; b64_json?: string }>
  seed?: number
  message?: string
  code?: number
  error?: { message?: string } | string
}

const DEFAULT_BASE_URL = 'https://api.siliconflow.cn/v1'

// 按文件头识别图片格式（对象存储下载时 Content-Type 常是 application/octet-stream）
function sniffImageMime(data: Buffer): string | null {
  if (data.length >= 8 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) {
    return 'image/png'
  }
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg'
  if (data.length >= 6 && data.subarray(0, 4).toString('ascii') === 'GIF8') return 'image/gif'
  if (
    data.length >= 12 &&
    data.subarray(0, 4).toString('ascii') === 'RIFF' &&
    data.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp'
  }
  return null
}

// 硅基流动推荐的方形尺寸：Kolors 1024x1024、Qwen-Image 1328x1328
function imageSizeFor(model: string): string {
  if (/qwen[-/]?image/i.test(model) && !/edit/i.test(model)) return '1328x1328'
  return '1024x1024'
}

// 硅基流动（SiliconFlow）：POST {base}/images/generations 同步生图；改图走同一个接口的 images 数组
export class SiliconFlowProvider implements AiProvider {
  id = 'siliconflow'
  label = '硅基流动'
  private options: SiliconFlowOptions

  constructor(options: SiliconFlowOptions = {}) {
    this.options = options
  }

  private get genModel(): string {
    return (this.options.model ?? config.aiModel ?? '').trim()
  }

  private get editModel(): string {
    return (this.options.editModel ?? config.aiModelEdit ?? '').trim()
  }

  get captionModel(): string {
    return (this.options.captionModel ?? config.aiCaptionModel ?? '').trim()
  }

  get model(): string {
    return this.genModel || '未配置模型'
  }

  get capabilities(): AiCapabilities {
    return {
      generate: true,
      edit: Boolean(this.editModel),
      caption: Boolean(this.captionModel)
    }
  }

  get features(): Partial<AiFeatures> {
    const editModel = this.editModel
    let maxRefImages = 2
    if (editModel === 'Qwen/Qwen-Image-Edit') maxRefImages = 1
    else if (/qwen[-/]?image[-/_]?edit/i.test(editModel)) maxRefImages = 3
    else if (editModel) maxRefImages = 1
    return {
      maxRefImages,
      // 硅基流动按模型固定推荐尺寸（Kolors 1024、Qwen-Image 1328、Edit 跟随参考图），size 参数不生效
      supportsSize: false,
      supportsNegative: true,
      // 云端改图单张分钟级（实测约 200 秒）
      editSlow: true
    }
  }

  async probe(): Promise<{ online: boolean; detail?: string }> {
    const apiKey = this.options.apiKey ?? config.aiApiKey
    if (!apiKey) return { online: false, detail: '未配置 AI_API_KEY' }
    if (!this.genModel) return { online: false, detail: '未配置 AI_MODEL' }
    return {
      online: true,
      detail: this.editModel ? `云端服务，按张计费；改图模型 ${this.editModel}` : '云端服务，未配置改图模型'
    }
  }

  private resolved(need: 'generate' | 'edit'): {
    baseUrl: string
    apiKey: string
    model: string
    timeoutMs: number
  } {
    const baseUrl = (this.options.baseUrl ?? config.aiBaseUrl ?? '') || DEFAULT_BASE_URL
    const apiKey = this.options.apiKey ?? config.aiApiKey
    const model = need === 'generate' ? this.genModel : this.editModel
    const timeoutMs = this.options.timeoutMs ?? config.aiTimeoutMs
    if (!apiKey || !model) {
      throw new AiError(
        503,
        'AI_NOT_CONFIGURED',
        need === 'generate'
          ? '服务端未配置硅基流动：请在 server/.env 设置 AI_API_KEY 和 AI_MODEL'
          : '服务端未配置改图模型：请在 server/.env 设置 AI_MODEL_EDIT（例如 Qwen/Qwen-Image-Edit-2509）'
      )
    }
    return { baseUrl: baseUrl.replace(/\/+$/, ''), apiKey, model, timeoutMs }
  }

  private async postImage(
    baseUrl: string,
    apiKey: string,
    body: Record<string, unknown>,
    timeoutMs: number,
    clientSignal?: AbortSignal
  ): Promise<AiImage> {
    const timeoutSignal = AbortSignal.timeout(Math.max(1000, timeoutMs))
    const signal = clientSignal ? AbortSignal.any([clientSignal, timeoutSignal]) : timeoutSignal
    let response: Response
    try {
      response = await fetch(`${baseUrl}/images/generations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          // 关闭显式水印：生成结果会进本地图库后处理，由我们自行管理
          'X-Enable-Watermark': '0'
        },
        body: JSON.stringify(body),
        signal
      })
    } catch (error) {
      if (clientSignal?.aborted) throw new AiError(499, 'AI_CANCELLED', '已取消生成')
      if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        throw new AiError(504, 'AI_TIMEOUT', '云端生图超时，请稍后重试')
      }
      throw new AiError(502, 'AI_NETWORK', '连不上硅基流动，请检查 AI_BASE_URL 与网络')
    }

    const text = await response.text()
    let payload: SiliconFlowPayload | null = null
    try {
      payload = text ? (JSON.parse(text) as SiliconFlowPayload) : null
    } catch {
      payload = null
    }
    if (!response.ok) {
      const message =
        payload?.message ||
        (typeof payload?.error === 'string' ? payload.error : payload?.error?.message) ||
        text.slice(0, 120) ||
        `HTTP ${response.status}`
      throw new AiError(502, 'AI_PROVIDER_ERROR', `硅基流动生图失败：${message}`.slice(0, 300))
    }

    const items = Array.isArray(payload?.images)
      ? payload.images
      : Array.isArray(payload?.data)
        ? payload.data
        : []
    for (const item of items) {
      if (clientSignal?.aborted) throw new AiError(499, 'AI_CANCELLED', '已取消生成')
      if (typeof item?.b64_json === 'string') {
        return { data: Buffer.from(item.b64_json, 'base64'), mime: 'image/png' }
      }
      if (typeof item?.url === 'string') {
        try {
          // 返回的图片 URL 有效期 1 小时，立即下载
          const downloadSignal = clientSignal
            ? AbortSignal.any([clientSignal, AbortSignal.timeout(60000)])
            : AbortSignal.timeout(60000)
          const imageResponse = await fetch(item.url, { signal: downloadSignal })
          if (imageResponse.ok) {
            const raw = Buffer.from(await imageResponse.arrayBuffer())
            const headerType = (imageResponse.headers.get('content-type') ?? '').split(';')[0].trim()
            const mime =
              sniffImageMime(raw) ??
              (headerType.startsWith('image/')
                ? headerType.replace('image/jpg', 'image/jpeg')
                : 'image/png')
            return { data: raw, mime }
          }
        } catch {
          if (clientSignal?.aborted) throw new AiError(499, 'AI_CANCELLED', '已取消生成')
          // 单张下载失败时尝试下一个结果
        }
      }
    }
    if (clientSignal?.aborted) throw new AiError(499, 'AI_CANCELLED', '已取消生成')
    throw new AiError(502, 'AI_PROVIDER_ERROR', '硅基流动没有返回图片')
  }

  // 接口一次只返回一张图：按 count 并发多次请求，每张 seed 递增；部分成功时保留成功结果
  private async runMany(
    count: number,
    seed: number,
    task: (itemSeed: number) => Promise<AiImage>
  ): Promise<AiImage[]> {
    const settled = await Promise.allSettled(
      Array.from({ length: Math.max(1, count) }, (_, index) => task(seed + index))
    )
    const images = settled.flatMap((item) => (item.status === 'fulfilled' ? [item.value] : []))
    if (images.length === 0) {
      const failure = settled.find(
        (item): item is PromiseRejectedResult => item.status === 'rejected'
      )
      throw failure?.reason ?? new AiError(502, 'AI_FAILED', 'AI 生成失败，请稍后重试')
    }
    return images
  }

  async generate(request: AiGenerateRequest, signal?: AbortSignal): Promise<AiGenerateResult> {
    const { baseUrl, apiKey, model, timeoutMs } = this.resolved('generate')
    const seed = request.seed ?? randomSeed()
    const images = await this.runMany(request.count, seed, (itemSeed) =>
      this.postImage(
        baseUrl,
        apiKey,
        {
          model,
          prompt: request.prompt,
          ...(request.negative ? { negative_prompt: request.negative } : {}),
          image_size: imageSizeFor(model),
          seed: itemSeed
        },
        timeoutMs,
        signal
      )
    )
    return { images, seed, model }
  }

  async edit(request: AiEditRequest, signal?: AbortSignal): Promise<AiGenerateResult> {
    const { baseUrl, apiKey, model, timeoutMs } = this.resolved('edit')
    if (request.images.length === 0) {
      throw new AiError(400, 'AI_EDIT_NO_IMAGE', '请先上传一张参考图')
    }
    if (model === 'Qwen/Qwen-Image-Edit' && request.images.length > 1) {
      throw new AiError(
        400,
        'AI_EDIT_TOO_MANY_IMAGES',
        '当前改图模型最多支持 1 张参考图（换 Qwen/Qwen-Image-Edit-2509 可支持 3 张）'
      )
    }
    const seed = request.seed ?? randomSeed()
    const references = request.images.map((image) => ({
      url: `data:${image.mime};base64,${image.data.toString('base64')}`
    }))
    const supportsSize = !/edit/i.test(model)
    const images = await this.runMany(request.count, seed, (itemSeed) =>
      this.postImage(
        baseUrl,
        apiKey,
        {
          model,
          prompt: request.prompt,
          ...(request.negative ? { negative_prompt: request.negative } : {}),
          ...(supportsSize ? { image_size: imageSizeFor(model) } : {}),
          images: references,
          seed: itemSeed
        },
        timeoutMs,
        signal
      )
    )
    return { images, seed, model }
  }

  // AI 配文 / 自动打标：走硅基流动的视觉语言模型（/chat/completions，与生图共用同一个 Key）
  async caption(request: AiCaptionRequest, signal?: AbortSignal): Promise<AiCaptionResult> {
    const baseUrl = ((this.options.baseUrl ?? config.aiBaseUrl ?? '') || DEFAULT_BASE_URL).replace(
      /\/+$/,
      ''
    )
    const apiKey = this.options.apiKey ?? config.aiApiKey
    const model = this.captionModel
    const timeoutMs = this.options.timeoutMs ?? config.aiTimeoutMs
    if (!apiKey) {
      throw new AiError(
        503,
        'AI_NOT_CONFIGURED',
        '服务端未配置硅基流动：请在 server/.env 设置 AI_API_KEY（或在设置里填写自己的 Key）'
      )
    }
    if (!model) {
      throw new AiError(
        503,
        'AI_NOT_CONFIGURED',
        '服务端未配置配文模型：请在 server/.env 设置 AI_CAPTION_MODEL（如 Qwen/Qwen3-VL-8B-Instruct）'
      )
    }
    const { payload, model: resolvedModel } = await requestVisionCaption({
      baseUrl,
      apiKey,
      model,
      image: request.image,
      hint: request.hint,
      timeoutMs,
      signal,
      label: '硅基流动',
      modelEnv: 'AI_CAPTION_MODEL'
    })
    return {
      ...payload,
      model: resolvedModel
    }
  }
}
