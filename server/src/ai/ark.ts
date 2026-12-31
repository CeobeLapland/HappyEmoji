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

export type ArkOptions = {
  baseUrl?: string
  apiKey?: string
  model?: string
  editModel?: string
  // 视觉模型（AI 配文 / 自动打标）；留空读 config.arkCaptionModel
  captionModel?: string
  size?: string
  timeoutMs?: number
}

type ArkPayload = {
  model?: string
  created?: number
  data?: Array<{
    url?: string
    b64_json?: string
    size?: string
    output_format?: string
    error?: { message?: string } | string
  }>
  error?: { message?: string; code?: string } | string
  message?: string
}

const DEFAULT_BASE_URL = 'https://ark.cn-beijing.volces.com/api/v3'

// 按文件头识别图片格式（返回的 URL 下载时 Content-Type 可能不准）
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

function isSeedEditModel(model: string): boolean {
  return /seededit/i.test(model)
}

// Seedream 5.5（支持文生 / 多参考图的透明 RGBA 输出）；5.0-pro / flash 只支持输入一张透明 PNG 的图生图
function isSeedream55(model: string): boolean {
  return /seedream[-_\s]?5[-_.\s]?5/i.test(model)
}

// 只有旧版 3.0 文生 / SeedEdit 3.0 支持 seed 参数；Seedream 4.0 / 5.x 不支持
function supportsSeed(model: string): boolean {
  return /seedream[-_\s]?3|seededit/i.test(model)
}

// 豆包 Seed 1.6 之后的混合思考模型：默认会先思考，配文要快所以显式关闭
function supportsThinkingSwitch(model: string): boolean {
  return /doubao-seed-1-[6-9]|doubao-seed-[2-9]/i.test(model)
}

// 参考图上限：Seedream 4.0 最多 14 张、5.x 最多 10 张、SeedEdit 仅 1 张
function maxRefImagesFor(model: string): number {
  if (!model) return 1
  if (isSeedEditModel(model)) return 1
  if (/seedream[-_\s]?5/i.test(model)) return 10
  if (/seedream[-_\s]?4/i.test(model)) return 14
  return 4
}

// 画面比例 -> 宽高像素（Seedream 4.0 / 5.x 的总像素下限 1280x720 = 921600，
// 下面这些 1:1 ~ 16:9 的组合总像素都在区间内，宽高比也合规）
const ARK_ASPECT_SIZES: Record<string, string> = {
  '1:1': '1024x1024',
  '3:4': '1152x1536',
  '4:3': '1536x1152',
  '2:3': '1024x1536',
  '3:2': '1536x1024',
  '9:16': '1152x2048',
  '16:9': '2048x1152'
}

// size：指定了画面比例就用对应像素值；否则 Seedream 4.0 / 5.x 用档位（默认 1K）；
// SeedEdit 用 adaptive；3.0 用像素值
function arkSizeFor(
  model: string,
  need: 'generate' | 'edit',
  aspect: string | undefined,
  override?: string
): string {
  if (need === 'edit' && isSeedEditModel(model)) return 'adaptive'
  const ratioSize = aspect ? ARK_ASPECT_SIZES[aspect] : ''
  if (ratioSize) return ratioSize
  const custom = (override ?? '').trim()
  if (custom) return custom
  if (/seedream[-_\s]?3/i.test(model)) return '1024x1024'
  return '1K'
}

// 火山方舟（Ark）：POST {base}/images/generations，Seedream 系列文生图与参考图改图共用同一接口
// （传 image 即图生图 / 编辑；响应 data[].b64_json 或 url）
export class ArkProvider implements AiProvider {
  id = 'ark'
  label = '火山方舟'
  private options: ArkOptions

  constructor(options: ArkOptions = {}) {
    this.options = options
  }

  private get genModel(): string {
    return (this.options.model ?? config.arkModel ?? '').trim()
  }

  private get editModel(): string {
    const explicit = (this.options.editModel ?? config.arkModelEdit ?? '').trim()
    if (explicit) return explicit
    // Seedream / SeedEdit 都能改图；SeedEdit 不能文生图，在 capabilities.generate 里排除
    return this.genModel
  }

  get captionModel(): string {
    return (this.options.captionModel ?? config.arkCaptionModel ?? '').trim()
  }

