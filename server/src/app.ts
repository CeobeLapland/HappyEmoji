import { createHash, randomUUID } from 'node:crypto'
import {
  copyFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import path from 'node:path'
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify'
import cors from '@fastify/cors'
import { zipSync, strToU8 } from 'fflate'
import { z } from 'zod'
import { config } from './config.js'
import {
  bumpRevision,
  db,
  getAssetByHash,
  getBlob,
  getRevision,
  getUser,
  getUserByUsername,
  type AssetRow,
  type CollectionRow,
  type CommentRow,
  type PostItemRow,
  type PostRow,
  type ReportRow,
  type TombstoneRow,
  type UserRow
} from './db.js'
import {
  hashPassword,
  publicUser,
  requireUser,
  signToken,
  verifyPassword
} from './auth.js'

type AssetMeta = {
  id: string
  hash: string
  name: string
  type: 'static' | 'animated'
  format: string
  width: number
  height: number
  bytes: number
  createdAt: number
  updatedAt?: number
  favorite?: boolean
  tags?: string[]
  note?: string
  ocrText?: string
  collectionIds?: string[]
}

type CollectionMeta = {
  id: string
  name: string
  createdAt: number
}

type TombstoneMeta = {
  hash: string
  deletedAt: number
}

type ConflictMeta = {
  hash: string
  serverUpdatedAt: number
  clientUpdatedAt: number
  serverAsset: AssetMeta
  clientAsset: AssetMeta
}

const assetSchema = z.object({
  id: z.string().min(1).max(80),
  hash: z
    .string()
    .regex(/^[a-f0-9]{64}$/i)
    .transform((value) => value.toLowerCase()),
  name: z.string().min(1).max(120),
  type: z.enum(['static', 'animated']),
  format: z.string().min(1).max(16),
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
  bytes: z.number().int().nonnegative(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative().optional(),
  favorite: z.boolean().optional(),
  tags: z.array(z.string().max(80)).max(200).optional(),
  note: z.string().max(20000).optional(),
  ocrText: z.string().max(20000).optional(),
  collectionIds: z.array(z.string().max(80)).max(200).optional()
})

const collectionSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(120),
  createdAt: z.number().int().nonnegative()
})

const tombstoneSchema = z.object({
  hash: z
    .string()
    .regex(/^[a-f0-9]{64}$/i)
    .transform((value) => value.toLowerCase()),
  deletedAt: z.number().int().nonnegative()
})

const patchSchema = z.object({
  assets: z.array(assetSchema).max(20000).default([]),
  collections: z.array(collectionSchema).max(5000).default([]),
  tombstones: z.array(tombstoneSchema).max(20000).default([])
})

const syncDeleteSchema = z.object({
  tombstones: z.array(tombstoneSchema).min(1).max(20000)
})

const postUpdateSchema = z.object({
  title: z.string().trim().min(1).max(80),
  description: z.string().max(2000).default(''),
  tags: z.array(z.string().trim().min(1).max(24)).max(10).default([])
})

const postStatusSchema = z.object({
  status: z.enum(['published', 'pending', 'hidden'])
})

const reportCreateSchema = z.object({
  reason: z.enum(['illegal', 'adult', 'ads', 'copyright', 'other']),
  detail: z.string().trim().max(500).default('')
})

const reportResolveSchema = z.object({
  action: z.enum(['dismiss', 'hide'])
})

const adminSettingsSchema = z.object({
  postReview: z.boolean()
})

const registerSchema = z.object({
  username: z
    .string()
    .min(3)
    .max(32)
    .regex(/^[a-zA-Z0-9_-]+$/, '用户名只能包含字母、数字、下划线和短横线'),
  password: z.string().min(6).max(72),
  displayName: z.string().trim().min(1).max(32).optional()
})

const loginSchema = z.object({
  username: z.string().min(1).max(32),
  password: z.string().min(1).max(72)
})

const deviceSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(80),
  platform: z.enum(['desktop', 'android', 'web'])
})

const postCreateSchema = z.object({
  title: z.string().trim().min(1).max(80),
  description: z.string().max(2000).default(''),
  tags: z.array(z.string().trim().min(1).max(24)).max(10).default([]),
  collectionId: z.string().min(1).max(80).optional(),
  assetHashes: z
    .array(
      z
        .string()
        .regex(/^[a-f0-9]{64}$/i)
        .transform((value) => value.toLowerCase())
    )
    .max(50)
    .optional()
})

const commentCreateSchema = z.object({
  content: z.string().trim().min(1).max(500),
  parentId: z.string().trim().min(1).max(80).optional()
})

const guestCommentSchema = z.object({
  name: z.string().trim().min(1, '昵称不能为空').max(20, '昵称最多 20 个字'),
  content: z.string().trim().min(1, '评论不能为空').max(500, '评论最多 500 个字')
})

function stamp(meta: { updatedAt?: number; createdAt?: number }): number {
  return Number(meta.updatedAt) || Number(meta.createdAt) || 0
}

function metadataChanged(current: AssetRow, meta: AssetMeta): boolean {
  return (
    current.name !== meta.name ||
    current.type !== meta.type ||
    current.format !== meta.format ||
    Number(current.width) !== meta.width ||
    Number(current.height) !== meta.height ||
    Number(current.bytes) !== meta.bytes ||
    Number(current.favorite) !== (meta.favorite ? 1 : 0) ||
    current.tags !== JSON.stringify(meta.tags ?? []) ||
    current.note !== (meta.note ?? '') ||
    current.ocr_text !==
      (typeof meta.ocrText === 'string' ? meta.ocrText : current.ocr_text) ||
    current.collection_ids !== JSON.stringify(meta.collectionIds ?? [])
  )
}

