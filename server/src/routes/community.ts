import { randomUUID } from 'node:crypto'
import {
  copyFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync
} from 'node:fs'
import path from 'node:path'
import type { Readable } from 'node:stream'
import type { FastifyInstance } from 'fastify'
import { zipSync, strToU8 } from 'fflate'
import { config } from '../config.js'
import {
  db,
  getBlob,
  getUser,
  getUserByUsername,
  transaction,
  type AssetRow,
  type CommentRow,
  type PostItemRow,
  type PostRow,
  type ReportRow,
  type UserRow
} from '../db.js'
import { requireUser } from '../auth.js'
import { broadcast } from '../events.js'
import {
  appealCreateSchema,
  commentCreateSchema,
  commentThreadIds,
  deletePostCompletely,
  getPost,
  getPostItems,
  isPostReviewEnabled,
  logAdmin,
  mimeForFormat,
  notifyUser,
  parseStringArray,
  parseZod,
  postCanView,
  postCreateSchema,
  postSummaries,
  postSummary,
  postUpdateSchema,
  reportCreateSchema,
  sendError
} from '../helpers.js'
import { allowRequest } from '../rateLimit.js'
import {
  HttpError,
  assertDiskSpace,
  atomicWriteFile,
  readStreamBuffer
} from '../storage.js'