  get model(): string {
    return this.genModel || this.editModel || '未配置模型'
  }

  get capabilities(): AiCapabilities {
    return {
      generate: Boolean(this.genModel) && !isSeedEditModel(this.genModel),
      edit: Boolean(this.editModel),
      caption: Boolean(this.captionModel)
    }
  }

  get features(): Partial<AiFeatures> {
    const editModel = this.editModel
    return {
      maxRefImages: maxRefImagesFor(editModel || this.genModel),
      // 使用 Seedream 自己的尺寸档位（ARK_SIZE 默认 1K），客户端的 512 / 768 / 1024 不生效
      supportsSize: false,
      // 方舟图片生成没有负面词参数
      supportsNegative: false,
      // Seedream 生成通常十几秒内
      editSlow: false,
      // Seedream 4.0 / 5.x 支持按比例指定像素尺寸；SeedEdit 只能跟随原图
      supportsAspect: Boolean(editModel || this.genModel) && !isSeedEditModel(editModel || this.genModel),
      // 只有文生和改图都用 Seedream 5.5 才开放透明背景直出（5.0 系列要求输入带透明通道的单张 PNG，暂不开放）
      supportsTransparent: Boolean(
        this.genModel &&
          editModel &&
          isSeedream55(this.genModel) &&
          isSeedream55(editModel)
      )
    }
  }

  async probe(): Promise<{ online: boolean; detail?: string }> {
    const apiKey = this.options.apiKey ?? config.arkApiKey
    if (!apiKey) return { online: false, detail: '未配置 ARK_API_KEY（server/.env）' }
    const model = this.genModel || this.editModel
    if (!model) return { online: false, detail: '未配置 ARK_MODEL（Seedream 模型 ID 或接入点）' }
    return {
      online: true,
      detail: `火山方舟云端服务，按张计费；改图模型 ${this.editModel || model}`
    }
  }

