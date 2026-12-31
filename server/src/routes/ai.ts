import type { FastifyInstance, FastifyReply } from 'fastify'
import { z } from 'zod'
import { config } from '../config.js'
import { requireUser } from '../auth.js'
import {
  aiModelOptions,
  aiProviderLabel,
  getAiProvider,
  isAiProviderConfigured,
  listAiProviders,
  normalizeProviderId
} from '../ai/index.js'
import { AiError, type AiGenerateResult, type AiProvider } from '../ai/types.js'
import { allowRequest, getRateLimitInfo } from '../rateLimit.js'
import { parseZod, sendError } from '../helpers.js'
import { getUserAiKey, userAiKeyProviderSet } from '../userAiKeys.js'

// 可选的 AI 服务商（客户端选择；不传则用服务端默认 AI_PROVIDER）
const aiProviderSchema = z.string().trim().max(40, '服务商名称太长了').optional()
// 模型覆盖（需在服务端该 provider 的可用模型列表内，如方舟的 ARK_MODEL_OPTIONS）
const aiModelSchema = z.string().trim().max(120, '模型名称太长了').optional()
// 画面比例（auto = 用模型默认档位）；仅部分云端模型支持
const aiAspectSchema = z
  .enum(['auto', '1:1', '3:4', '4:3', '2:3', '3:2', '9:16', '16:9'])
  .optional()
// 透明背景直出（原生 RGBA）；仅支持的模型生效（见 features.supportsTransparent）
const aiTransparentSchema = z.boolean().optional()

const aiGenerateSchema = z.object({
  prompt: z.string().trim().min(1, '请先输入表情描述').max(1000, '描述太长了（最多 1000 字）'),
  negative: z.string().trim().max(500, '负面词最多 500 字').optional(),
  count: z.number().int().min(1, '至少生成 1 张').max(4, '一次最多生成 4 张').optional(),
  size: z.number().int().min(256, '尺寸最小 256').max(1280, '尺寸最大 1280').optional(),
  seed: z.number().int().min(0).max(2147483647).optional(),
  provider: aiProviderSchema,
  model: aiModelSchema,
  aspect: aiAspectSchema,
  transparent: aiTransparentSchema
})

const referenceImageSchema = z
  .string()
  .max(5500000, '单张参考图太大了（压缩后仍超过约 4MB）')
  .refine(
    (value) => /^data:image\/(png|jpeg|jpg|webp);base64,/.test(value),
    '参考图格式不支持（需要 PNG / JPG / WebP）'
  )

const aiEditSchema = z.object({
  prompt: z.string().trim().min(1, '请先输入修改指令').max(1000, '描述太长了（最多 1000 字）'),
  negative: z.string().trim().max(500, '负面词最多 500 字').optional(),
  count: z.number().int().min(1, '至少生成 1 张').max(4, '一次最多生成 4 张').optional(),
  size: z.number().int().min(256, '尺寸最小 256').max(1280, '尺寸最大 1280').optional(),
  seed: z.number().int().min(0).max(2147483647).optional(),
  provider: aiProviderSchema,
  model: aiModelSchema,
  aspect: aiAspectSchema,
  transparent: aiTransparentSchema,
  images: z
    .array(referenceImageSchema)
    .min(1, '请先上传一张参考图')
    .max(14, '最多上传 14 张参考图')
})

const AI_WINDOW_MS = 60 * 60 * 1000

function aiUsage(uid: string): { used: number; remaining: number; resetAt: number } {
  return getRateLimitInfo(`ai:${uid}`, config.aiRateLimit, AI_WINDOW_MS)
}

function aiFeatures(provider: AiProvider): {
  maxRefImages: number
  supportsSize: boolean
  supportsNegative: boolean
  editSlow: boolean
  supportsAspect: boolean
  supportsTransparent: boolean
} {
  return {
    maxRefImages: provider.features?.maxRefImages ?? 2,
    supportsSize: provider.features?.supportsSize ?? true,
    supportsNegative: provider.features?.supportsNegative ?? true,
    editSlow: provider.features?.editSlow ?? false,
    supportsAspect: provider.features?.supportsAspect ?? false,
    supportsTransparent: provider.features?.supportsTransparent ?? false
  }
}

