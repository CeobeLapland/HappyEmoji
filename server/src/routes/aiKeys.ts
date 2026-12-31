import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requireUser } from '../auth.js'
import {
  USER_AI_KEY_PROVIDERS,
  deleteUserAiKey,
  isUserAiKeyProvider,
  listUserAiKeys,
  saveUserAiKey
} from '../userAiKeys.js'
import { parseZod, sendError } from '../helpers.js'

const aiKeySchema = z.object({
  apiKey: z
    .string()
    .trim()
    .min(8, 'API Key 太短了（至少 8 位）')
    .max(300, 'API Key 太长了（最多 300 位）')
    .regex(/^[\x21-\x7e]+$/, 'API Key 只能包含可见 ASCII 字符，不能有空格或换行')
})

// 用户自带 AI API Key：查看（只给尾号）、保存 / 覆盖、清除；目前只支持火山方舟与硅基流动
export function registerAiKeyRoutes(app: FastifyInstance): void {
  app.get('/api/ai/keys', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    return {
      ok: true,
      supported: [...USER_AI_KEY_PROVIDERS],
      keys: listUserAiKeys(payload.uid)
    }
  })

  app.put('/api/ai/keys/:provider', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const provider = String((request.params as { provider?: string }).provider ?? '')
      .trim()
      .toLowerCase()
    if (!isUserAiKeyProvider(provider)) {
      return sendError(
        reply,
        400,
        'AI_PROVIDER_UNSUPPORTED',
        '这个服务商不支持填写 API Key（目前只支持火山方舟和硅基流动）'
      )
    }
    const body = parseZod(aiKeySchema, request.body ?? {}, reply)
    if (!body) return
    return { ok: true, key: saveUserAiKey(payload.uid, provider, body.apiKey) }
  })

  app.delete('/api/ai/keys/:provider', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const provider = String((request.params as { provider?: string }).provider ?? '')
      .trim()
      .toLowerCase()
    if (!isUserAiKeyProvider(provider)) {
      return sendError(reply, 400, 'AI_PROVIDER_UNSUPPORTED', '不支持删除这个服务商的 API Key')
    }
    return { ok: true, removed: deleteUserAiKey(payload.uid, provider) }
  })
}