function parseStringArray(text: string): string[] {
  try {
    const value = JSON.parse(text)
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

function rowToAsset(row: AssetRow): AssetMeta {
  return {
    id: row.id,
    hash: row.hash,
    name: row.name,
    type: row.type === 'animated' ? 'animated' : 'static',
    format: row.format,
    width: Number(row.width),
    height: Number(row.height),
    bytes: Number(row.bytes),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    favorite: Number(row.favorite) === 1,
    tags: parseStringArray(row.tags),
    note: row.note ?? '',
    ocrText: row.ocr_text || undefined,
    collectionIds: parseStringArray(row.collection_ids)
  }
}

function rowToCollection(row: CollectionRow): CollectionMeta {
  return {
    id: row.id,
    name: row.name,
    createdAt: Number(row.created_at)
  }
}

const MIME_BY_FORMAT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp'
}

function mimeForFormat(format: string): string {
  return MIME_BY_FORMAT[format.toLowerCase()] ?? 'application/octet-stream'
}

function getPost(postId: string): PostRow | undefined {
  return db.prepare('SELECT * FROM posts WHERE id = ?').get(postId) as PostRow | undefined
}

function getPostItems(postId: string): PostItemRow[] {
  return db
    .prepare('SELECT * FROM post_items WHERE post_id = ? ORDER BY position ASC')
    .all(postId) as PostItemRow[]
}

function postCanView(post: PostRow, viewer: { id: string; role: string }): boolean {
  return post.status === 'published' || post.user_id === viewer.id || viewer.role === 'admin'
}

function isConfiguredAdmin(username: string): boolean {
  return config.adminUsernames.includes(username.toLowerCase())
}

function getSetting(key: string): string | undefined {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined
  return row?.value
}

function setSetting(key: string, value: string): void {
  db.prepare(
    `INSERT INTO app_settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, value)
}

function isPostReviewEnabled(): boolean {
  return getSetting('post_review') === '1'
}

const guestCommentLog = new Map<string, number[]>()

function allowGuestComment(ip: string): boolean {
  const now = Date.now()
  const windowMs = 10 * 60 * 1000
  const recent = (guestCommentLog.get(ip) ?? []).filter((time) => now - time < windowMs)
  if (recent.length >= 20) {
    guestCommentLog.set(ip, recent)
    return false
  }
  recent.push(now)
  guestCommentLog.set(ip, recent)
  if (guestCommentLog.size > 2000) {
    for (const [key, value] of guestCommentLog) {
      if (value.every((time) => now - time >= windowMs)) guestCommentLog.delete(key)
    }
  }
  return true
}

function publicComments(postId: string): {
  id: string
  content: string
  createdAt: number
  authorName: string
  parentId: string | null
  replyToName: string | null
}[] {
  const rows = db
    .prepare(
      `SELECT c.*, u.display_name
       FROM comments c
       LEFT JOIN users u ON u.id = c.user_id
       WHERE c.post_id = ? AND c.status = 'visible'
       ORDER BY c.created_at ASC`
    )
    .all(postId) as (CommentRow & { display_name: string | null })[]

  const authorById = new Map(
    rows.map((row) => [
      row.id,
      row.display_name || row.author_name || '匿名用户'
    ])
  )

  return rows.map((row) => ({
    id: row.id,
    content: row.content,
    createdAt: Number(row.created_at),
    authorName: row.display_name || row.author_name || '匿名用户',
    parentId: row.parent_id ?? null,
    replyToName: row.parent_id ? (authorById.get(row.parent_id) ?? null) : null
  }))
}

function commentThreadIds(rootId: string, onlyVisible = false): string[] {
  const ids: string[] = []
  let frontier = [rootId]
  while (frontier.length > 0) {
    ids.push(...frontier)
    const placeholders = frontier.map(() => '?').join(',')
    const rows = db
      .prepare(
        `SELECT id FROM comments WHERE parent_id IN (${placeholders})${
          onlyVisible ? " AND status = 'visible'" : ''
        }`
      )
      .all(...frontier) as { id: string }[]
    frontier = rows.map((row) => row.id)
  }
  return ids
}

function requireAdmin(request: FastifyRequest, reply: FastifyReply): UserRow | null {
  const payload = requireUser(request, reply)
  if (!payload) return null
  const user = getUser(payload.uid)
  if (!user) {
    reply.code(401).send({ ok: false, error: '账号不存在' })
    return null
  }
  if (user.role !== 'admin') {
    reply.code(403).send({ ok: false, error: '需要管理员权限' })
    return null
  }
  return user
}

function postAuthor(post: PostRow): { id: string; displayName: string } {
  const user = getUser(post.user_id)
  return {
    id: post.user_id,
    displayName: user?.display_name ?? '匿名用户'
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    const map: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }
    return map[char] ?? char
  })
}

type ReportTargetInfo = {
  postId: string | null
  postTitle: string
  postStatus: string | null
  commentContent: string | null
  authorName: string
}

function reportTargetInfo(report: ReportRow): ReportTargetInfo | null {
  if (report.target_type === 'post') {
    const post = getPost(report.target_id)
    if (!post) return null
    return {
      postId: post.id,
      postTitle: post.title,
      postStatus: post.status,
      commentContent: null,
      authorName: postAuthor(post).displayName
    }
  }

  const comment = db
    .prepare('SELECT * FROM comments WHERE id = ?')
    .get(report.target_id) as CommentRow | undefined
  if (!comment) return null
  const post = getPost(comment.post_id)
  const author = getUser(comment.user_id)
  return {
    postId: post?.id ?? null,
    postTitle: post?.title ?? '',
    postStatus: post?.status ?? null,
    commentContent: comment.content,
    authorName: author?.display_name || comment.author_name || '匿名用户'
  }
}

function postSummary(post: PostRow, viewerId: string): Record<string, unknown> {
  const items = getPostItems(post.id)
  const liked = Boolean(
    db.prepare('SELECT 1 FROM post_likes WHERE post_id = ? AND user_id = ?').get(post.id, viewerId)
  )
  const favorited = Boolean(
    db
      .prepare('SELECT 1 FROM post_favorites WHERE post_id = ? AND user_id = ?')
      .get(post.id, viewerId)
  )

  return {
    id: post.id,
    title: post.title,
    description: post.description,
    tags: parseStringArray(post.tags),
    status: post.status,
    author: postAuthor(post),
    createdAt: Number(post.created_at),
    updatedAt: Number(post.updated_at),
    likeCount: Number(post.like_count),
    favoriteCount: Number(post.favorite_count),
    commentCount: Number(post.comment_count),
    viewCount: Number(post.view_count ?? 0),
    importCount: Number(post.import_count ?? 0),
    itemCount: items.length,
    coverItemId: items[0]?.id ?? null,
    liked,
    favorited
  }
}

function upsertTombstone(userId: string, hash: string, deletedAt: number): boolean {
  const existing = db
    .prepare('SELECT deleted_at FROM tombstones WHERE user_id = ? AND hash = ?')
    .get(userId, hash) as { deleted_at: number } | undefined
  if (existing && Number(existing.deleted_at) >= deletedAt) return false

  const rev = bumpRevision(userId)
  db.prepare(
    `INSERT INTO tombstones (user_id, hash, deleted_at, rev)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, hash) DO UPDATE SET
       deleted_at = excluded.deleted_at,
       rev = excluded.rev`
  ).run(userId, hash, deletedAt, rev)
  return true
}

function applyTombstone(userId: string, tombstone: TombstoneMeta): boolean {
  const asset = getAssetByHash(userId, tombstone.hash)
  if (!asset) {
    return upsertTombstone(userId, tombstone.hash, tombstone.deletedAt)
  }

  if (asset.deleted_at !== null) {
    if (Number(asset.deleted_at) < tombstone.deletedAt) {
      db.prepare(
        'UPDATE assets SET deleted_at = ?, rev = ? WHERE user_id = ? AND hash = ?'
      ).run(tombstone.deletedAt, bumpRevision(userId), userId, tombstone.hash)
      return true
    }
    return false
  }

  if (tombstone.deletedAt > Number(asset.updated_at)) {
    db.prepare(
      'UPDATE assets SET deleted_at = ?, rev = ? WHERE user_id = ? AND hash = ?'
    ).run(tombstone.deletedAt, bumpRevision(userId), userId, tombstone.hash)
    return true
  }
  return false
}

function parseZod<T>(schema: z.ZodType<T>, value: unknown, reply: FastifyReply): T | null {
  const result = schema.safeParse(value)
  if (!result.success) {
    reply.code(400).send({
      ok: false,
      error: result.error.issues[0]?.message ?? '请求参数不合法'
    })
    return null
  }
  return result.data
}

function registerAuthRoutes(app: FastifyInstance): void {
  app.post('/api/auth/register', async (request, reply) => {
    const body = parseZod(registerSchema, request.body, reply)
    if (!body) return

    const username = body.username.toLowerCase()
    if (getUserByUsername(username)) {
      return reply.code(409).send({ ok: false, error: '用户名已被占用' })
    }

    const now = Date.now()
    const userCount = Number(
      (db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number }).count
    )
    const user = {
      id: randomUUID(),
      username,
      password_hash: hashPassword(body.password),
      display_name: body.displayName ?? body.username,
      role: userCount === 0 || isConfiguredAdmin(username) ? 'admin' : 'user',
      created_at: now
    }

    db.prepare(
      'INSERT INTO users (id, username, password_hash, display_name, role, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(user.id, user.username, user.password_hash, user.display_name, user.role, user.created_at)
    db.prepare('INSERT INTO user_state (user_id, revision) VALUES (?, 0)').run(user.id)

    return {
      ok: true,
      token: signToken(user.id),
      user: {
        id: user.id,
        username: user.username,
        displayName: user.display_name,
        role: user.role
      }
    }
  })

  app.post('/api/auth/login', async (request, reply) => {
    const body = parseZod(loginSchema, request.body, reply)
    if (!body) return

    const user = getUserByUsername(body.username.trim().toLowerCase())
    if (!user || !verifyPassword(body.password, user.password_hash)) {
      return reply.code(401).send({ ok: false, error: '用户名或密码不正确' })
    }

    if (user.role !== 'admin' && isConfiguredAdmin(user.username)) {
      db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(user.id)
      user.role = 'admin'
    }

    return { ok: true, token: signToken(user.id), user: publicUser(user) }
  })

  app.post('/api/auth/refresh', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    return { ok: true, token: signToken(payload.uid) }
  })

  app.get('/api/me', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return reply.code(401).send({ ok: false, error: '账号不存在' })

    if (user.role !== 'admin' && isConfiguredAdmin(user.username)) {
      db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(user.id)
      user.role = 'admin'
    }

    return {
      ok: true,
      user: publicUser(user),
      revision: getRevision(payload.uid)
    }
  })
}

function registerSyncRoutes(app: FastifyInstance): void {
  app.get('/api/sync/manifest', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return

    const sinceRaw = Number((request.query as { since?: string }).since ?? 0)
    const since = Number.isFinite(sinceRaw) && sinceRaw > 0 ? Math.floor(sinceRaw) : 0
    const userId = payload.uid

    const assetRows = db
      .prepare('SELECT * FROM assets WHERE user_id = ? AND rev > ? ORDER BY rev ASC')
      .all(userId, since) as AssetRow[]
    const collectionRows = db
      .prepare('SELECT * FROM collections WHERE user_id = ? ORDER BY created_at ASC')
      .all(userId) as CollectionRow[]
    const tombstoneRows = db
      .prepare('SELECT * FROM tombstones WHERE user_id = ? AND rev > ? ORDER BY rev ASC')
      .all(userId, since) as TombstoneRow[]
    const hashRows = db
      .prepare('SELECT hash FROM assets WHERE user_id = ? AND deleted_at IS NULL')
      .all(userId) as { hash: string }[]

    const tombstones = new Map<string, TombstoneMeta>()
    for (const row of assetRows) {
      if (row.deleted_at !== null) {
        tombstones.set(row.hash, { hash: row.hash, deletedAt: Number(row.deleted_at) })
      }
    }
    for (const row of tombstoneRows) {
      const existing = tombstones.get(row.hash)
      if (!existing || existing.deletedAt < Number(row.deleted_at)) {
        tombstones.set(row.hash, { hash: row.hash, deletedAt: Number(row.deleted_at) })
      }
    }

    return {
      ok: true,
      version: 1,
      exportedAt: Date.now(),
      revision: getRevision(userId),
      assets: assetRows.filter((row) => row.deleted_at === null).map(rowToAsset),
      collections: collectionRows.map(rowToCollection),
      tombstones: Array.from(tombstones.values()),
      hashes: hashRows.map((row) => row.hash)
    }
  })

  app.put('/api/sync/blobs/:hash', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return

    const hash = String((request.params as { hash?: string }).hash ?? '').toLowerCase()
    if (!/^[a-f0-9]{64}$/.test(hash)) {
      return reply.code(400).send({ ok: false, error: 'hash 不合法' })
    }

    const body = request.body
    if (!Buffer.isBuffer(body) || body.length === 0) {
      return reply.code(400).send({ ok: false, error: '没有收到文件内容' })
    }

    const actual = createHash('sha256').update(body).digest('hex')
    if (actual !== hash) {
      return reply.code(400).send({ ok: false, error: '文件 hash 校验失败' })
    }

    const dir = path.join(config.blobDir, payload.uid)
    mkdirSync(dir, { recursive: true })
    const filePath = path.join(dir, hash)
    if (!existsSync(filePath)) {
      writeFileSync(filePath, body)
    }

    db.prepare(
      `INSERT INTO blobs (user_id, hash, size, path, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, hash) DO UPDATE SET
         size = excluded.size,
         path = excluded.path`
    ).run(payload.uid, hash, body.length, filePath, Date.now())

    return { ok: true, hash, size: body.length }
  })

  app.get('/api/sync/blobs/:hash', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return

    const hash = String((request.params as { hash?: string }).hash ?? '').toLowerCase()
    const blob = getBlob(payload.uid, hash)
    if (!blob || !existsSync(blob.path)) {
      return reply.code(404).send({ ok: false, error: '文件不存在' })
    }

    reply.header('Content-Type', 'application/octet-stream')
    reply.header('Content-Length', String(blob.size))
    return reply.send(createReadStream(blob.path))
  })

  app.post('/api/sync/metadata', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return

    const patch = parseZod(patchSchema, request.body, reply)
    if (!patch) return

    const userId = payload.uid
    let updated = 0
    let added = 0
    let restored = 0
    let deleted = 0
    let collections = 0
    const missingHashes: string[] = []
    const conflicts: ConflictMeta[] = []

    for (const tombstone of patch.tombstones) {
      if (applyTombstone(userId, tombstone)) deleted += 1
    }

    for (const meta of patch.assets) {
      const current = getAssetByHash(userId, meta.hash)
      const remoteStamp = stamp(meta)

      if (current) {
        if (current.deleted_at !== null && remoteStamp <= Number(current.deleted_at)) continue
        if (current.deleted_at === null && remoteStamp <= Number(current.updated_at)) {
          if (metadataChanged(current, meta)) {
            conflicts.push({
              hash: meta.hash,
              serverUpdatedAt: Number(current.updated_at),
              clientUpdatedAt: remoteStamp,
              serverAsset: rowToAsset(current),
              clientAsset: meta
            })
          }
          continue
        }

        const wasDeleted = current.deleted_at !== null
        db.prepare(
          `UPDATE assets SET
             name = ?, type = ?, format = ?, width = ?, height = ?, bytes = ?,
             favorite = ?, tags = ?, note = ?, ocr_text = COALESCE(?, ocr_text), collection_ids = ?,
             created_at = ?, updated_at = ?, deleted_at = NULL, rev = ?
           WHERE user_id = ? AND hash = ?`
        ).run(
          meta.name,
          meta.type,
          meta.format,
          meta.width,
          meta.height,
          meta.bytes,
          meta.favorite ? 1 : 0,
          JSON.stringify(meta.tags ?? []),
          meta.note ?? '',
          typeof meta.ocrText === 'string' ? meta.ocrText : null,
          JSON.stringify(meta.collectionIds ?? []),
          meta.createdAt,
          remoteStamp,
          bumpRevision(userId),
          userId,
          meta.hash
        )
        db.prepare('DELETE FROM tombstones WHERE user_id = ? AND hash = ?').run(userId, meta.hash)

        if (wasDeleted) restored += 1
        else updated += 1
        continue
      }

      const blob = getBlob(userId, meta.hash)
      if (!blob) {
        missingHashes.push(meta.hash)
        continue
      }

      db.prepare(
        `INSERT INTO assets (
           id, user_id, hash, name, type, format, width, height, bytes,
           favorite, tags, note, ocr_text, collection_ids, created_at, updated_at, deleted_at, rev
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
      ).run(
        randomUUID(),
        userId,
        meta.hash,
        meta.name,
        meta.type,
        meta.format,
        meta.width,
        meta.height,
        meta.bytes || blob.size,
        meta.favorite ? 1 : 0,
        JSON.stringify(meta.tags ?? []),
        meta.note ?? '',
        meta.ocrText ?? '',
        JSON.stringify(meta.collectionIds ?? []),
        meta.createdAt,
        remoteStamp,
        bumpRevision(userId)
      )
      db.prepare('DELETE FROM tombstones WHERE user_id = ? AND hash = ?').run(userId, meta.hash)
      added += 1
    }

    for (const meta of patch.collections) {
      const existing = db
        .prepare('SELECT * FROM collections WHERE id = ? AND user_id = ?')
        .get(meta.id, userId) as CollectionRow | undefined
      if (existing) {
        if (existing.name !== meta.name) {
          db.prepare('UPDATE collections SET name = ?, rev = ? WHERE id = ? AND user_id = ?').run(
            meta.name,
            bumpRevision(userId),
            meta.id,
            userId
          )
          collections += 1
        }
        continue
      }

      db.prepare(
        'INSERT INTO collections (id, user_id, name, created_at, rev) VALUES (?, ?, ?, ?, ?)'
      ).run(meta.id, userId, meta.name, meta.createdAt, bumpRevision(userId))
      collections += 1
    }

    return {
      ok: true,
      updated,
      added,
      restored,
      deleted,
      collections,
      missingHashes,
      conflicts,
      revision: getRevision(userId)
    }
  })

  app.post('/api/sync/delete', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const body = parseZod(syncDeleteSchema, request.body, reply)
    if (!body) return

    let deleted = 0
    for (const tombstone of body.tombstones) {
      if (applyTombstone(payload.uid, tombstone)) deleted += 1
    }
    return { ok: true, deleted, revision: getRevision(payload.uid) }
  })

  app.post('/api/devices', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const body = parseZod(deviceSchema, request.body, reply)
    if (!body) return

    db.prepare(
      `INSERT INTO devices (id, user_id, name, platform, last_seen_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         platform = excluded.platform,
         last_seen_at = excluded.last_seen_at`
    ).run(body.id, payload.uid, body.name, body.platform, Date.now(), Date.now())

    return { ok: true }
  })
}