// 路由层按请求里的 provider 选择服务商：未知返回 400、服务端未配置返回 503；不传用默认
// 用户自带 API Key（此时优先于服务端 .env 的 Key）
function resolveRequestedProvider(
  requested: string | undefined,
  model: string | undefined,
  uid: string,
  reply: FastifyReply
): AiProvider | null {
  const raw = (requested ?? '').trim().toLowerCase()
  const requestedModel = (model ?? '').trim()
  const id = raw ? normalizeProviderId(raw) : ''
  const userKeyProviders = userAiKeyProviderSet(uid)
  const providers = listAiProviders(userKeyProviders)
  if (raw) {
    if (!providers.some((item) => item.id === id)) {
      sendError(reply, 400, 'AI_PROVIDER_UNKNOWN', `未知的 AI 服务商：${raw}`)
      return null
    }
    if (!isAiProviderConfigured(id, userKeyProviders)) {
      sendError(
        reply,
        503,
        'AI_PROVIDER_NOT_CONFIGURED',
        `服务端还没有配置「${aiProviderLabel(id)}」（也没有填写自己的 API Key），请配置后重试，或换一个服务商`
      )
      return null
    }
  }
  const effectiveId = id || providers.find((item) => item.default)?.id || 'mock'
  if (requestedModel) {
    const models = aiModelOptions(effectiveId)
    if (!models.includes(requestedModel)) {
      sendError(
        reply,
        400,
        'AI_MODEL_UNSUPPORTED',
        `当前 AI 服务商不支持模型「${requestedModel}」`
      )
      return null
    }
  }
  const userKey = getUserAiKey(uid, effectiveId)
  return getAiProvider(effectiveId, requestedModel || undefined, userKey ? { apiKey: userKey } : undefined)
}

function rateLimited(reply: FastifyReply, uid: string): undefined {
  const info = aiUsage(uid)
  const retryAfter = Math.max(1, Math.ceil((info.resetAt - Date.now()) / 1000))
  reply.header('Retry-After', String(retryAfter))
  return sendError(
    reply,
    429,
    'RATE_LIMITED',
    `AI 生成太频繁，约 ${Math.max(1, Math.ceil(retryAfter / 60))} 分钟后可再试`
  )
}

// 客户端断开（取消 / 关页）时中止上游请求，避免云端继续生成并计费
function abortOnDisconnect(reply: FastifyReply): AbortController {
  const controller = new AbortController()
  reply.raw.on('close', () => {
    if (!reply.raw.writableEnded) controller.abort()
  })
  return controller
}

function decodeDataUrl(dataUrl: string): { data: Buffer; mime: string } | null {
  const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64,(.*)$/s.exec(dataUrl)
  if (!match) return null
  const data = Buffer.from(match[2], 'base64')
  if (data.length === 0 || data.length > 4 * 1024 * 1024) return null
  const mime = match[1] === 'image/jpg' ? 'image/jpeg' : match[1]
  return { data, mime }
}

function respondResult(
  provider: AiProvider,
  result: AiGenerateResult,
  started: number
): Record<string, unknown> {
  return {
    ok: true,
    provider: provider.id,
    model: result.model,
    seed: result.seed,
    durationMs: Date.now() - started,
    images: result.images.map((image) => `data:${image.mime};base64,${image.data.toString('base64')}`)
  }
}