  private resolved(need: 'generate' | 'edit'): {
    baseUrl: string
    apiKey: string
    model: string
    timeoutMs: number
  } {
    const baseUrl = ((this.options.baseUrl ?? config.arkBaseUrl) || DEFAULT_BASE_URL).replace(/\/+$/, '')
    const apiKey = this.options.apiKey ?? config.arkApiKey
    const model = need === 'generate' ? this.genModel : this.editModel
    const timeoutMs = this.options.timeoutMs ?? config.aiTimeoutMs
    if (!apiKey || !model) {
      throw new AiError(
        503,
        'AI_NOT_CONFIGURED',
        need === 'generate'
          ? '服务端未配置火山方舟：请在 server/.env 设置 ARK_API_KEY 和 ARK_MODEL'
          : '服务端未配置火山方舟改图：请在 server/.env 设置 ARK_API_KEY 与 ARK_MODEL（或 ARK_MODEL_EDIT）'
      )
    }
    if (need === 'generate' && isSeedEditModel(model)) {
      throw new AiError(
        501,
        'AI_GENERATE_UNSUPPORTED',
        '当前火山方舟模型（SeedEdit）只支持参考图编辑，文生图请把 ARK_MODEL 换成 Seedream 模型'
      )
    }
    return { baseUrl, apiKey, model, timeoutMs }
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
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify(body),
        signal
      })
    } catch (error) {
      if (clientSignal?.aborted) throw new AiError(499, 'AI_CANCELLED', '已取消生成')
      if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        throw new AiError(504, 'AI_TIMEOUT', '火山方舟生图超时，请稍后重试')
      }
      throw new AiError(502, 'AI_NETWORK', '连不上火山方舟，请检查 ARK_BASE_URL 与网络')
    }

    const text = await response.text()
    let payload: ArkPayload | null = null
    try {
      payload = text ? (JSON.parse(text) as ArkPayload) : null
    } catch {
      payload = null
    }
    if (!response.ok) {
      const message =
        (typeof payload?.error === 'string' ? payload.error : payload?.error?.message) ||
        payload?.message ||
        text.slice(0, 160) ||
        `HTTP ${response.status}`
      throw new AiError(502, 'AI_PROVIDER_ERROR', `火山方舟生图失败：${message}`.slice(0, 300))
    }

    const items = Array.isArray(payload?.data) ? payload.data : []
    for (const item of items) {
      if (clientSignal?.aborted) throw new AiError(499, 'AI_CANCELLED', '已取消生成')
      if (typeof item?.b64_json === 'string' && item.b64_json) {
        const raw = Buffer.from(item.b64_json, 'base64')
        const mime =
          sniffImageMime(raw) ?? (item.output_format === 'jpeg' ? 'image/jpeg' : 'image/png')
        return { data: raw, mime }
      }
      if (typeof item?.url === 'string' && item.url) {
        try {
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
    throw new AiError(502, 'AI_PROVIDER_ERROR', '火山方舟没有返回图片（可能模型未开通或额度不足）')
  }

  // 接口一次只返回一张图：按 count 并发多次请求；部分成功时保留成功结果
  private async runMany(count: number, task: (index: number) => Promise<AiImage>): Promise<AiImage[]> {
    const settled = await Promise.allSettled(
      Array.from({ length: Math.max(1, count) }, (_, index) => task(index))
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
    const size = arkSizeFor(model, 'generate', request.aspect, this.options.size ?? config.arkSize)
    const images = await this.runMany(request.count, (index) =>
      this.postImage(
        baseUrl,
        apiKey,
        {
          model,
          prompt: request.prompt,
          size,
          response_format: 'b64_json',
          // 关闭右下角「AI 生成」水印（后续要进图库做贴纸）
          watermark: false,
          // 透明直出必须配 png（5.x 默认 jpeg，配 transparent 会 400）
          ...(request.transparent && isSeedream55(model)
            ? { background: 'transparent', output_format: 'png' }
            : {}),
          ...(supportsSeed(model) ? { seed: seed + index } : {})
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
    const maxRefImages = maxRefImagesFor(model)
    if (request.images.length > maxRefImages) {
      throw new AiError(
        400,
        'AI_EDIT_TOO_MANY_IMAGES',
        `当前火山方舟模型最多支持 ${maxRefImages} 张参考图`
      )
    }
    const seed = request.seed ?? randomSeed()
    const size = arkSizeFor(model, 'edit', request.aspect, this.options.size ?? config.arkSize)
    const references = request.images.map(
      (image) => `data:${image.mime};base64,${image.data.toString('base64')}`
    )
    // 单张传 string，多张传 string[]（Seedream 4.0 直接支持多参考图）
    const image = references.length === 1 ? references[0] : references
    const images = await this.runMany(request.count, (index) =>
      this.postImage(
        baseUrl,
        apiKey,
        {
          model,
          prompt: request.prompt,
          image,
          size,
          response_format: 'b64_json',
          watermark: false,
          ...(request.transparent && isSeedream55(model)
            ? { background: 'transparent', output_format: 'png' }
            : {}),
          ...(supportsSeed(model) && request.seed !== undefined ? { seed: seed + index } : {})
        },
        timeoutMs,
        signal
      )
    )
    return { images, seed, model }
  }

  // AI 配文 / 自动打标：方舟 OpenAI 兼容的 /chat/completions + 视觉理解模型（与生图共用 ARK_API_KEY）
  async caption(request: AiCaptionRequest, signal?: AbortSignal): Promise<AiCaptionResult> {
    const baseUrl = ((this.options.baseUrl ?? config.arkBaseUrl) || DEFAULT_BASE_URL).replace(
      /\/+$/,
      ''
    )
    const apiKey = this.options.apiKey ?? config.arkApiKey
    const model = this.captionModel
    const timeoutMs = this.options.timeoutMs ?? config.aiTimeoutMs
    if (!apiKey) {
      throw new AiError(
        503,
        'AI_NOT_CONFIGURED',
        '服务端未配置火山方舟：请在 server/.env 设置 ARK_API_KEY（或在设置里填写自己的 Key）'
      )
    }
    if (!model) {
      throw new AiError(
        503,
        'AI_NOT_CONFIGURED',
        '服务端未配置方舟配文模型：请在 server/.env 设置 ARK_CAPTION_MODEL（如 doubao-seed-1-6-flash-250828）'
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
      label: '火山方舟',
      modelEnv: 'ARK_CAPTION_MODEL',
      // 思考模型关闭思考，避免配文等十几秒还更费 token（非思考模型不传该字段）
      extraBody: supportsThinkingSwitch(model) ? { thinking: { type: 'disabled' } } : undefined
    })
    return {
      ...payload,
      model: resolvedModel
    }
  }
}
