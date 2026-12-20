import type { FastifyInstance } from 'fastify'
import { db, type NotificationRow } from '../db.js'
import { requireUser } from '../auth.js'
import {
  getPost,
  notificationReadSchema,
  parseZod
} from '../helpers.js'

function unreadCount(userId: string): number {
  const row = db
    .prepare('SELECT COUNT(*) AS count FROM notifications WHERE user_id = ? AND read = 0')
    .get(userId) as { count: number }
  return Number(row.count)
}

export function registerNotificationRoutes(app: FastifyInstance): void {
  app.get('/api/notifications', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const query = request.query as { before?: string; limit?: string }
    const before = Number(query.before) || 0
    const limit = Math.min(Math.max(Number(query.limit) || 20, 1), 50)

    let sql = 'SELECT * FROM notifications WHERE user_id = ?'
    const params: (string | number)[] = [payload.uid]
    if (before > 0) {
      sql += ' AND created_at < ?'
      params.push(before)
    }
    sql += ' ORDER BY created_at DESC LIMIT ?'
    params.push(limit)

    const rows = db.prepare(sql).all(...params) as NotificationRow[]
    const titleCache = new Map<string, string>()
    const titleOf = (postId: string): string => {
      if (!postId) return ''
      if (!titleCache.has(postId)) titleCache.set(postId, getPost(postId)?.title ?? '')
      return titleCache.get(postId) ?? ''
    }

    const nextBefore =
      rows.length === limit ? Number(rows[rows.length - 1].created_at) : null

    return {
      ok: true,
      unread: unreadCount(payload.uid),
      nextBefore,
      items: rows.map((row) => ({
        id: row.id,
        type: row.type,
        actor: { id: row.actor_id, name: row.actor_name || '有人' },
        postId: row.post_id,
        postTitle: titleOf(row.post_id),
        commentId: row.comment_id,
        text: row.text,
        read: Number(row.read) === 1,
        createdAt: Number(row.created_at)
      }))
    }
  })

  app.get('/api/notifications/unread', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    return { ok: true, unread: unreadCount(payload.uid) }
  })

  app.post('/api/notifications/read', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const body = parseZod(notificationReadSchema, request.body ?? {}, reply)
    if (!body) return

    if (body.ids && body.ids.length > 0) {
      const placeholders = body.ids.map(() => '?').join(',')
      db.prepare(
        `UPDATE notifications SET read = 1 WHERE user_id = ? AND id IN (${placeholders})`
      ).run(payload.uid, ...body.ids)
    } else {
      db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ? AND read = 0').run(
        payload.uid
      )
    }
    return { ok: true, unread: unreadCount(payload.uid) }
  })
}