export function registerAiRoutes(app: FastifyInstance): void {
  app.get('/api/ai/status', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return

    const query = (request.query ?? {}) as { provider?: unknown; model?: unknown }
    const requestedRaw = typeof query.provider === 'string' ? query.provider.trim().toLowerCase() : ''
    const requestedModelRaw = typeof query.model === 'string' ? query.model.trim() : ''
    const userKeyProviders = userAiKeyProviderSet(payload.uid)
    const providers = listAiProviders(userKeyProviders)
    const defaultOption = providers.find((item) => item.default)
    let effectiveId = defaultOption?.id ?? 'mock'
    let notice = ''
    if (requestedRaw) {
      const requestedId = normalizeProviderId(requestedRaw)
      if (!providers.some((item) => item.id === requestedId)) {
        notice = `未知的 AI 服务商「${requestedRaw}」，已使用默认「${aiProviderLabel(effectiveId)}」`
      } else if (!isAiProviderConfigured(requestedId, userKeyProviders)) {
        notice = `服务端未配置「${aiProviderLabel(requestedId)}」，已使用默认「${aiProviderLabel(effectiveId)}」`
      } else {
        effectiveId = requestedId
      }
    }

    const models = aiModelOptions(effectiveId)
    let effectiveModel = ''
    let modelNotice = ''
    if (requestedModelRaw) {
      if (models.includes(requestedModelRaw)) effectiveModel = requestedModelRaw
      else modelNotice = `未知模型「${requestedModelRaw}」，已使用默认模型`
    }
    const userKey = getUserAiKey(payload.uid, effectiveId)
    const provider = getAiProvider(
      effectiveId,
      effectiveModel || undefined,
      userKey ? { apiKey: userKey } : undefined
    )
    const probe = provider.probe ? await provider.probe() : undefined
    const keySource =
      effectiveId === 'siliconflow' || effectiveId === 'ark'
        ? userKey
          ? 'user'
          : (effectiveId === 'ark' ? config.arkApiKey : config.aiApiKey)
            ? 'server'
            : 'none'
        : 'none'
    return {
      ok: true,
      enabled: true,
      provider: provider.id,
      requestedProvider: requestedRaw || undefined,
      label: provider.label,
      model: provider.model,
      models,
      keySource,
      capabilities: provider.capabilities,
      features: aiFeatures(provider),
      online: probe ? probe.online : null,
      detail: probe?.detail ?? '',
      notice: [notice, modelNotice].filter(Boolean).join('；') || undefined,
      providers,
      limits: { rateLimitPerHour: config.aiRateLimit, maxCount: 4, maxPrompt: 1000 },
      usage: aiUsage(payload.uid)
    }
  })

  app.post('/api/ai/generate', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const body = parseZod(aiGenerateSchema, request.body ?? {}, reply)
    if (!body) return

    const provider = resolveRequestedProvider(body.provider, body.model, payload.uid, reply)
    if (!provider) return
    if (!provider.capabilities.generate) {
      return sendError(reply, 501, 'AI_GENERATE_UNSUPPORTED', '当前 AI 服务不支持文生图')
    }

    if (!allowRequest(`ai:${payload.uid}`, config.aiRateLimit, AI_WINDOW_MS)) {
      return rateLimited(reply, payload.uid)
    }

    const started = Date.now()
    const controller = abortOnDisconnect(reply)
    try {
      const result = await provider.generate(
        {
          prompt: body.prompt,
          negative: body.negative ?? '',
          count: body.count ?? 4,
          size: body.size,
          seed: body.seed,
          aspect: body.aspect && body.aspect !== 'auto' ? body.aspect : undefined,
          transparent: body.transparent === true ? true : undefined
        },
        controller.signal
      )
      return respondResult(provider, result, started)
    } catch (error) {
      if (controller.signal.aborted) {
        request.log.info({ code: 'AI_CANCELLED' }, '客户端已断开，中止上游生成')
        // 连接已断开：告诉 Fastify 这次请求不再回复，避免挂起
        reply.hijack()
        return
      }
      if (error instanceof AiError) {
        request.log.warn({ code: error.code, status: error.status }, error.message)
        return sendError(reply, error.status, error.code, error.message)
      }
      request.log.error(error)
      return sendError(reply, 502, 'AI_FAILED', 'AI 生成失败，请稍后重试')
    }
  })

  app.post('/api/ai/edit', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const body = parseZod(aiEditSchema, request.body ?? {}, reply)
    if (!body) return

    const provider = resolveRequestedProvider(body.provider, body.model, payload.uid, reply)
    if (!provider) return
    if (!provider.edit || !provider.capabilities.edit) {
      return sendError(
        reply,
        501,
        'AI_EDIT_UNSUPPORTED',
        '当前 AI 服务不支持参考图编辑（可换一个服务商，或检查服务端配置）'
      )
    }
    const maxRefImages = aiFeatures(provider).maxRefImages
    if (body.images.length > maxRefImages) {
      return sendError(
        reply,
        400,
        'AI_EDIT_TOO_MANY_IMAGES',
        `当前 AI 服务最多支持 ${maxRefImages} 张参考图`
      )
    }
    const images = body.images.map(decodeDataUrl)
    if (images.some((image) => !image)) {
      return sendError(reply, 400, 'INVALID_INPUT', '参考图解码失败或超过 4MB，请换一张更小的图片')
    }

    if (!allowRequest(`ai:${payload.uid}`, config.aiRateLimit, AI_WINDOW_MS)) {
      return rateLimited(reply, payload.uid)
    }

    const started = Date.now()
    const controller = abortOnDisconnect(reply)
    try {
      const result = await provider.edit(
        {
          prompt: body.prompt,
          negative: body.negative ?? '',
          count: body.count ?? 1,
          size: body.size,
          seed: body.seed,
          aspect: body.aspect && body.aspect !== 'auto' ? body.aspect : undefined,
          transparent: body.transparent === true ? true : undefined,
          images: images as Array<{ data: Buffer; mime: string }>
        },
        controller.signal
      )
      return respondResult(provider, result, started)
    } catch (error) {
      if (controller.signal.aborted) {
        request.log.info({ code: 'AI_CANCELLED' }, '客户端已断开，中止上游改图')
        // 连接已断开：告诉 Fastify 这次请求不再回复，避免挂起
        reply.hijack()
        return
      }
      if (error instanceof AiError) {
        request.log.warn({ code: error.code, status: error.status }, error.message)
        return sendError(reply, error.status, error.code, error.message)
      }
      request.log.error(error)
      return sendError(reply, 502, 'AI_FAILED', 'AI 改图失败，请稍后重试')
    }
  })
}
