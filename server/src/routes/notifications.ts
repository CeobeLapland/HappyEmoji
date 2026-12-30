import type { FastifyInstance } from 'fastify'
import { db, type NotificationRow } from '../db.js'
import { requireUser } from '../auth.js'
import {
  NOTIFICATION_GROUPS,
  getNotificationPrefs,
  getPost,
  notificationPrefsSchema,
  notificationReadSchema,
  parseZod,
  saveNotificationPrefs,
  sendError,
  type NotificationGroup
} from '../helpers.js'

type UnreadByGroup = { all: number } & Record<NotificationGroup, number>

function emptyUnreadByGroup(): UnreadByGroup {
  return { all: 0, comments: 0, likes: 0, follows: 0, system: 0 }
}

function unreadByGroup(userId: string): UnreadByGroup {
  const rows = db
    .prepare(
      'SELECT type, COUNT(*) AS count FROM notifications WHERE user_id = ? AND read = 0 GROUP BY type'
    )
    .all(userId) as { type: string; count: number }[]
  const result = emptyUnreadByGroup()
  for (const row of rows) {
    const count = Number(row.count)
    result.all += count
    for (const group of Object.keys(NOTIFICATION_GROUPS) as NotificationGroup[]) {
      if ((NOTIFICATION_GROUPS[group] as readonly string[]).includes(row.type)) {
        result[group] += count
      }
    }
  }
  return result
}

function unreadCount(userId: string): number {
  return unreadByGroup(userId).all
}

export function registerNotificationRoutes(app: FastifyInstance): void {
  app.get('/api/notifications', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const query = request.query as {
      before?: string
      limit?: string
      group?: string
      unread?: string
    }
    const before = Number(query.before) || 0
    const limit = Math.min(Math.max(Number(query.limit) || 20, 1), 50)
    const group = String(query.group ?? '').trim()
    const unreadOnly = query.unread === '1' || query.unread === 'true'

    let sql = 'SELECT * FROM notifications WHERE user_id = ?'
    const params: (string | number)[] = [payload.uid]
    if (group) {
      if (!(group in NOTIFICATION_GROUPS)) {
        return sendError(reply, 400, 'INVALID_INPUT', 'group 只能是 comments / likes / follows / system')
      }
      const types = NOTIFICATION_GROUPS[group as NotificationGroup]
      sql += ` AND type IN (${types.map(() => '?').join(',')})`
      params.push(...types)
    }
    if (unreadOnly) {
      sql += ' AND read = 0'
    }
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

    const actorIds = Array.from(new Set(rows.map((row) => row.actor_id).filter(Boolean)))
    const actorAvatars = new Map<string, string>()
    if (actorIds.length > 0) {
      const avatarRows = db
        .prepare(
          `SELECT id, avatar FROM users WHERE id IN (${actorIds.map(() => '?').join(',')})`
        )
        .all(...actorIds) as { id: string; avatar: string }[]
      for (const row of avatarRows) actorAvatars.set(row.id, row.avatar ?? '')
    }

    const nextBefore =
      rows.length === limit ? Number(rows[rows.length - 1].created_at) : null
    const counts = unreadByGroup(payload.uid)

    return {
      ok: true,
      unread: counts.all,
      unreadByGroup: counts,
      nextBefore,
      items: rows.map((row) => ({
        id: row.id,
        type: row.type,
        actor: {
          id: row.actor_id,
          name: row.actor_name || '有人',
          avatar: actorAvatars.get(row.actor_id) ?? ''
        },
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
    const counts = unreadByGroup(payload.uid)
    return { ok: true, unread: counts.all, unreadByGroup: counts }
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
    } else if (body.group) {
      const types = NOTIFICATION_GROUPS[body.group]
      db.prepare(
        `UPDATE notifications SET read = 1
         WHERE user_id = ? AND read = 0 AND type IN (${types.map(() => '?').join(',')})`
      ).run(payload.uid, ...types)
    } else {
      db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ? AND read = 0').run(
        payload.uid
      )
    }
    const counts = unreadByGroup(payload.uid)
    return { ok: true, unread: counts.all, unreadByGroup: counts }
  })

  app.get('/api/notifications/prefs', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    return { ok: true, prefs: getNotificationPrefs(payload.uid) }
  })

  app.post('/api/notifications/prefs', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const body = parseZod(notificationPrefsSchema, request.body ?? {}, reply)
    if (!body) return
    return { ok: true, prefs: saveNotificationPrefs(payload.uid, body) }
  })
}
