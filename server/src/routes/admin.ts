import type { FastifyInstance } from 'fastify'
import {
  db,
  getUser,
  transaction,
  type AdminLogRow,
  type CommentRow,
  type PostRow,
  type ReportRow,
  type UserRow
} from '../db.js'
import { hashPassword } from '../auth.js'
import { broadcast } from '../events.js'
import {
  adminOfficialSchema,
  adminPasswordSchema,
  adminPinSchema,
  adminPostBatchSchema,
  adminQuotaSchema,
  adminRoleSchema,
  adminSettingsSchema,
  adminStatusSchema,
  appealResolveSchema,
  commentThreadIds,
  deletePostRows,
  getAdminSettings,
  getPost,
  logAdmin,
  notifyFollowersOfNewPost,
  notifyUser,
  parseZod,
  postStatusSchema,
  postSummaries,
  removePostBlobs,
  reportResolveSchema,
  reportTargetInfo,
  requireAdmin,
  resolveAuthorId,
  sendError,
  setSetting
} from '../helpers.js'
import { diskStatus, formatBytes } from '../storage.js'

export function registerAdminRoutes(app: FastifyInstance): void {
  app.get('/api/admin/posts', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return
    const query = request.query as {
      q?: string
      tag?: string
      status?: string
      before?: string
      limit?: string
      author?: string
      from?: string
      to?: string
      series?: string
    }
    const q = String(query.q ?? '').trim().slice(0, 80)
    const tag = String(query.tag ?? '').trim().slice(0, 24)
    const status = String(query.status ?? '').trim()
    const before = Number(query.before) || 0
    const limit = Math.min(Math.max(Number(query.limit) || 20, 1), 30)
    const author = String(query.author ?? '').trim().slice(0, 64)
    const from = Number(query.from) || 0
    const to = Number(query.to) || 0
    const series = String(query.series ?? '').trim().slice(0, 24)

    let sql = 'SELECT * FROM posts WHERE 1 = 1'
    const params: (string | number)[] = []
    if (status === 'published' || status === 'pending' || status === 'hidden') {
      sql += ' AND status = ?'
      params.push(status)
    } else {
      // 草稿与定时帖子只属于作者个人，不进入管理端列表
      sql += " AND status NOT IN ('draft', 'scheduled')"
    }
    if (author) {
      const authorId = resolveAuthorId(author)
      if (authorId) {
        sql += ' AND user_id = ?'
        params.push(authorId)
      } else {
        sql += ' AND 1 = 0'
      }
    }
    if (from > 0) {
      sql += ' AND created_at >= ?'
      params.push(from)
    }
    if (to > 0) {
      sql += ' AND created_at <= ?'
      params.push(to)
    }
    if (series) {
      sql += ' AND series = ?'
      params.push(series)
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
    sql += ' ORDER BY created_at DESC LIMIT ?'
    params.push(limit)

    const rows = db.prepare(sql).all(...params) as PostRow[]
    const nextBefore =
      rows.length === limit ? Number(rows[rows.length - 1].created_at) : null
    return {
      ok: true,
      items: postSummaries(rows, admin.id),
      nextBefore
    }
  })

  app.post('/api/admin/posts/batch', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return
    const body = parseZod(adminPostBatchSchema, request.body, reply)
    if (!body) return
    const ids = Array.from(new Set(body.ids))
    const posts = ids
      .map((id) => getPost(id))
      .filter((post): post is PostRow => Boolean(post))
    const notFound = ids.length - posts.length
    if (posts.length === 0) {
      return { ok: true, action: body.action, updated: 0, deleted: 0, notFound }
    }

    if (body.action === 'delete') {
      transaction(() => {
        for (const post of posts) deletePostRows(post)
      })
      for (const post of posts) removePostBlobs(post.id)
      logAdmin(
        admin,
        'post.batch_delete',
        'post',
        posts
          .slice(0, 10)
          .map((post) => post.id)
          .join(','),
        `批量删除 ${posts.length} 条帖子：${posts
          .slice(0, 5)
          .map((post) => `《${post.title}》`)
          .join('、')}${posts.length > 5 ? ' 等' : ''}`
      )
      return { ok: true, action: 'delete', updated: 0, deleted: posts.length, notFound }
    }

    const now = Date.now()
    const newlyPublished =
      body.action === 'published'
        ? posts.filter((post) => post.status !== 'published').map((post) => post.id)
        : []
    transaction(() => {
      const update = db.prepare('UPDATE posts SET status = ?, updated_at = ? WHERE id = ?')
      for (const post of posts) update.run(body.action, now, post.id)
    })
    logAdmin(
      admin,
      'post.batch_status',
      'post',
      posts
        .slice(0, 10)
        .map((post) => post.id)
        .join(','),
      `批量将 ${posts.length} 条帖子设为 ${body.action}`
    )
    if (body.action === 'published') {
      broadcast('post', { count: posts.length, ids: posts.map((post) => post.id) })
      for (const id of newlyPublished) {
        const fresh = getPost(id)
        if (fresh) notifyFollowersOfNewPost(fresh)
      }
    }
    return { ok: true, action: body.action, updated: posts.length, deleted: 0, notFound }
  })

  app.post('/api/admin/posts/:id/pin', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return
    const body = parseZod(adminPinSchema, request.body, reply)
    if (!body) return
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post) return sendError(reply, 404, 'POST_NOT_FOUND', '帖子不存在')
    db.prepare('UPDATE posts SET pinned = ?, pinned_at = ? WHERE id = ?').run(
      body.pinned ? 1 : 0,
      body.pinned ? Date.now() : null,
      post.id
    )
    logAdmin(
      admin,
      body.pinned ? 'post.pin' : 'post.unpin',
      'post',
      post.id,
      `${body.pinned ? '置顶' : '取消置顶'}《${post.title}》`
    )
    return { ok: true, pinned: body.pinned }
  })

  app.post('/api/admin/posts/:id/status', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return
    const body = parseZod(postStatusSchema, request.body, reply)
    if (!body) return
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post) return sendError(reply, 404, 'POST_NOT_FOUND', '帖子不存在')

    db.prepare('UPDATE posts SET status = ?, updated_at = ? WHERE id = ?').run(
      body.status,
      Date.now(),
      post.id
    )
    logAdmin(admin, 'post.status', 'post', post.id, `《${post.title}》→ ${body.status}`)
    if (body.status === 'published') {
      const author = getUser(post.user_id)
      broadcast('post', {
        id: post.id,
        title: post.title,
        author: {
          id: post.user_id,
          displayName: author?.display_name ?? '匿名用户',
          avatar: author?.avatar ?? ''
        },
        createdAt: Number(post.created_at)
      })
      if (post.status !== 'published') {
        const fresh = getPost(post.id)
        if (fresh) notifyFollowersOfNewPost(fresh)
      }
    }
    return { ok: true, status: body.status }
  })

  app.delete('/api/admin/comments/:id', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return
    const commentId = String((request.params as { id?: string }).id ?? '')
    const comment = db
      .prepare('SELECT * FROM comments WHERE id = ?')
      .get(commentId) as CommentRow | undefined
    if (!comment) return sendError(reply, 404, 'COMMENT_NOT_FOUND', '评论不存在')

    const ids = commentThreadIds(comment.id)
    const placeholders = ids.map(() => '?').join(',')
    let commentCount = 0
    transaction(() => {
      const visible = db
        .prepare(
          `SELECT COUNT(*) AS count FROM comments WHERE id IN (${placeholders}) AND status = 'visible'`
        )
        .get(...ids) as { count: number }
      const removeLikes = db.prepare('DELETE FROM comment_likes WHERE comment_id = ?')
      for (const id of ids) removeLikes.run(id)
      const remove = db.prepare('DELETE FROM comments WHERE id = ?')
      for (const id of ids) remove.run(id)
      db.prepare(
        'UPDATE posts SET comment_count = MAX(comment_count - ?, 0) WHERE id = ?'
      ).run(Number(visible?.count ?? 0), comment.post_id)
      const row = db
        .prepare('SELECT comment_count FROM posts WHERE id = ?')
        .get(comment.post_id) as { comment_count: number } | undefined
      commentCount = Number(row?.comment_count ?? 0)
    })
    logAdmin(
      admin,
      'comment.delete',
      'comment',
      comment.id,
      `删除评论：${comment.content.slice(0, 60)}`
    )
    return { ok: true, commentCount }
  })

  app.get('/api/admin/settings', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return
    return { ok: true, ...getAdminSettings() }
  })

  app.post('/api/admin/settings', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return
    const body = parseZod(adminSettingsSchema, request.body, reply)
    if (!body) return
    const changes: string[] = []
    if (body.postReview !== undefined) {
      setSetting('post_review', body.postReview ? '1' : '0')
      changes.push(body.postReview ? '开启先审后发' : '关闭先审后发')
    }
    if (body.registrationOpen !== undefined) {
      setSetting('registration_open', body.registrationOpen ? '1' : '0')
      changes.push(body.registrationOpen ? '开放注册' : '关闭注册')
    }
    if (body.registrationInvite !== undefined) {
      const invite = body.registrationInvite.trim()
      setSetting('registration_invite', invite)
      changes.push(invite ? '设置注册邀请码' : '清空注册邀请码')
    }
    if (body.registrationLimit !== undefined) {
      setSetting('registration_limit', String(body.registrationLimit))
      changes.push(`注册人数上限 → ${body.registrationLimit || '不限'}`)
    }
    if (body.newUserQuotaBytes !== undefined) {
      setSetting('new_user_quota_bytes', String(body.newUserQuotaBytes))
      changes.push(
        `新用户配额 → ${body.newUserQuotaBytes > 0 ? formatBytes(body.newUserQuotaBytes) : '默认'}`
      )
    }
    if (changes.length === 0) {
      return sendError(reply, 400, 'INVALID_INPUT', '没有需要修改的设置')
    }
    logAdmin(admin, 'settings.update', 'settings', 'app_settings', changes.join('；'))
    return { ok: true, ...getAdminSettings() }
  })

  app.get('/api/admin/stats', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return
    const count = (sql: string): number =>
      Number((db.prepare(sql).get() as { count: number }).count)
    const blobRow = db
      .prepare('SELECT COUNT(*) AS count, COALESCE(SUM(size), 0) AS bytes FROM blobs')
      .get() as { count: number; bytes: number }
    const disk = diskStatus()
    const memory = process.memoryUsage()

    return {
      ok: true,
      users: count('SELECT COUNT(*) AS count FROM users'),
      disabledUsers: count('SELECT COUNT(*) AS count FROM users WHERE disabled = 1'),
      assets: count('SELECT COUNT(*) AS count FROM assets WHERE deleted_at IS NULL'),
      posts: count('SELECT COUNT(*) AS count FROM posts'),
      pendingPosts: count("SELECT COUNT(*) AS count FROM posts WHERE status = 'pending'"),
      hiddenPosts: count("SELECT COUNT(*) AS count FROM posts WHERE status = 'hidden'"),
      scheduledPosts: count("SELECT COUNT(*) AS count FROM posts WHERE status = 'scheduled'"),
      officialUsers: count('SELECT COUNT(*) AS count FROM users WHERE official = 1'),
      comments: count("SELECT COUNT(*) AS count FROM comments WHERE status = 'visible'"),
      reports: count("SELECT COUNT(*) AS count FROM reports WHERE status = 'open'"),
      postItems: count('SELECT COUNT(*) AS count FROM post_items'),
      blobCount: Number(blobRow.count),
      blobBytes: Number(blobRow.bytes),
      diskFreeBytes: disk.freeBytes,
      diskTotalBytes: disk.totalBytes,
      storageWarning: disk.warning,
      storageCritical: disk.critical,
      processRssBytes: memory.rss,
      processHeapUsedBytes: memory.heapUsed,
      uptimeSeconds: Math.floor(process.uptime())
    }
  })

  app.get('/api/admin/reports', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return
    const query = request.query as { status?: string; limit?: string; offset?: string }
    const status = ['open', 'resolved', 'all'].includes(String(query.status ?? ''))
      ? String(query.status)
      : 'open'
    const limit = Math.min(Math.max(Number(query.limit) || 20, 1), 50)
    const offset = Math.min(Math.max(Number(query.offset) || 0, 0), 1000)

    let sql = 'SELECT * FROM reports'
    const params: (string | number)[] = []
    if (status !== 'all') {
      sql += ' WHERE status = ?'
      params.push(status)
    }
    sql += ' ORDER BY created_at ASC LIMIT ? OFFSET ?'
    params.push(limit, offset)

    const rows = db.prepare(sql).all(...params) as ReportRow[]
    const items = rows.map((row) => {
      const reporter = getUser(row.reporter_id)
      return {
        id: row.id,
        targetType: row.target_type,
        targetId: row.target_id,
        reason: row.reason,
        detail: row.detail,
        status: row.status,
        createdAt: Number(row.created_at),
        resolvedAt: row.resolved_at ? Number(row.resolved_at) : null,
        reporter: {
          id: row.reporter_id,
          displayName: reporter?.display_name ?? '匿名用户'
        },
        target: reportTargetInfo(row)
      }
    })
    const nextOffset = rows.length === limit ? offset + rows.length : null
    return { ok: true, items, nextOffset }
  })

  app.post('/api/admin/reports/:id/resolve', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return
    const body = parseZod(reportResolveSchema, request.body, reply)
    if (!body) return
    const report = db
      .prepare('SELECT * FROM reports WHERE id = ?')
      .get(String((request.params as { id?: string }).id ?? '')) as ReportRow | undefined
    if (!report) return sendError(reply, 404, 'REPORT_NOT_FOUND', '举报不存在')
    if (report.status !== 'open') return { ok: true }

    const now = Date.now()
    const resolved: ReportRow[] = []
    transaction(() => {
      if (body.action === 'hide') {
        resolved.push(
          ...(db
            .prepare(
              "SELECT * FROM reports WHERE target_type = ? AND target_id = ? AND status = 'open'"
            )
            .all(report.target_type, report.target_id) as ReportRow[])
        )
        if (report.target_type === 'post') {
          db.prepare('UPDATE posts SET status = ?, updated_at = ? WHERE id = ?').run(
            'hidden',
            now,
            report.target_id
          )
        } else {
          const comment = db
            .prepare('SELECT * FROM comments WHERE id = ?')
            .get(report.target_id) as CommentRow | undefined
          if (comment && comment.status === 'visible') {
            const ids = commentThreadIds(comment.id, true)
            const hide = db.prepare("UPDATE comments SET status = 'hidden' WHERE id = ?")
            for (const id of ids) hide.run(id)
            db.prepare(
              'UPDATE posts SET comment_count = MAX(comment_count - ?, 0) WHERE id = ?'
            ).run(ids.length, comment.post_id)
          }
        }
        db.prepare(
          `UPDATE reports SET status = 'resolved', resolved_at = ?, resolved_by = ?
           WHERE target_type = ? AND target_id = ? AND status = 'open'`
        ).run(now, admin.id, report.target_type, report.target_id)
      } else {
        resolved.push(report)
        db.prepare(
          `UPDATE reports SET status = 'resolved', resolved_at = ?, resolved_by = ?
           WHERE id = ? AND status = 'open'`
        ).run(now, admin.id, report.id)
      }
    })

    logAdmin(
      admin,
      'report.resolve',
      report.target_type,
      report.target_id,
      body.action === 'hide' ? '举报成立并隐藏内容' : '举报驳回'
    )

    for (const item of resolved) {
      let postId = item.target_type === 'post' ? item.target_id : ''
      if (item.target_type === 'comment') {
        const comment = db
          .prepare('SELECT post_id FROM comments WHERE id = ?')
          .get(item.target_id) as { post_id: string } | undefined
        postId = comment?.post_id ?? ''
      }
      const title = getPost(postId)?.title ?? '帖子'
      notifyUser({
        userId: item.reporter_id,
        type: 'report_result',
        actorId: admin.id,
        actorName: admin.display_name,
        postId,
        text:
          body.action === 'hide'
            ? `你对《${title}》的举报已处理：内容已隐藏`
            : `你对《${title}》的举报已核实，暂未发现违规`,
        allowSelf: true
      })
    }

    return { ok: true }
  })

  app.get('/api/admin/users', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return
    const query = request.query as { q?: string; limit?: string; offset?: string }
    const q = String(query.q ?? '').trim().slice(0, 60)
    const limit = Math.min(Math.max(Number(query.limit) || 20, 1), 50)
    const offset = Math.min(Math.max(Number(query.offset) || 0, 0), 1000)

    let sql = `SELECT u.*,
        (SELECT COUNT(*) FROM assets a WHERE a.user_id = u.id AND a.deleted_at IS NULL) AS asset_count,
        (SELECT COUNT(*) FROM posts p WHERE p.user_id = u.id) AS post_count,
        (SELECT MAX(last_seen_at) FROM devices d WHERE d.user_id = u.id) AS last_seen_at,
        (SELECT COALESCE(SUM(size), 0) FROM blobs b WHERE b.user_id = u.id) AS blob_bytes
      FROM users u`
    const params: (string | number)[] = []
    let whereSql = ''
    if (q) {
      whereSql = ' WHERE u.username LIKE ? OR u.display_name LIKE ?'
      params.push(`%${q}%`, `%${q}%`)
    }
    sql += `${whereSql} ORDER BY u.created_at DESC LIMIT ? OFFSET ?`
    params.push(limit, offset)

    const rows = db.prepare(sql).all(...params) as (UserRow & {
      asset_count: number
      post_count: number
      last_seen_at: number | null
      blob_bytes: number
    })[]
    const total = q
      ? Number(
          (
            db
              .prepare(
                `SELECT COUNT(*) AS count FROM users u
                 WHERE u.username LIKE ? OR u.display_name LIKE ?`
              )
              .get(`%${q}%`, `%${q}%`) as { count: number }
          ).count
        )
      : Number(
          (db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number }).count
        )
    return {
      ok: true,
      total,
      nextOffset: rows.length === limit ? offset + rows.length : null,
      items: rows.map((row) => ({
        id: row.id,
        username: row.username,
        displayName: row.display_name,
        avatar: row.avatar ?? '',
        bio: row.bio ?? '',
        role: row.role,
        official: Number(row.official ?? 0) === 1,
        disabled: Number(row.disabled) === 1,
        createdAt: Number(row.created_at),
        assetCount: Number(row.asset_count),
        postCount: Number(row.post_count),
        lastSeenAt: row.last_seen_at ? Number(row.last_seen_at) : null,
        quotaBytes: Number(row.quota_bytes ?? 0),
        usedBytes: Number(row.blob_bytes ?? 0),
        isSelf: row.id === admin.id
      }))
    }
  })

  app.post('/api/admin/users/:id/quota', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return
    const body = parseZod(adminQuotaSchema, request.body, reply)
    if (!body) return
    const target = getUser(String((request.params as { id?: string }).id ?? ''))
    if (!target) return sendError(reply, 404, 'USER_NOT_FOUND', '用户不存在')
    db.prepare('UPDATE users SET quota_bytes = ? WHERE id = ?').run(body.quotaBytes, target.id)
    logAdmin(
      admin,
      'user.quota',
      'user',
      target.id,
      `@${target.username} 配额 → ${body.quotaBytes > 0 ? formatBytes(body.quotaBytes) : '默认'}`
    )
    return { ok: true, quotaBytes: body.quotaBytes }
  })

  app.post('/api/admin/users/:id/official', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return
    const body = parseZod(adminOfficialSchema, request.body, reply)
    if (!body) return
    const target = getUser(String((request.params as { id?: string }).id ?? ''))
    if (!target) return sendError(reply, 404, 'USER_NOT_FOUND', '用户不存在')
    db.prepare('UPDATE users SET official = ? WHERE id = ?').run(body.official ? 1 : 0, target.id)
    logAdmin(
      admin,
      body.official ? 'user.official_on' : 'user.official_off',
      'user',
      target.id,
      `@${target.username} → ${body.official ? '官方账号' : '取消官方账号'}`
    )
    return { ok: true, official: body.official }
  })

  app.post('/api/admin/users/:id/role', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return
    const body = parseZod(adminRoleSchema, request.body, reply)
    if (!body) return
    const target = getUser(String((request.params as { id?: string }).id ?? ''))
    if (!target) return sendError(reply, 404, 'USER_NOT_FOUND', '用户不存在')
    if (target.id === admin.id) {
      return sendError(reply, 400, 'SELF_ACTION', '不能修改自己的角色')
    }
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(body.role, target.id)
    logAdmin(admin, 'user.role', 'user', target.id, `@${target.username} → ${body.role}`)
    return { ok: true, role: body.role }
  })

  app.post('/api/admin/users/:id/status', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return
    const body = parseZod(adminStatusSchema, request.body, reply)
    if (!body) return
    const target = getUser(String((request.params as { id?: string }).id ?? ''))
    if (!target) return sendError(reply, 404, 'USER_NOT_FOUND', '用户不存在')
    if (target.id === admin.id) {
      return sendError(reply, 400, 'SELF_ACTION', '不能停用自己的账号')
    }
    if (body.disabled) {
      db.prepare('UPDATE users SET disabled = 1, token_version = token_version + 1 WHERE id = ?').run(
        target.id
      )
    } else {
      db.prepare('UPDATE users SET disabled = 0 WHERE id = ?').run(target.id)
    }
    logAdmin(
      admin,
      body.disabled ? 'user.disable' : 'user.enable',
      'user',
      target.id,
      `@${target.username}`
    )
    return { ok: true, disabled: body.disabled }
  })

  app.post('/api/admin/users/:id/password', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return
    const body = parseZod(adminPasswordSchema, request.body, reply)
    if (!body) return
    const target = getUser(String((request.params as { id?: string }).id ?? ''))
    if (!target) return sendError(reply, 404, 'USER_NOT_FOUND', '用户不存在')
    db.prepare(
      'UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?'
    ).run(await hashPassword(body.newPassword), target.id)
    logAdmin(admin, 'user.password', 'user', target.id, `重置 @${target.username} 的密码`)
    return { ok: true }
  })

  app.get('/api/admin/appeals', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return
    const query = request.query as { status?: string; limit?: string; offset?: string }
    const status = ['open', 'resolved', 'all'].includes(String(query.status ?? ''))
      ? String(query.status)
      : 'open'
    const limit = Math.min(Math.max(Number(query.limit) || 20, 1), 50)
    const offset = Math.min(Math.max(Number(query.offset) || 0, 0), 1000)

    let sql = 'SELECT * FROM appeals'
    const params: (string | number)[] = []
    if (status === 'open') sql += " WHERE status = 'open'"
    else if (status === 'resolved') sql += " WHERE status != 'open'"
    sql += ' ORDER BY created_at ASC LIMIT ? OFFSET ?'
    params.push(limit, offset)

    const rows = db.prepare(sql).all(...params) as {
      id: string
      post_id: string
      user_id: string
      reason: string
      status: string
      created_at: number
      resolved_at: number | null
    }[]
    const items = rows.map((row) => {
      const post = getPost(row.post_id)
      const user = getUser(row.user_id)
      return {
        id: row.id,
        postId: row.post_id,
        postTitle: post?.title ?? '帖子已删除',
        postStatus: post?.status ?? null,
        user: {
          id: row.user_id,
          username: user?.username ?? '',
          displayName: user?.display_name ?? '匿名用户',
          avatar: user?.avatar ?? ''
        },
        reason: row.reason,
        status: row.status,
        createdAt: Number(row.created_at),
        resolvedAt: row.resolved_at ? Number(row.resolved_at) : null
      }
    })
    return { ok: true, items, nextOffset: rows.length === limit ? offset + rows.length : null }
  })

  app.post('/api/admin/appeals/:id/resolve', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return
    const body = parseZod(appealResolveSchema, request.body, reply)
    if (!body) return
    const appeal = db
      .prepare('SELECT * FROM appeals WHERE id = ?')
      .get(String((request.params as { id?: string }).id ?? '')) as
      | {
          id: string
          post_id: string
          user_id: string
          status: string
        }
      | undefined
    if (!appeal) return sendError(reply, 404, 'APPEAL_NOT_FOUND', '申诉不存在')
    if (appeal.status !== 'open') return { ok: true }

    const post = getPost(appeal.post_id)
    const now = Date.now()
    const accepted = body.action === 'accept'
    const nextStatus = accepted ? 'accepted' : 'rejected'
    transaction(() => {
      if (accepted && post) {
        db.prepare("UPDATE posts SET status = 'published', updated_at = ? WHERE id = ?").run(
          now,
          post.id
        )
      }
      db.prepare(
        'UPDATE appeals SET status = ?, resolved_at = ?, resolved_by = ? WHERE id = ?'
      ).run(nextStatus, now, admin.id, appeal.id)
    })
    logAdmin(
      admin,
      'appeal.resolve',
      'appeal',
      appeal.id,
      accepted ? `通过申诉：《${post?.title ?? ''}》` : `驳回申诉：《${post?.title ?? ''}》`
    )
    if (post) {
      notifyUser({
        userId: appeal.user_id,
        type: 'appeal_result',
        actorId: admin.id,
        actorName: admin.display_name,
        postId: post.id,
        text: accepted
          ? `你对《${post.title}》的申诉已通过，帖子已恢复公开`
          : `你对《${post.title}》的申诉未通过，帖子保持隐藏`,
        allowSelf: true
      })
      if (accepted) {
        const author = getUser(post.user_id)
        broadcast('post', {
          id: post.id,
          title: post.title,
          author: {
            id: post.user_id,
            displayName: author?.display_name ?? '匿名用户',
            avatar: author?.avatar ?? ''
          },
          createdAt: Number(post.created_at)
        })
        const fresh = getPost(post.id)
        if (fresh) notifyFollowersOfNewPost(fresh)
      }
    }
    return { ok: true, status: nextStatus }
  })

  app.get('/api/admin/logs', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return
    const query = request.query as { limit?: string; offset?: string }
    const limit = Math.min(Math.max(Number(query.limit) || 30, 1), 100)
    const offset = Math.min(Math.max(Number(query.offset) || 0, 0), 2000)
    const rows = db
      .prepare('SELECT * FROM admin_logs ORDER BY created_at DESC LIMIT ? OFFSET ?')
      .all(limit, offset) as AdminLogRow[]
    return {
      ok: true,
      nextOffset: rows.length === limit ? offset + rows.length : null,
      items: rows.map((row) => ({
        id: row.id,
        admin: { id: row.admin_id, name: row.admin_name },
        action: row.action,
        targetType: row.target_type,
        targetId: row.target_id,
        detail: row.detail,
        createdAt: Number(row.created_at)
      }))
    }
  })
}
