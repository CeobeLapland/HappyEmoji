import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify'
import cors from '@fastify/cors'
import { config } from './config.js'
import { publishDueScheduledPosts } from './helpers.js'
import { openApiSpec, renderDocsHtml } from './openapi.js'
import { registerAuthRoutes } from './routes/auth.js'
import { registerSyncRoutes } from './routes/sync.js'
import { registerCommunityRoutes } from './routes/community.js'
import { registerWikiRoutes } from './routes/wiki.js'
import { registerNotificationRoutes } from './routes/notifications.js'
import { registerAiRoutes } from './routes/ai.js'
import { registerAiKeyRoutes } from './routes/aiKeys.js'
import { registerAiCardRoutes } from './routes/aiCards.js'
import { registerAdminRoutes } from './routes/admin.js'
import { registerShareRoutes } from './routes/share.js'
import { registerEventRoutes } from './routes/events.js'
import { registerWebRoutes } from './static.js'

export async function buildApp(
  options: { logger?: boolean } = {}
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? true,
    bodyLimit: config.maxJsonBytes,
    // 部署在 nginx 后时按 X-Forwarded-For 取真实 IP（限流与匿名评论用）
    trustProxy: true
  })

  await app.register(cors, {
    origin: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
  })

  // 原始字节请求体不整包缓冲进内存：交给路由流式处理（blob 上传 / 帖子封面），由路由自己按上限读取
  app.addContentTypeParser('application/octet-stream', (_request, payload, done) => {
    done(null, payload)
  })

  app.get('/api/health', async () => ({
    ok: true,
    app: 'HappyEmoji',
    version: 2,
    uptimeSeconds: Math.floor(process.uptime())
  }))
  app.get('/api/openapi.json', async () => openApiSpec)
  app.get('/docs', async (_request, reply) => {
    reply.header('Content-Type', 'text/html; charset=utf-8')
    return reply.send(renderDocsHtml())
  })

  registerAuthRoutes(app)
  registerSyncRoutes(app)
  registerCommunityRoutes(app)
  registerWikiRoutes(app)
  registerNotificationRoutes(app)
  registerAiRoutes(app)
  registerAiKeyRoutes(app)
  registerAiCardRoutes(app)
  registerAdminRoutes(app)
  registerShareRoutes(app)
  registerEventRoutes(app)
  // 同源托管网页端（放最后，/api、/docs、/share 等已注册路由优先匹配）
  registerWebRoutes(app)

  // 定时发布调度：启动即检查一次，之后按间隔轮询；unref 避免阻止进程退出
  const runScheduler = (): void => {
    try {
      publishDueScheduledPosts()
    } catch (error) {
      app.log.error(error, 'scheduled publish failed')
    }
  }
  runScheduler()
  const schedulerTimer = setInterval(runScheduler, Math.max(200, config.schedulerIntervalMs))
  schedulerTimer.unref?.()
  app.addHook('onClose', async () => {
    clearInterval(schedulerTimer)
  })

  app.setNotFoundHandler((request, reply) => {
    const pathname = (request.raw.url ?? '/').split('?')[0]
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      reply.code(404).send({ ok: false, code: 'NOT_FOUND', error: '接口不存在' })
      return
    }
    reply.code(404).send({ ok: false, code: 'NOT_FOUND', error: '资源不存在' })
  })

  app.setErrorHandler((error, request, reply) => {
    const rawStatus =
      typeof error === 'object' && error && 'statusCode' in error
        ? Number((error as { statusCode?: number }).statusCode)
        : 500
    const status = rawStatus >= 400 ? rawStatus : 500
    const message = error instanceof Error ? error.message : '请求失败'
    if (status >= 500) request.log.error(error)
    reply.code(status).send({
      ok: false,
      code: status >= 500 ? 'INTERNAL_ERROR' : status === 413 ? 'PAYLOAD_TOO_LARGE' : 'REQUEST_ERROR',
      error: status >= 500 ? '服务器错误，请稍后重试' : message
    })
  })

  return app
}

export type { FastifyRequest, FastifyReply }