function registerCommunityRoutes(app: FastifyInstance): void {
  app.post('/api/posts', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const body = parseZod(postCreateSchema, request.body, reply)
    if (!body) return
    const user = getUser(payload.uid)
    if (!user) return reply.code(401).send({ ok: false, error: '账号不存在' })

    if (!body.collectionId && (!body.assetHashes || body.assetHashes.length === 0)) {
      return reply.code(400).send({ ok: false, error: '选择合集或至少一张图片' })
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
      return reply.code(400).send({
        ok: false,
        error: body.assetHashes?.length
          ? '选中的图片不在云端库里'
          : '这个合集里没有可发布的图片'
      })
    }

    const postId = randomUUID()
    const now = Date.now()
    const postDir = path.join(config.postBlobDir, postId)
    mkdirSync(postDir, { recursive: true })

    const items: PostItemRow[] = []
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

    if (items.length === 0) {
      rmSync(postDir, { recursive: true, force: true })
      return reply.code(400).send({ ok: false, error: '没有可用的图片文件' })
    }

    const status = isPostReviewEnabled() ? 'pending' : 'published'
    db.prepare(
      `INSERT INTO posts (
        id, user_id, title, description, tags, status, created_at, updated_at,
        like_count, favorite_count, comment_count
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0)`
    ).run(postId, user.id, body.title, body.description, JSON.stringify(body.tags), status, now, now)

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

    const post = getPost(postId)
    if (!post) return reply.code(500).send({ ok: false, error: '发布失败' })
    return { ok: true, post: postSummary(post, user.id) }
  })

  app.get('/api/feed', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const query = request.query as {
      q?: string
      tag?: string
      before?: string
      offset?: string
      limit?: string
      sort?: string
    }
    const viewerId = payload.uid
    const q = String(query.q ?? '').trim().slice(0, 80)
    const tag = String(query.tag ?? '').trim().slice(0, 24)
    const before = Number(query.before) || 0
    const offset = Math.min(Math.max(Number(query.offset) || 0, 0), 1000)
    const limit = Math.min(Math.max(Number(query.limit) || 12, 1), 30)
    const sort = String(query.sort ?? '').toLowerCase()

    let sql = "SELECT * FROM posts WHERE status = 'published'"
    const params: (string | number)[] = []
    if (q) {
      sql += ' AND (title LIKE ? OR description LIKE ? OR tags LIKE ?)'
      params.push(`%${q}%`, `%${q}%`, `%${q}%`)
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
      sql +=
        ' ORDER BY (like_count + favorite_count * 2 + comment_count * 3 + import_count * 4) DESC, created_at DESC LIMIT ? OFFSET ?'
      params.push(limit, offset)
    } else {
      sql += ' ORDER BY created_at DESC LIMIT ?'
      params.push(limit)
    }

    const rows = db.prepare(sql).all(...params) as PostRow[]
    const items = rows.map((row) => postSummary(row, viewerId))
    const nextBefore =
      sort !== 'popular' && rows.length === limit
        ? Number(rows[rows.length - 1].created_at)
        : null
    const nextOffset = sort === 'popular' && rows.length === limit ? offset + rows.length : null
    return { ok: true, items, nextBefore, nextOffset }
  })

  app.get('/api/tags/popular', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const limit = Math.min(
      Math.max(Number((request.query as { limit?: string }).limit) || 16, 1),
      30
    )
    const rows = db
      .prepare("SELECT tags FROM posts WHERE status = 'published'")
      .all() as { tags: string }[]
    const counts = new Map<string, number>()
    for (const row of rows) {
      for (const tag of parseStringArray(row.tags)) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1)
      }
    }
    const items = Array.from(counts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
      .slice(0, limit)
    return { ok: true, items }
  })

  app.get('/api/posts/:id', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return reply.code(401).send({ ok: false, error: '账号不存在' })
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post || !postCanView(post, user)) {
      return reply.code(404).send({ ok: false, error: '帖子不存在' })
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
    return {
      ok: true,
      post: {
        ...postSummary(post, user.id),
        items
      }
    }
  })

  app.get('/api/posts/:id/cover', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return reply.code(401).send({ ok: false, error: '账号不存在' })
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post || !postCanView(post, user)) {
      return reply.code(404).send({ ok: false, error: '帖子不存在' })
    }
    const cachedCover = path.join(config.postBlobDir, post.id, 'cover.webp')
    if (existsSync(cachedCover)) {
      reply.header('Content-Type', 'image/webp')
      reply.header('Cache-Control', 'private, max-age=3600')
      return reply.send(createReadStream(cachedCover))
    }
    const item = getPostItems(post.id)[0]
    if (!item || !existsSync(item.blob_path)) {
      return reply.code(404).send({ ok: false, error: '封面不存在' })
    }
    reply.header('Content-Type', mimeForFormat(item.format))
    reply.header('Cache-Control', 'private, max-age=3600')
    return reply.send(createReadStream(item.blob_path))
  })

  app.put('/api/posts/:id/cover', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return reply.code(401).send({ ok: false, error: '账号不存在' })
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post) return reply.code(404).send({ ok: false, error: '帖子不存在' })
    if (post.user_id !== user.id && user.role !== 'admin') {
      return reply.code(403).send({ ok: false, error: '只能修改自己的帖子封面' })
    }
    const body = request.body
    if (!Buffer.isBuffer(body) || body.length < 12 || body.length > 2 * 1024 * 1024) {
      return reply.code(400).send({ ok: false, error: '封面必须是 2MB 以内的 WebP' })
    }
    const isWebp =
      body.subarray(0, 4).toString('ascii') === 'RIFF' &&
      body.subarray(8, 12).toString('ascii') === 'WEBP'
    if (!isWebp) {
      return reply.code(400).send({ ok: false, error: '封面必须是 WebP' })
    }

    const dir = path.join(config.postBlobDir, post.id)
    mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(dir, 'cover.webp'), body)
    return { ok: true }
  })

  app.get('/api/posts/:id/items/:itemId', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return reply.code(401).send({ ok: false, error: '账号不存在' })
    const postId = String((request.params as { id?: string }).id ?? '')
    const itemId = String((request.params as { itemId?: string }).itemId ?? '')
    const post = getPost(postId)
    if (!post || !postCanView(post, user)) {
      return reply.code(404).send({ ok: false, error: '帖子不存在' })
    }
    const item = db
      .prepare('SELECT * FROM post_items WHERE id = ? AND post_id = ?')
      .get(itemId, postId) as PostItemRow | undefined
    if (!item || !existsSync(item.blob_path)) {
      return reply.code(404).send({ ok: false, error: '图片不存在' })
    }
    reply.header('Content-Type', mimeForFormat(item.format))
    reply.header('Cache-Control', 'private, max-age=86400, immutable')
    return reply.send(createReadStream(item.blob_path))
  })

  app.post('/api/posts/:id/like', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return reply.code(401).send({ ok: false, error: '账号不存在' })
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post || !postCanView(post, user)) {
      return reply.code(404).send({ ok: false, error: '帖子不存在' })
    }

    const existing = db
      .prepare('SELECT 1 FROM post_likes WHERE post_id = ? AND user_id = ?')
      .get(post.id, user.id)
    if (existing) {
      db.prepare('DELETE FROM post_likes WHERE post_id = ? AND user_id = ?').run(
        post.id,
        user.id
      )
    } else {
      db.prepare('INSERT INTO post_likes (post_id, user_id, created_at) VALUES (?, ?, ?)').run(
        post.id,
        user.id,
        Date.now()
      )
    }
    db.prepare(
      `UPDATE posts SET like_count =
       CASE WHEN ? THEN like_count + 1 ELSE MAX(like_count - 1, 0) END
       WHERE id = ?`
    ).run(existing ? 0 : 1, post.id)
    const updated = db
      .prepare('SELECT like_count FROM posts WHERE id = ?')
      .get(post.id) as { like_count: number }
    return { ok: true, liked: !existing, likeCount: Number(updated.like_count) }
  })

  app.post('/api/posts/:id/favorite', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return reply.code(401).send({ ok: false, error: '账号不存在' })
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post || !postCanView(post, user)) {
      return reply.code(404).send({ ok: false, error: '帖子不存在' })
    }

    const existing = db
      .prepare('SELECT 1 FROM post_favorites WHERE post_id = ? AND user_id = ?')
      .get(post.id, user.id)
    if (existing) {
      db.prepare('DELETE FROM post_favorites WHERE post_id = ? AND user_id = ?').run(
        post.id,
        user.id
      )
    } else {
      db.prepare(
        'INSERT INTO post_favorites (post_id, user_id, created_at) VALUES (?, ?, ?)'
      ).run(post.id, user.id, Date.now())
    }
    db.prepare(
      `UPDATE posts SET favorite_count =
       CASE WHEN ? THEN favorite_count + 1 ELSE MAX(favorite_count - 1, 0) END
       WHERE id = ?`
    ).run(existing ? 0 : 1, post.id)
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
    if (!user) return reply.code(401).send({ ok: false, error: '账号不存在' })
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post || !postCanView(post, user)) {
      return reply.code(404).send({ ok: false, error: '帖子不存在' })
    }

    const rows = db
      .prepare(
        `SELECT c.*, u.display_name
         FROM comments c
         LEFT JOIN users u ON u.id = c.user_id
         WHERE c.post_id = ? AND c.status = 'visible'
         ORDER BY c.created_at ASC`
      )
      .all(post.id) as (CommentRow & { display_name: string | null })[]
    const authorById = new Map(
      rows.map((row) => [
        row.id,
        row.display_name || row.author_name || '匿名用户'
      ])
    )

    return {
      ok: true,
      items: rows.map((row) => ({
        id: row.id,
        content: row.content,
        createdAt: Number(row.created_at),
        parentId: row.parent_id ?? null,
        replyToName: row.parent_id ? (authorById.get(row.parent_id) ?? null) : null,
        author: {
          id: row.user_id,
          displayName: row.display_name || row.author_name || '匿名用户'
        }
      }))
    }
  })

  app.post('/api/posts/:id/comments', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return reply.code(401).send({ ok: false, error: '账号不存在' })
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post || !postCanView(post, user)) {
      return reply.code(404).send({ ok: false, error: '帖子不存在' })
    }
    const body = parseZod(commentCreateSchema, request.body, reply)
    if (!body) return

    const parentId = body.parentId ?? null
    let replyToName: string | null = null
    if (parentId) {
      const parent = db
        .prepare('SELECT * FROM comments WHERE id = ? AND post_id = ?')
        .get(parentId, post.id) as CommentRow | undefined
      if (!parent || parent.status !== 'visible') {
        return reply.code(400).send({ ok: false, error: '回复的评论不存在或已删除' })
      }
      const parentUser = getUser(parent.user_id)
      replyToName = parentUser?.display_name || parent.author_name || '匿名用户'
    }

    const id = randomUUID()
    const now = Date.now()
    db.prepare(
      `INSERT INTO comments (id, post_id, user_id, author_name, content, status, parent_id, created_at)
       VALUES (?, ?, ?, ?, ?, 'visible', ?, ?)`
    ).run(id, post.id, user.id, user.display_name, body.content, parentId, now)
    db.prepare('UPDATE posts SET comment_count = comment_count + 1 WHERE id = ?').run(post.id)

    return {
      ok: true,
      comment: {
        id,
        content: body.content,
        createdAt: now,
        parentId,
        replyToName,
        author: { id: user.id, displayName: user.display_name }
      }
    }
  })

  app.post('/api/posts/:id/report', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return reply.code(401).send({ ok: false, error: '账号不存在' })
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post || !postCanView(post, user)) {
      return reply.code(404).send({ ok: false, error: '帖子不存在' })
    }
    if (post.user_id === user.id) {
      return reply.code(400).send({ ok: false, error: '不能举报自己的帖子' })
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
    if (!user) return reply.code(401).send({ ok: false, error: '账号不存在' })
    const comment = db
      .prepare('SELECT * FROM comments WHERE id = ?')
      .get(String((request.params as { id?: string }).id ?? '')) as CommentRow | undefined
    if (!comment || comment.status !== 'visible') {
      return reply.code(404).send({ ok: false, error: '评论不存在' })
    }
    const post = getPost(comment.post_id)
    if (!post || !postCanView(post, user)) {
      return reply.code(404).send({ ok: false, error: '帖子不存在' })
    }
    if (comment.user_id === user.id) {
      return reply.code(400).send({ ok: false, error: '不能举报自己的评论' })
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

  app.get('/api/my/posts', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const rows = db
      .prepare('SELECT * FROM posts WHERE user_id = ? ORDER BY created_at DESC')
      .all(payload.uid) as PostRow[]
    return { ok: true, items: rows.map((row) => postSummary(row, payload.uid)) }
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
    return { ok: true, items: rows.map((row) => postSummary(row, payload.uid)) }
  })

  app.delete('/api/posts/:id', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return reply.code(401).send({ ok: false, error: '账号不存在' })
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post) return reply.code(404).send({ ok: false, error: '帖子不存在' })
    if (post.user_id !== user.id && user.role !== 'admin') {
      return reply.code(403).send({ ok: false, error: '只能删除自己的帖子' })
    }

    db.prepare('DELETE FROM post_items WHERE post_id = ?').run(post.id)
    db.prepare('DELETE FROM post_likes WHERE post_id = ?').run(post.id)
    db.prepare('DELETE FROM post_favorites WHERE post_id = ?').run(post.id)
    db.prepare('DELETE FROM comments WHERE post_id = ?').run(post.id)
    db.prepare('DELETE FROM posts WHERE id = ?').run(post.id)
    rmSync(path.join(config.postBlobDir, post.id), { recursive: true, force: true })
    return { ok: true }
  })

  app.get('/api/posts/:id/package', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return reply.code(401).send({ ok: false, error: '账号不存在' })
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post || !postCanView(post, user)) {
      return reply.code(404).send({ ok: false, error: '帖子不存在' })
    }

    if (post.user_id !== user.id) {
      db.prepare('UPDATE posts SET import_count = import_count + 1 WHERE id = ?').run(post.id)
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
      return reply.code(404).send({ ok: false, error: '帖子没有可用图片' })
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
    if (!user) return reply.code(401).send({ ok: false, error: '账号不存在' })
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post) return reply.code(404).send({ ok: false, error: '帖子不存在' })
    if (post.user_id !== user.id && user.role !== 'admin') {
      return reply.code(403).send({ ok: false, error: '只能编辑自己的帖子' })
    }

    const body = parseZod(postUpdateSchema, request.body, reply)
    if (!body) return

    db.prepare(
      'UPDATE posts SET title = ?, description = ?, tags = ?, updated_at = ? WHERE id = ?'
    ).run(body.title, body.description, JSON.stringify(body.tags), Date.now(), post.id)

    return { ok: true }
  })

  app.get('/api/admin/posts', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return
    const query = request.query as {
      q?: string
      status?: string
      before?: string
      limit?: string
    }
    const q = String(query.q ?? '').trim().slice(0, 80)
    const status = String(query.status ?? '').trim()
    const before = Number(query.before) || 0
    const limit = Math.min(Math.max(Number(query.limit) || 20, 1), 30)

    let sql = 'SELECT * FROM posts WHERE 1 = 1'
    const params: (string | number)[] = []
    if (status === 'published' || status === 'pending' || status === 'hidden') {
      sql += ' AND status = ?'
      params.push(status)
    }
    if (q) {
      sql += ' AND (title LIKE ? OR description LIKE ? OR tags LIKE ?)'
      params.push(`%${q}%`, `%${q}%`, `%${q}%`)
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
      items: rows.map((row) => postSummary(row, admin.id)),
      nextBefore
    }
  })

  app.post('/api/admin/posts/:id/status', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return
    const body = parseZod(postStatusSchema, request.body, reply)
    if (!body) return
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post) return reply.code(404).send({ ok: false, error: '帖子不存在' })

    db.prepare('UPDATE posts SET status = ?, updated_at = ? WHERE id = ?').run(
      body.status,
      Date.now(),
      post.id
    )
    return { ok: true, status: body.status }
  })

  app.delete('/api/admin/comments/:id', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return
    const commentId = String((request.params as { id?: string }).id ?? '')
    const comment = db
      .prepare('SELECT * FROM comments WHERE id = ?')
      .get(commentId) as CommentRow | undefined
    if (!comment) return reply.code(404).send({ ok: false, error: '评论不存在' })

    const ids = commentThreadIds(comment.id)
    const placeholders = ids.map(() => '?').join(',')
    const visible = db
      .prepare(
        `SELECT COUNT(*) AS count FROM comments WHERE id IN (${placeholders}) AND status = 'visible'`
      )
      .get(...ids) as { count: number }
    const remove = db.prepare('DELETE FROM comments WHERE id = ?')
    for (const id of ids) remove.run(id)
    db.prepare(
      'UPDATE posts SET comment_count = MAX(comment_count - ?, 0) WHERE id = ?'
    ).run(Number(visible?.count ?? 0), comment.post_id)
    const row = db
      .prepare('SELECT comment_count FROM posts WHERE id = ?')
      .get(comment.post_id) as { comment_count: number } | undefined
    return { ok: true, commentCount: Number(row?.comment_count ?? 0) }
  })

  app.get('/api/admin/settings', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return
    return { ok: true, postReview: isPostReviewEnabled() }
  })

  app.post('/api/admin/settings', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return
    const body = parseZod(adminSettingsSchema, request.body, reply)
    if (!body) return
    setSetting('post_review', body.postReview ? '1' : '0')
    return { ok: true, postReview: body.postReview }
  })

  app.get('/api/admin/stats', async (request, reply) => {
    const admin = requireAdmin(request, reply)
    if (!admin) return
    const count = (sql: string): number =>
      Number((db.prepare(sql).get() as { count: number }).count)
    const blobRow = db
      .prepare('SELECT COUNT(*) AS count, COALESCE(SUM(size), 0) AS bytes FROM blobs')
      .get() as { count: number; bytes: number }

    return {
      ok: true,
      users: count('SELECT COUNT(*) AS count FROM users'),
      assets: count('SELECT COUNT(*) AS count FROM assets WHERE deleted_at IS NULL'),
      posts: count('SELECT COUNT(*) AS count FROM posts'),
      pendingPosts: count("SELECT COUNT(*) AS count FROM posts WHERE status = 'pending'"),
      hiddenPosts: count("SELECT COUNT(*) AS count FROM posts WHERE status = 'hidden'"),
      comments: count("SELECT COUNT(*) AS count FROM comments WHERE status = 'visible'"),
      reports: count("SELECT COUNT(*) AS count FROM reports WHERE status = 'open'"),
      postItems: count('SELECT COUNT(*) AS count FROM post_items'),
      blobCount: Number(blobRow.count),
      blobBytes: Number(blobRow.bytes)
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
    if (!report) return reply.code(404).send({ ok: false, error: '举报不存在' })
    if (report.status !== 'open') return { ok: true }

    const now = Date.now()
    if (body.action === 'hide') {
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
      db.prepare(
        `UPDATE reports SET status = 'resolved', resolved_at = ?, resolved_by = ?
         WHERE id = ? AND status = 'open'`
      ).run(now, admin.id, report.id)
    }

    return { ok: true }
  })

  app.get('/share/:id/comments', async (request, reply) => {
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post || post.status !== 'published') {
      return reply.code(404).send({ ok: false, error: '分享不存在或已隐藏' })
    }
    reply.header('Cache-Control', 'no-store')
    return { ok: true, items: publicComments(post.id) }
  })

  app.post('/share/:id/comments', async (request, reply) => {
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post || post.status !== 'published') {
      return reply.code(404).send({ ok: false, error: '分享不存在或已隐藏' })
    }
    const body = parseZod(guestCommentSchema, request.body, reply)
    if (!body) return
    if (!allowGuestComment(request.ip)) {
      return reply.code(429).send({ ok: false, error: '评论太频繁，请稍后再试' })
    }

    const id = randomUUID()
    const now = Date.now()
    db.prepare(
      `INSERT INTO comments (id, post_id, user_id, author_name, content, status, created_at)
       VALUES (?, ?, '', ?, ?, 'visible', ?)`
    ).run(id, post.id, body.name, body.content, now)
    db.prepare('UPDATE posts SET comment_count = comment_count + 1 WHERE id = ?').run(post.id)

    return {
      ok: true,
      comment: { id, content: body.content, createdAt: now, authorName: body.name }
    }
  })

  app.get('/share/:id', async (request, reply) => {
    const postId = String((request.params as { id?: string }).id ?? '')
    const post = getPost(postId)
    if (!post || post.status !== 'published') {
      reply.header('Content-Type', 'text/html; charset=utf-8')
      return reply
        .code(404)
        .send(
          '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>分享不存在</title><body style="font-family:system-ui,sans-serif;padding:48px;text-align:center;color:#c45c4a"><h1>分享不存在或已隐藏</h1></body></html>'
        )
    }

    const items = getPostItems(post.id).filter((item) => existsSync(item.blob_path))
    const author = postAuthor(post)
    const tags = parseStringArray(post.tags)
    const base = `${request.protocol}://${request.headers.host ?? ''}`
    const imageBase = config.cdnBaseUrl || base
    const first = items[0]
    const imageUrl = first ? `${imageBase}/share/${post.id}/image/${first.id}` : ''
    const date = new Date(Number(post.created_at)).toLocaleString('zh-CN')
    const figures = items
      .map(
        (item) =>
          `<figure><img src="${imageBase}/share/${post.id}/image/${item.id}" alt="${escapeHtml(
            item.name
          )}" loading="lazy" /></figure>`
      )
      .join('')
    const tagHtml = tags.map((tag) => `<span>${escapeHtml(tag)}</span>`).join('')
    const comments = publicComments(post.id)
    const commentHtml = comments.length
      ? comments
          .map(
            (comment) =>
              `<div class="comment"><div class="comment-meta"><strong>${escapeHtml(
                comment.authorName
              )}</strong><span>${escapeHtml(
                new Date(comment.createdAt).toLocaleString('zh-CN')
              )}</span></div><p>${
                comment.replyToName
                  ? `<span class="reply-to">回复 @${escapeHtml(comment.replyToName)}</span>`
                  : ''
              }${escapeHtml(comment.content)}</p></div>`
          )
          .join('')
      : '<p class="comment-empty">还没有评论，来抢沙发。</p>'

    reply.header('Cache-Control', 'no-store')
    reply.header('Content-Type', 'text/html; charset=utf-8')
    return reply.send(`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(post.title)} · HappyEmoji</title>
<meta property="og:title" content="${escapeHtml(post.title)}" />
<meta property="og:description" content="${escapeHtml(post.description || '来自 HappyEmoji 社区的表情分享')}" />
${imageUrl ? `<meta property="og:image" content="${escapeHtml(imageUrl)}" />` : ''}
<style>
  :root { color-scheme: light; }
  body { margin: 0; padding: 32px 16px 56px; background: #f7f4ee; color: #2f2a24; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 880px; margin: 0 auto; }
  .brand { color: #c45c4a; font-size: 12px; letter-spacing: .18em; font-weight: 700; margin-bottom: 14px; }
  h1 { font-size: 28px; line-height: 1.3; margin: 0 0 8px; }
  .meta { color: #8d8578; font-size: 13px; margin-bottom: 14px; }
  .desc { color: #5b544a; line-height: 1.65; margin: 0 0 16px; white-space: pre-wrap; }
  .tags { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 22px; }
  .tags span { padding: 3px 9px; border: 1px solid #e3dccf; border-radius: 999px; background: #fffdf8; font-size: 12px; color: #6b6355; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 12px; }
  figure { margin: 0; padding: 10px; border: 1px solid #e3dccf; border-radius: 12px; background: #fffdf8; display: flex; align-items: center; justify-content: center; min-height: 160px; }
  img { max-width: 100%; max-height: 360px; object-fit: contain; }
  .comments { margin-top: 30px; padding-top: 20px; border-top: 1px solid #e3dccf; }
  .comments h2 { margin: 0 0 12px; font-size: 16px; }
  .comments h2 span { color: #a39c8f; font-weight: 400; font-size: 13px; }
  .comment { padding: 10px 0; border-bottom: 1px dashed #e7dfd2; }
  .comment-meta { display: flex; justify-content: space-between; gap: 10px; margin-bottom: 4px; color: #8d8578; font-size: 12px; }
  .comment-meta strong { color: #5b544a; }
  .comment p { margin: 0; line-height: 1.6; font-size: 13.5px; white-space: pre-wrap; word-break: break-word; }
  .reply-to { color: #c45c4a; margin-right: 4px; }
  .comment-empty { color: #a39c8f; font-size: 13px; }
  .comment-form { display: grid; gap: 8px; margin-top: 16px; }
  .comment-form input, .comment-form textarea { width: 100%; padding: 9px 11px; border: 1px solid #e3dccf; border-radius: 9px; background: #fffdf8; color: #2f2a24; font: inherit; }
  .comment-form textarea { min-height: 76px; resize: vertical; }
  .comment-form button { justify-self: start; padding: 8px 18px; border: 0; border-radius: 9px; background: #c45c4a; color: #fff; font: inherit; font-size: 13px; cursor: pointer; }
  .comment-form button:disabled { opacity: .6; cursor: default; }
  #comment-status { min-height: 16px; margin: 0; color: #a06c10; font-size: 12px; }
  footer { margin-top: 28px; color: #a39c8f; font-size: 12px; }
</style>
</head>
<body>
<main>
  <div class="brand">HAPPYEMOJI COMMUNITY</div>
  <h1>${escapeHtml(post.title)}</h1>
  <div class="meta">${escapeHtml(author.displayName)} · ${escapeHtml(date)} · ${items.length} 张</div>
  ${post.description ? `<p class="desc">${escapeHtml(post.description)}</p>` : ''}
  <div class="tags">${tagHtml}</div>
  <div class="grid">${figures}</div>
  <section class="comments">
    <h2>评论 <span>${comments.length}</span></h2>
    <div id="comment-list">${commentHtml}</div>
    <form class="comment-form" id="comment-form">
      <input id="comment-name" maxlength="20" placeholder="你的昵称" autocomplete="off" />
      <textarea id="comment-content" maxlength="500" placeholder="说点什么…"></textarea>
      <button type="submit" id="comment-submit">发表评论</button>
      <p id="comment-status"></p>
    </form>
  </section>
  <footer>这条分享来自 HappyEmoji 社区；链接公开可访问，隐藏帖子会自动失效。</footer>
</main>
<script>
(function () {
  var form = document.getElementById('comment-form')
  var nameInput = document.getElementById('comment-name')
  var contentInput = document.getElementById('comment-content')
  var status = document.getElementById('comment-status')
  var submit = document.getElementById('comment-submit')
  try { nameInput.value = localStorage.getItem('happyemoji-comment-name') || '' } catch (error) {}
  form.addEventListener('submit', function (event) {
    event.preventDefault()
    var name = nameInput.value.trim()
    var content = contentInput.value.trim()
    if (!name || !content) {
      status.textContent = '昵称和评论都不能为空'
      return
    }
    submit.disabled = true
    status.textContent = '发送中…'
    fetch(location.pathname.replace(/\\/+$/, '') + '/comments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name, content: content })
    }).then(function (response) {
      return response.json().catch(function () { return {} }).then(function (payload) {
        if (!response.ok || !payload.ok) throw new Error(payload.error || '发送失败')
        try { localStorage.setItem('happyemoji-comment-name', name) } catch (error) {}
        location.reload()
      })
    }).catch(function (error) {
      status.textContent = error && error.message ? error.message : '发送失败'
      submit.disabled = false
    })
  })
})()
</script>
</body>
</html>`)
  })

  app.get('/share/:id/image/:itemId', async (request, reply) => {
    const postId = String((request.params as { id?: string }).id ?? '')
    const itemId = String((request.params as { itemId?: string }).itemId ?? '')
    const post = getPost(postId)
    if (!post || post.status !== 'published') {
      return reply.code(404).send({ ok: false, error: '分享不存在或已隐藏' })
    }
    const item = db
      .prepare('SELECT * FROM post_items WHERE id = ? AND post_id = ?')
      .get(itemId, postId) as PostItemRow | undefined
    if (!item || !existsSync(item.blob_path)) {
      return reply.code(404).send({ ok: false, error: '图片不存在' })
    }
    reply.header('Content-Type', mimeForFormat(item.format))
    reply.header('Cache-Control', 'public, max-age=3600')
    return reply.send(createReadStream(item.blob_path))
  })
}

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: true,
    bodyLimit: config.maxJsonBytes
  })

  await app.register(cors, {
    origin: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
  })

  app.addContentTypeParser(
    'application/octet-stream',
    { parseAs: 'buffer', bodyLimit: config.maxBlobBytes },
    (_request, body, done) => done(null, body)
  )

  app.get('/api/health', async () => ({ ok: true, app: 'HappyEmoji', version: 1 }))

  registerAuthRoutes(app)
  registerSyncRoutes(app)
  registerCommunityRoutes(app)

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
      error: status >= 500 ? '服务器错误，请稍后重试' : message
    })
  })

  return app
}

export type { FastifyRequest, FastifyReply }
