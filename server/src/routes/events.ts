import type { FastifyInstance } from 'fastify'
import { verifySession } from '../auth.js'
import { addSseClient, onlineCount, sendSse } from '../events.js'
import { sendError } from '../helpers.js'

export function registerEventRoutes(app: FastifyInstance): void {
  // SSE 实时事件：通知、新帖、其他设备的同步变更
  app.get('/api/events', async (request, reply) => {
    const query = request.query as { token?: string }
    const header = request.headers.authorization
    const token = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : String(query.token ?? '')
    if (!token) {
      return sendError(reply, 401, 'AUTH_REQUIRED', '需要登录')
    }
    const session = verifySession(token)
    if (!session.ok) {
      return sendError(reply, session.status, session.code, session.error)
    }

    reply.hijack()
    const res = reply.raw
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'Access-Control-Allow-Origin': '*'
    })
    res.write('retry: 3000\n\n')

    const remove = addSseClient(session.payload.uid, session.payload.did ?? '', res)
    sendSse(res, 'ready', { userId: session.payload.uid, online: onlineCount() })

    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n')
      } catch {
        // 连接关闭后由 close 事件清理
      }
    }, 25000)

    let closed = false
    const cleanup = (): void => {
      if (closed) return
      closed = true
      clearInterval(heartbeat)
      remove()
    }
    request.raw.on('close', cleanup)
    request.raw.on('error', cleanup)
  })
}