export function registerCommunityRoutes(app: FastifyInstance): void {
  app.post('/api/posts', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const body = parseZod(postCreateSchema, request.body, reply)
    if (!body) return
    const user = getUser(payload.uid)
    if (!user) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
    if (!allowRequest(`post:${user.id}`, 20, 60 * 60 * 1000)) {
      return sendError(reply, 429, 'RATE_LIMITED', '发布太频繁，请稍后再试')
    }

    if (!body.collectionId && (!body.assetHashes || body.assetHashes.length === 0)) {
      return sendError(reply, 400, 'INVALID_INPUT', '选择合集或至少一张图片')
    }

    const rows = db
      .prepare(
        'SELECT * FROM assets WHERE user_id = ? AND deleted_at IS NULL ORDER BY created_at ASC'
      )
      .all(user.id) as AssetRow[]
    let selected: AssetRow[]
    if (body.assetHashes && body.assetHashes.length > 0) {
      const wanted = new Set(body.assetHashes)
      selected = rows.filter((row) => wanted.has(row.hash))
    } else {
      selected = rows.filter((row) =>
        parseStringArray(row.collection_ids).includes(body.collectionId ?? '')
      )
    }
    if (selected.length === 0) {
      return sendError(
        reply,
        400,
        'NO_ASSETS',
        body.assetHashes?.length ? '选中的图片不在云端库里' : '这个合集里没有可发布的图片'
      )
    }

    const postId = randomUUID()
    const now = Date.now()
    const postDir = path.join(config.postBlobDir, postId)
    try {
      assertDiskSpace(request.log)
    } catch (error) {
      if (error instanceof HttpError) {
        return sendError(reply, error.status, error.code, error.message)
      }
      throw error
    }
    mkdirSync(postDir, { recursive: true })

    const items: PostItemRow[] = []
    try {
      for (const row of selected) {
        const blob = getBlob(user.id, row.hash)
        if (!blob || !existsSync(blob.path)) continue
        const itemId = randomUUID()
        const format = row.format.toLowerCase()
        const blobPath = path.join(postDir, `${itemId}.${format}`)
        copyFileSync(blob.path, blobPath)
        items.push({
          id: itemId,
          post_id: postId,
          position: items.length,
          name: row.name,
          type: row.type === 'animated' ? 'animated' : 'static',
          format,
          width: Number(row.width) || 0,
          height: Number(row.height) || 0,
          hash: row.hash,
          blob_path: blobPath,
          created_at: now
        })
      }
    } catch (error) {
      rmSync(postDir, { recursive: true, force: true })
      throw error
    }

    if (items.length === 0) {
      rmSync(postDir, { recursive: true, force: true })
      return sendError(reply, 400, 'NO_FILES', '没有可用的图片文件')
    }

    const status = isPostReviewEnabled() ? 'pending' : 'published'
    try {
      transaction(() => {
        db.prepare(
          `INSERT INTO posts (
            id, user_id, title, description, tags, status, created_at, updated_at,
            like_count, favorite_count, comment_count
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0)`
        ).run(
          postId,
          user.id,
          body.title,
          body.description,
          JSON.stringify(body.tags),
          status,
          now,
          now
        )

        const insertItem = db.prepare(
          `INSERT INTO post_items (
            id, post_id, position, name, type, format, width, height, hash, blob_path, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        for (const item of items) {
          insertItem.run(
            item.id,
            postId,
            item.position,
            item.name,
            item.type,
            item.format,
            item.width,
            item.height,
            item.hash,
            item.blob_path,
            item.created_at
          )
        }
      })
    } catch (error) {
      rmSync(postDir, { recursive: true, force: true })
      throw error
    }

    const post = getPost(postId)
    if (!post) return sendError(reply, 500, 'POST_CREATE_FAILED', '发布失败')
    if (status === 'published') {
      broadcast('post', {
        id: postId,
        title: body.title,
        author: { id: user.id, displayName: user.display_name, avatar: user.avatar ?? '' },
        createdAt: now
      })
    }
    return { ok: true, post: postSummary(post, user.id) }
  })

  app.get('/api/feed', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const query = request.query as {
      q?: string
      tag?: string
      scope?: string
      before?: string
      offset?: string
      limit?: string
      sort?: string
    }
    const viewerId = payload.uid
    const q = String(query.q ?? '').trim().slice(0, 80)
    const tag = String(query.tag ?? '').trim().slice(0, 24)
    const scope = String(query.scope ?? '').toLowerCase()
    const before = Number(query.before) || 0
    const offset = Math.min(Math.max(Number(query.offset) || 0, 0), 1000)
    const limit = Math.min(Math.max(Number(query.limit) || 12, 1), 30)
    const sort = String(query.sort ?? '').toLowerCase()

    let sql = "SELECT * FROM posts WHERE status = 'published'"
    const params: (string | number)[] = []
    if (scope === 'following') {
      sql += ' AND user_id IN (SELECT following_id FROM user_follows WHERE follower_id = ?)'
      params.push(viewerId)
    }
    if (q) {
      sql +=
        " AND (title LIKE ? OR description LIKE ? OR tags LIKE ? OR user_id IN (SELECT id FROM users WHERE username LIKE ? OR display_name LIKE ?))"
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`)
    }
    if (tag) {
      sql += ' AND tags LIKE ?'
      params.push(`%"${tag}"%`)
    }
    if (before > 0) {
      sql += ' AND created_at < ?'
      params.push(before)
    }

    if (sort === 'popular') {
      // 热度 = (互动加权 + 1) / (小时龄 + 2)^0.6，直接在 SQLite 里排序分页，避免全表拉进 JS
      const now = Date.now()
      const pageRows = db
        .prepare(
          `${sql} ORDER BY (
             (like_count + favorite_count * 2 + comment_count * 3 + COALESCE(import_count, 0) * 4 + 1)
             / pow(
                 (CASE WHEN created_at > ? THEN 0 ELSE (? - created_at) / 3600000.0 END) + 2,
                 0.6
               )
           ) DESC, created_at DESC LIMIT ? OFFSET ?`
        )
        .all(...params, now, now, limit + 1, offset) as PostRow[]
      const hasMore = pageRows.length > limit
      const page = hasMore ? pageRows.slice(0, limit) : pageRows
      return {
        ok: true,
        items: postSummaries(page, viewerId),
        nextBefore: null,
        nextOffset: hasMore ? offset + page.length : null
      }
    }

    sql += ' ORDER BY created_at DESC LIMIT ?'
    params.push(limit)
    const rows = db.prepare(sql).all(...params) as PostRow[]
    const nextBefore =
      rows.length === limit ? Number(rows[rows.length - 1].created_at) : null
    return {
      ok: true,
      items: postSummaries(rows, viewerId),
      nextBefore,
      nextOffset: null
    }
  })

  app.get('/api/tags/popular', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const limit = Math.min(
      Math.max(Number((request.query as { limit?: string }).limit) || 16, 1),
      100
    )
    const rows = db
      .prepare(
        `SELECT je.value AS tag, COUNT(*) AS count
         FROM posts p, json_each(p.tags) je
         WHERE p.status = 'published' AND je.type = 'text'
         GROUP BY je.value
         ORDER BY count DESC, tag ASC
         LIMIT ?`
      )
      .all(limit) as { tag: string; count: number }[]
    return { ok: true, items: rows.map((row) => ({ tag: row.tag, count: Number(row.count) })) }
  })

  app.get('/api/posts/:id', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post || !postCanView(post, user)) {
      return sendError(reply, 404, 'POST_NOT_FOUND', '帖子不存在')
    }

    // 浏览量按用户去重：作者本人打开不计，同一用户重复打开只算一次
    if (post.user_id !== user.id) {
      const inserted = db
        .prepare('INSERT OR IGNORE INTO post_views (post_id, user_id, created_at) VALUES (?, ?, ?)')
        .run(post.id, user.id, Date.now())
      if (Number(inserted.changes) > 0) {
        db.prepare('UPDATE posts SET view_count = view_count + 1 WHERE id = ?').run(post.id)
        post.view_count = Number(post.view_count) + 1
      }
    }

    const items = getPostItems(post.id).map((item) => ({
      id: item.id,
      hash: item.hash,
      name: item.name,
      type: item.type,
      format: item.format,
      width: Number(item.width),
      height: Number(item.height),
      position: Number(item.position)
    }))
    let appeal: Record<string, unknown> | null = null
    if (post.user_id === user.id) {
      const row = db
        .prepare('SELECT * FROM appeals WHERE post_id = ? ORDER BY created_at DESC LIMIT 1')
        .get(post.id) as
        | {
            id: string
            reason: string
            status: string
            created_at: number
            resolved_at: number | null
          }
        | undefined
      if (row) {
        appeal = {
          id: row.id,
          reason: row.reason,
          status: row.status,
          createdAt: Number(row.created_at),
          resolvedAt: row.resolved_at ? Number(row.resolved_at) : null
        }
      }
    }
    return {
      ok: true,
      post: {
        ...postSummary(post, user.id),
        items,
        appeal
      }
    }
  })

  app.get('/api/posts/:id/cover', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post || !postCanView(post, user)) {
      return sendError(reply, 404, 'POST_NOT_FOUND', '帖子不存在')
    }
    const cachedCover = path.join(config.postBlobDir, post.id, 'cover.webp')
    if (existsSync(cachedCover)) {
      reply.header('Content-Type', 'image/webp')
      reply.header('Cache-Control', 'private, max-age=3600')
      return reply.send(createReadStream(cachedCover))
    }
    const item = getPostItems(post.id)[0]
    if (!item || !existsSync(item.blob_path)) {
      return sendError(reply, 404, 'COVER_NOT_FOUND', '封面不存在')
    }
    reply.header('Content-Type', mimeForFormat(item.format))
    reply.header('Cache-Control', 'private, max-age=3600')
    return reply.send(createReadStream(item.blob_path))
  })

  app.put('/api/posts/:id/cover', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post) return sendError(reply, 404, 'POST_NOT_FOUND', '帖子不存在')
    if (post.user_id !== user.id && user.role !== 'admin') {
      return sendError(reply, 403, 'FORBIDDEN', '只能修改自己的帖子封面')
    }
    const stream = request.body as Readable | undefined
    if (!stream || typeof (stream as Readable)[Symbol.asyncIterator] !== 'function') {
      return sendError(reply, 400, 'INVALID_COVER', '封面必须是 2MB 以内的 WebP')
    }
    let body: Buffer
    try {
      body = await readStreamBuffer(stream, 2 * 1024 * 1024)
    } catch (error) {
      if (error instanceof HttpError) {
        return sendError(reply, 400, 'INVALID_COVER', '封面必须是 2MB 以内的 WebP')
      }
      throw error
    }
    if (body.length < 12 || body.length > 2 * 1024 * 1024) {
      return sendError(reply, 400, 'INVALID_COVER', '封面必须是 2MB 以内的 WebP')
    }
    const isWebp =
      body.subarray(0, 4).toString('ascii') === 'RIFF' &&
      body.subarray(8, 12).toString('ascii') === 'WEBP'
    if (!isWebp) {
      return sendError(reply, 400, 'INVALID_COVER', '封面必须是 WebP')
    }

    atomicWriteFile(path.join(config.postBlobDir, post.id, 'cover.webp'), body)
    return { ok: true }
  })

  app.get('/api/posts/:id/items/:itemId', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
    const postId = String((request.params as { id?: string }).id ?? '')
    const itemId = String((request.params as { itemId?: string }).itemId ?? '')
    const post = getPost(postId)
    if (!post || !postCanView(post, user)) {
      return sendError(reply, 404, 'POST_NOT_FOUND', '帖子不存在')
    }
    const item = db
      .prepare('SELECT * FROM post_items WHERE id = ? AND post_id = ?')
      .get(itemId, postId) as PostItemRow | undefined
    if (!item || !existsSync(item.blob_path)) {
      return sendError(reply, 404, 'ITEM_NOT_FOUND', '图片不存在')
    }
    reply.header('Content-Type', mimeForFormat(item.format))
    reply.header('Cache-Control', 'private, max-age=86400, immutable')
    return reply.send(createReadStream(item.blob_path))
  })

  app.post('/api/posts/:id/like', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post || !postCanView(post, user)) {
      return sendError(reply, 404, 'POST_NOT_FOUND', '帖子不存在')
    }

    const existing = db
      .prepare('SELECT 1 FROM post_likes WHERE post_id = ? AND user_id = ?')
      .get(post.id, user.id)
    transaction(() => {
      if (existing) {
        db.prepare('DELETE FROM post_likes WHERE post_id = ? AND user_id = ?').run(
          post.id,
          user.id
        )
        db.prepare(
          "DELETE FROM notifications WHERE user_id = ? AND type = 'like' AND actor_id = ? AND post_id = ?"
        ).run(post.user_id, user.id, post.id)
      } else {
        db.prepare('INSERT INTO post_likes (post_id, user_id, created_at) VALUES (?, ?, ?)').run(
          post.id,
          user.id,
          Date.now()
        )
      }
      db.prepare(
        'UPDATE posts SET like_count = (SELECT COUNT(*) FROM post_likes WHERE post_id = posts.id) WHERE id = ?'
      ).run(post.id)
    })
    if (!existing) {
      notifyUser({
        userId: post.user_id,
        type: 'like',
        actorId: user.id,
        actorName: user.display_name,
        postId: post.id,
        text: `${user.display_name} 赞了你的帖子《${post.title}》`,
        dedupe: true
      })
    }
    const updated = db
      .prepare('SELECT like_count FROM posts WHERE id = ?')
      .get(post.id) as { like_count: number }
    return { ok: true, liked: !existing, likeCount: Number(updated.like_count) }
  })

  app.post('/api/posts/:id/favorite', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post || !postCanView(post, user)) {
      return sendError(reply, 404, 'POST_NOT_FOUND', '帖子不存在')
    }

    const existing = db
      .prepare('SELECT 1 FROM post_favorites WHERE post_id = ? AND user_id = ?')
      .get(post.id, user.id)
    transaction(() => {
      if (existing) {
        db.prepare('DELETE FROM post_favorites WHERE post_id = ? AND user_id = ?').run(
          post.id,
          user.id
        )
        db.prepare(
          "DELETE FROM notifications WHERE user_id = ? AND type = 'favorite' AND actor_id = ? AND post_id = ?"
        ).run(post.user_id, user.id, post.id)
      } else {
        db.prepare(
          'INSERT INTO post_favorites (post_id, user_id, created_at) VALUES (?, ?, ?)'
        ).run(post.id, user.id, Date.now())
      }
      db.prepare(
        'UPDATE posts SET favorite_count = (SELECT COUNT(*) FROM post_favorites WHERE post_id = posts.id) WHERE id = ?'
      ).run(post.id)
    })
    if (!existing) {
      notifyUser({
        userId: post.user_id,
        type: 'favorite',
        actorId: user.id,
        actorName: user.display_name,
        postId: post.id,
        text: `${user.display_name} 收藏了你的帖子《${post.title}》`,
        dedupe: true
      })
    }
    const updated = db
      .prepare('SELECT favorite_count FROM posts WHERE id = ?')
      .get(post.id) as { favorite_count: number }
    return {
      ok: true,
      favorited: !existing,
      favoriteCount: Number(updated.favorite_count)
    }
  })

  app.get('/api/posts/:id/comments', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post || !postCanView(post, user)) {
      return sendError(reply, 404, 'POST_NOT_FOUND', '帖子不存在')
    }

    const rows = db
      .prepare(
        `SELECT c.*, u.display_name, u.avatar,
           (SELECT COUNT(*) FROM comment_likes cl WHERE cl.comment_id = c.id) AS like_count,
           EXISTS (
             SELECT 1 FROM comment_likes cl WHERE cl.comment_id = c.id AND cl.user_id = ?
           ) AS liked
         FROM comments c
         LEFT JOIN users u ON u.id = c.user_id
         WHERE c.post_id = ? AND c.status = 'visible'
         ORDER BY c.created_at ASC`
      )
      .all(user.id, post.id) as (CommentRow & {
      display_name: string | null
      avatar: string | null
      like_count: number
      liked: number
    })[]
    const authorById = new Map(
      rows.map((row) => [row.id, row.display_name || row.author_name || '匿名用户'])
    )

    return {
      ok: true,
      items: rows.map((row) => ({
        id: row.id,
        content: row.content,
        createdAt: Number(row.created_at),
        parentId: row.parent_id ?? null,
        replyToName: row.parent_id ? (authorById.get(row.parent_id) ?? null) : null,
        likeCount: Number(row.like_count ?? 0),
        liked: Boolean(row.liked),
        author: {
          id: row.user_id,
          displayName: row.display_name || row.author_name || '匿名用户',
          avatar: row.avatar ?? ''
        }
      }))
    }
  })

  app.post('/api/posts/:id/comments', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
    if (!allowRequest(`comment:${user.id}`, 60, 10 * 60 * 1000)) {
      return sendError(reply, 429, 'RATE_LIMITED', '评论太频繁，请稍后再试')
    }
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post || !postCanView(post, user)) {
      return sendError(reply, 404, 'POST_NOT_FOUND', '帖子不存在')
    }
    const body = parseZod(commentCreateSchema, request.body, reply)
    if (!body) return

    const parentId = body.parentId ?? null
    let replyToName: string | null = null
    let parent: CommentRow | undefined
    if (parentId) {
      parent = db
        .prepare('SELECT * FROM comments WHERE id = ? AND post_id = ?')
        .get(parentId, post.id) as CommentRow | undefined
      if (!parent || parent.status !== 'visible') {
        return sendError(reply, 400, 'PARENT_NOT_FOUND', '回复的评论不存在或已删除')
      }
      const parentUser = getUser(parent.user_id)
      replyToName = parentUser?.display_name || parent.author_name || '匿名用户'
    }

    const id = randomUUID()
    const now = Date.now()
    transaction(() => {
      db.prepare(
        `INSERT INTO comments (id, post_id, user_id, author_name, content, status, parent_id, created_at)
         VALUES (?, ?, ?, ?, ?, 'visible', ?, ?)`
      ).run(id, post.id, user.id, user.display_name, body.content, parentId, now)
      db.prepare(
        'UPDATE posts SET comment_count = (SELECT COUNT(*) FROM comments WHERE post_id = posts.id AND status = \'visible\') WHERE id = ?'
      ).run(post.id)
    })

    const preview =
      body.content.length > 60 ? `${body.content.slice(0, 60)}…` : body.content
    if (parent && parent.user_id) {
      notifyUser({
        userId: parent.user_id,
        type: 'reply',
        actorId: user.id,
        actorName: user.display_name,
        postId: post.id,
        commentId: id,
        text: `${user.display_name} 回复了你在《${post.title}》下的评论：${preview}`
      })
      if (post.user_id !== user.id && post.user_id !== parent.user_id) {
        notifyUser({
          userId: post.user_id,
          type: 'comment',
          actorId: user.id,
          actorName: user.display_name,
          postId: post.id,
          commentId: id,
          text: `${user.display_name} 评论了你的帖子《${post.title}》：${preview}`
        })
      }
    } else if (post.user_id !== user.id) {
      notifyUser({
        userId: post.user_id,
        type: 'comment',
        actorId: user.id,
        actorName: user.display_name,
        postId: post.id,
        commentId: id,
        text: `${user.display_name} 评论了你的帖子《${post.title}》：${preview}`
      })
    }

    // @用户名 提及：跳过自己以及已经收到回复/评论通知的人，避免重复提醒
    const mentioned = new Set<string>()
    for (const match of body.content.matchAll(/@([a-zA-Z0-9_-]{3,32})/g)) {
      const username = match[1].toLowerCase()
      if (mentioned.has(username)) continue
      mentioned.add(username)
      const target = getUserByUsername(username)
      if (!target) continue
      if (target.id === user.id || target.id === post.user_id || target.id === parent?.user_id) {
        continue
      }
      notifyUser({
        userId: target.id,
        type: 'mention',
        actorId: user.id,
        actorName: user.display_name,
        postId: post.id,
        commentId: id,
        text: `${user.display_name} 在《${post.title}》的评论中提到了你：${preview}`
      })
    }

    return {
      ok: true,
      comment: {
        id,
        content: body.content,
        createdAt: now,
        parentId,
        replyToName,
        author: { id: user.id, displayName: user.display_name, avatar: user.avatar ?? '' }
      }
    }
  })

  app.post('/api/posts/:id/report', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
    if (!allowRequest(`report:${user.id}`, 30, 60 * 60 * 1000)) {
      return sendError(reply, 429, 'RATE_LIMITED', '举报太频繁，请稍后再试')
    }
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post || !postCanView(post, user)) {
      return sendError(reply, 404, 'POST_NOT_FOUND', '帖子不存在')
    }
    if (post.user_id === user.id) {
      return sendError(reply, 400, 'SELF_REPORT', '不能举报自己的帖子')
    }
    const body = parseZod(reportCreateSchema, request.body, reply)
    if (!body) return

    db.prepare(
      `INSERT INTO reports (
        id, target_type, target_id, reporter_id, reason, detail, status, created_at,
        resolved_at, resolved_by
      ) VALUES (?, 'post', ?, ?, ?, ?, 'open', ?, NULL, NULL)
      ON CONFLICT(target_type, target_id, reporter_id) DO UPDATE SET
        reason = excluded.reason,
        detail = excluded.detail,
        status = 'open',
        created_at = excluded.created_at,
        resolved_at = NULL,
        resolved_by = NULL`
    ).run(randomUUID(), post.id, user.id, body.reason, body.detail, Date.now())
    return { ok: true }
  })

  app.post('/api/comments/:id/report', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
    if (!allowRequest(`report:${user.id}`, 30, 60 * 60 * 1000)) {
      return sendError(reply, 429, 'RATE_LIMITED', '举报太频繁，请稍后再试')
    }
    const comment = db
      .prepare('SELECT * FROM comments WHERE id = ?')
      .get(String((request.params as { id?: string }).id ?? '')) as CommentRow | undefined
    if (!comment || comment.status !== 'visible') {
      return sendError(reply, 404, 'COMMENT_NOT_FOUND', '评论不存在')
    }
    const post = getPost(comment.post_id)
    if (!post || !postCanView(post, user)) {
      return sendError(reply, 404, 'POST_NOT_FOUND', '帖子不存在')
    }
    if (comment.user_id === user.id) {
      return sendError(reply, 400, 'SELF_REPORT', '不能举报自己的评论')
    }
    const body = parseZod(reportCreateSchema, request.body, reply)
    if (!body) return

    db.prepare(
      `INSERT INTO reports (
        id, target_type, target_id, reporter_id, reason, detail, status, created_at,
        resolved_at, resolved_by
      ) VALUES (?, 'comment', ?, ?, ?, ?, 'open', ?, NULL, NULL)
      ON CONFLICT(target_type, target_id, reporter_id) DO UPDATE SET
        reason = excluded.reason,
        detail = excluded.detail,
        status = 'open',
        created_at = excluded.created_at,
        resolved_at = NULL,
        resolved_by = NULL`
    ).run(randomUUID(), comment.id, user.id, body.reason, body.detail, Date.now())
    return { ok: true }
  })

  app.post('/api/comments/:id/like', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
    const comment = db
      .prepare('SELECT * FROM comments WHERE id = ?')
      .get(String((request.params as { id?: string }).id ?? '')) as CommentRow | undefined
    if (!comment || comment.status !== 'visible') {
      return sendError(reply, 404, 'COMMENT_NOT_FOUND', '评论不存在')
    }
    const post = getPost(comment.post_id)
    if (!post || !postCanView(post, user)) {
      return sendError(reply, 404, 'POST_NOT_FOUND', '帖子不存在')
    }

    const existing = db
      .prepare('SELECT 1 FROM comment_likes WHERE comment_id = ? AND user_id = ?')
      .get(comment.id, user.id)
    transaction(() => {
      if (existing) {
        db.prepare('DELETE FROM comment_likes WHERE comment_id = ? AND user_id = ?').run(
          comment.id,
          user.id
        )
        db.prepare(
          "DELETE FROM notifications WHERE user_id = ? AND type = 'comment_like' AND actor_id = ? AND comment_id = ?"
        ).run(comment.user_id, user.id, comment.id)
      } else {
        db.prepare(
          'INSERT INTO comment_likes (comment_id, user_id, created_at) VALUES (?, ?, ?)'
        ).run(comment.id, user.id, Date.now())
      }
    })
    if (!existing && comment.user_id && comment.user_id !== user.id) {
      notifyUser({
        userId: comment.user_id,
        type: 'comment_like',
        actorId: user.id,
        actorName: user.display_name,
        postId: post.id,
        commentId: comment.id,
        text: `${user.display_name} 赞了你在《${post.title}》下的评论`,
        dedupe: true
      })
    }
    const row = db
      .prepare('SELECT COUNT(*) AS count FROM comment_likes WHERE comment_id = ?')
      .get(comment.id) as { count: number }
    return { ok: true, liked: !existing, likeCount: Number(row.count) }
  })

  app.post('/api/posts/:id/appeal', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
    if (!allowRequest(`appeal:${user.id}`, 10, 60 * 60 * 1000)) {
      return sendError(reply, 429, 'RATE_LIMITED', '提交太频繁，请稍后再试')
    }
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post) return sendError(reply, 404, 'POST_NOT_FOUND', '帖子不存在')
    if (post.user_id !== user.id) {
      return sendError(reply, 403, 'FORBIDDEN', '只能申诉自己的帖子')
    }
    if (post.status !== 'hidden') {
      return sendError(reply, 400, 'APPEAL_NOT_ALLOWED', '只有被隐藏的帖子可以申诉')
    }
    const body = parseZod(appealCreateSchema, request.body, reply)
    if (!body) return

    const open = db
      .prepare("SELECT id FROM appeals WHERE post_id = ? AND status = 'open'")
      .get(post.id)
    if (open) {
      return sendError(reply, 409, 'APPEAL_PENDING', '这条帖子已有一条申诉正在处理中')
    }
    db.prepare(
      `INSERT INTO appeals (id, post_id, user_id, reason, status, created_at)
       VALUES (?, ?, ?, ?, 'open', ?)`
    ).run(randomUUID(), post.id, user.id, body.reason, Date.now())
    return { ok: true }
  })

  app.get('/api/my/posts', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const rows = db
      .prepare('SELECT * FROM posts WHERE user_id = ? ORDER BY created_at DESC')
      .all(payload.uid) as PostRow[]
    return { ok: true, items: postSummaries(rows, payload.uid) }
  })

  app.get('/api/my/favorites', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const rows = db
      .prepare(
        `SELECT p.* FROM post_favorites f
         JOIN posts p ON p.id = f.post_id
         WHERE f.user_id = ? AND p.status = 'published'
         ORDER BY f.created_at DESC LIMIT 200`
      )
      .all(payload.uid) as PostRow[]
    return { ok: true, items: postSummaries(rows, payload.uid) }
  })

  app.delete('/api/posts/:id', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post) return sendError(reply, 404, 'POST_NOT_FOUND', '帖子不存在')
    if (post.user_id !== user.id && user.role !== 'admin') {
      return sendError(reply, 403, 'FORBIDDEN', '只能删除自己的帖子')
    }

    if (user.role === 'admin' && post.user_id !== user.id) {
      logAdmin(user, 'post.delete', 'post', post.id, `删除帖子《${post.title}》`)
    }
    deletePostCompletely(post)
    return { ok: true }
  })

  app.get('/api/posts/:id/package', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post || !postCanView(post, user)) {
      return sendError(reply, 404, 'POST_NOT_FOUND', '帖子不存在')
    }

    if (post.user_id !== user.id) {
      db.prepare('UPDATE posts SET import_count = import_count + 1 WHERE id = ?').run(post.id)
      notifyUser({
        userId: post.user_id,
        type: 'import',
        actorId: user.id,
        actorName: user.display_name,
        postId: post.id,
        text: `${user.display_name} 导入了你的帖子《${post.title}》`,
        dedupe: true
      })
    }

    const items = getPostItems(post.id)
    const files: Record<string, Uint8Array> = {}
    const assets: Record<string, unknown>[] = []
    const groupAsCollection = items.length > 1

    for (const item of items) {
      if (!existsSync(item.blob_path)) continue
      const bytes = readFileSync(item.blob_path)
      const key = `images/${item.id}.${item.format}`
      files[key] = new Uint8Array(bytes)
      assets.push({
        id: item.id,
        hash: item.hash,
        name: item.name,
        type: item.type === 'animated' ? 'animated' : 'static',
        format: item.format,
        width: Number(item.width),
        height: Number(item.height),
        bytes: statSync(item.blob_path).size,
        createdAt: Number(post.created_at),
        updatedAt: Number(post.created_at),
        favorite: false,
        tags: parseStringArray(post.tags),
        note: '',
        collectionIds: groupAsCollection ? [post.id] : []
      })
    }

    if (assets.length === 0) {
      return sendError(reply, 404, 'NO_FILES', '帖子没有可用图片')
    }

    const manifest = {
      version: 1,
      exportedAt: Date.now(),
      assets,
      collections: groupAsCollection
        ? [
            {
              id: post.id,
              name: post.title.slice(0, 80) || '社区导入',
              createdAt: Number(post.created_at)
            }
          ]
        : []
    }
    files['manifest.json'] = strToU8(JSON.stringify(manifest))
    const zip = zipSync(files, { level: 6 })

    reply.header('Content-Type', 'application/zip')
    reply.header(
      'Content-Disposition',
      `attachment; filename="happyemoji-post-${post.id}.zip"`
    )
    return reply.send(Buffer.from(zip))
  })

  app.patch('/api/posts/:id', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post) return sendError(reply, 404, 'POST_NOT_FOUND', '帖子不存在')
    if (post.user_id !== user.id && user.role !== 'admin') {
      return sendError(reply, 403, 'FORBIDDEN', '只能编辑自己的帖子')
    }

    const body = parseZod(postUpdateSchema, request.body, reply)
    if (!body) return

    db.prepare(
      'UPDATE posts SET title = ?, description = ?, tags = ?, updated_at = ? WHERE id = ?'
    ).run(body.title, body.description, JSON.stringify(body.tags), Date.now(), post.id)

    if (user.role === 'admin' && post.user_id !== user.id) {
      logAdmin(user, 'post.edit', 'post', post.id, `编辑帖子《${body.title}》`)
    }
    return { ok: true }
  })

  function userSummary(user: UserRow, viewerId: string): Record<string, unknown> {
    const counts = db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM posts WHERE user_id = ? AND status = 'published') AS posts_count,
           (SELECT COUNT(*) FROM user_follows WHERE following_id = ?) AS followers_count,
           (SELECT COUNT(*) FROM user_follows WHERE follower_id = ?) AS following_count,
           EXISTS (
             SELECT 1 FROM user_follows WHERE follower_id = ? AND following_id = ?
           ) AS is_following`
      )
      .get(user.id, user.id, user.id, viewerId, user.id) as {
      posts_count: number
      followers_count: number
      following_count: number
      is_following: number
    }
    return {
      id: user.id,
      username: user.username,
      displayName: user.display_name,
      avatar: user.avatar ?? '',
      bio: user.bio ?? '',
      role: user.role,
      createdAt: Number(user.created_at),
      postsCount: Number(counts.posts_count),
      followersCount: Number(counts.followers_count),
      followingCount: Number(counts.following_count),
      following: Number(counts.is_following) === 1,
      isSelf: user.id === viewerId
    }
  }

  app.get('/api/users/search', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const viewer = getUser(payload.uid)
    if (!viewer) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
    const q = String((request.query as { q?: string }).q ?? '').trim().slice(0, 40)
    if (!q) return { ok: true, items: [] }
    const like = `%${q}%`
    const rows = db
      .prepare(
        `SELECT u.* FROM users u
         WHERE u.disabled = 0 AND (u.username LIKE ? OR u.display_name LIKE ?)
         ORDER BY CASE WHEN LOWER(u.username) = ? OR LOWER(u.display_name) = ? THEN 0 ELSE 1 END,
                  (SELECT COUNT(*) FROM user_follows f WHERE f.following_id = u.id) DESC,
                  u.created_at ASC
         LIMIT 20`
      )
      .all(like, like, q.toLowerCase(), q.toLowerCase()) as UserRow[]
    return { ok: true, items: rows.map((row) => userSummary(row, viewer.id)) }
  })

  app.get('/api/users/:id/connections', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const viewer = getUser(payload.uid)
    if (!viewer) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
    const target = getUser(String((request.params as { id?: string }).id ?? ''))
    if (!target) return sendError(reply, 404, 'USER_NOT_FOUND', '用户不存在')
    const query = request.query as { type?: string; limit?: string }
    const type = String(query.type ?? 'followers')
    if (type !== 'followers' && type !== 'following') {
      return sendError(reply, 400, 'INVALID_INPUT', 'type 只能是 followers 或 following')
    }
    const limit = Math.min(Math.max(Number(query.limit) || 50, 1), 100)
    const rows = (
      type === 'followers'
        ? db
            .prepare(
              `SELECT u.* FROM user_follows f
               JOIN users u ON u.id = f.follower_id
               WHERE f.following_id = ? AND u.disabled = 0
               ORDER BY f.created_at DESC LIMIT ?`
            )
            .all(target.id, limit)
        : db
            .prepare(
              `SELECT u.* FROM user_follows f
               JOIN users u ON u.id = f.following_id
               WHERE f.follower_id = ? AND u.disabled = 0
               ORDER BY f.created_at DESC LIMIT ?`
            )
            .all(target.id, limit)
    ) as UserRow[]
    return {
      ok: true,
      type,
      items: rows.map((row) => userSummary(row, viewer.id))
    }
  })

  app.post('/api/users/:id/follow', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const viewer = getUser(payload.uid)
    if (!viewer) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
    const target = getUser(String((request.params as { id?: string }).id ?? ''))
    if (!target || Number(target.disabled) === 1) {
      return sendError(reply, 404, 'USER_NOT_FOUND', '用户不存在')
    }
    if (target.id === viewer.id) {
      return sendError(reply, 400, 'CANNOT_FOLLOW_SELF', '不能关注自己')
    }
    const existing = db
      .prepare('SELECT 1 FROM user_follows WHERE follower_id = ? AND following_id = ?')
      .get(viewer.id, target.id)
    transaction(() => {
      if (existing) {
        db.prepare('DELETE FROM user_follows WHERE follower_id = ? AND following_id = ?').run(
          viewer.id,
          target.id
        )
        db.prepare(
          "DELETE FROM notifications WHERE user_id = ? AND type = 'follow' AND actor_id = ?"
        ).run(target.id, viewer.id)
      } else {
        db.prepare(
          'INSERT INTO user_follows (follower_id, following_id, created_at) VALUES (?, ?, ?)'
        ).run(viewer.id, target.id, Date.now())
      }
    })
    if (!existing) {
      notifyUser({
        userId: target.id,
        type: 'follow',
        actorId: viewer.id,
        actorName: viewer.display_name,
        text: `${viewer.display_name} 关注了你`,
        dedupe: true
      })
    }
    const followersCount = Number(
      (
        db
          .prepare('SELECT COUNT(*) AS count FROM user_follows WHERE following_id = ?')
          .get(target.id) as { count: number }
      ).count
    )
    return { ok: true, following: !existing, followersCount }
  })

  app.get('/api/users/:id', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const viewer = getUser(payload.uid)
    if (!viewer) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
    const target = getUser(String((request.params as { id?: string }).id ?? ''))
    if (!target) return sendError(reply, 404, 'USER_NOT_FOUND', '用户不存在')

    const query = request.query as { limit?: string; before?: string }
    const limit = Math.min(Math.max(Number(query.limit) || 30, 1), 60)
    const before = Number(query.before) || 0
    let postSql = "SELECT * FROM posts WHERE user_id = ? AND status = 'published'"
    const postParams: (string | number)[] = [target.id]
    if (before > 0) {
      postSql += ' AND created_at < ?'
      postParams.push(before)
    }
    postSql += ' ORDER BY created_at DESC LIMIT ?'
    postParams.push(limit + 1)
    const postRows = db.prepare(postSql).all(...postParams) as PostRow[]
    const hasMore = postRows.length > limit
    const pagePosts = hasMore ? postRows.slice(0, limit) : postRows
    const nextBefore = hasMore ? Number(pagePosts[pagePosts.length - 1].created_at) : null

    const stats = db
      .prepare(
        `SELECT COUNT(*) AS posts,
                COALESCE(SUM(like_count), 0) AS likes,
                COALESCE(SUM(favorite_count), 0) AS favorites,
                COALESCE(SUM(import_count), 0) AS imports
         FROM posts WHERE user_id = ? AND status = 'published'`
      )
      .get(target.id) as { posts: number; likes: number; favorites: number; imports: number }
    const summary = userSummary(target, viewer.id)

    return {
      ok: true,
      user: {
        id: target.id,
        username: target.username,
        displayName: target.display_name,
        avatar: target.avatar ?? '',
        bio: target.bio ?? '',
        role: target.role,
        createdAt: Number(target.created_at),
        following: Boolean(summary.following),
        followersCount: Number(summary.followersCount),
        followingCount: Number(summary.followingCount),
        isSelf: target.id === viewer.id,
        stats: {
          posts: Number(stats.posts),
          likes: Number(stats.likes),
          favorites: Number(stats.favorites),
          imports: Number(stats.imports)
        }
      },
      posts: postSummaries(pagePosts, viewer.id),
      nextBefore
    }
  })
}
