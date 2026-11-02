import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify'
import cors from '@fastify/cors'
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
  type TombstoneRow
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

function stamp(meta: { updatedAt?: number; createdAt?: number }): number {
  return Number(meta.updatedAt) || Number(meta.createdAt) || 0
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
    const user = {
      id: randomUUID(),
      username,
      password_hash: hashPassword(body.password),
      display_name: body.displayName ?? body.username,
      role: 'user',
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
      .prepare('SELECT * FROM collections WHERE user_id = ? AND rev > ? ORDER BY rev ASC')
      .all(userId, since) as CollectionRow[]
    const tombstoneRows = db
      .prepare('SELECT * FROM tombstones WHERE user_id = ? AND rev > ? ORDER BY rev ASC')
      .all(userId, since) as TombstoneRow[]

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
      tombstones: Array.from(tombstones.values())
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

    for (const tombstone of patch.tombstones) {
      const asset = getAssetByHash(userId, tombstone.hash)
      if (!asset) {
        if (upsertTombstone(userId, tombstone.hash, tombstone.deletedAt)) deleted += 1
        continue
      }

      if (asset.deleted_at !== null) {
        if (Number(asset.deleted_at) < tombstone.deletedAt) {
          db.prepare('UPDATE assets SET deleted_at = ?, rev = ? WHERE user_id = ? AND hash = ?').run(
            tombstone.deletedAt,
            bumpRevision(userId),
            userId,
            tombstone.hash
          )
        }
        continue
      }

      if (tombstone.deletedAt > Number(asset.updated_at)) {
        db.prepare('UPDATE assets SET deleted_at = ?, rev = ? WHERE user_id = ? AND hash = ?').run(
          tombstone.deletedAt,
          bumpRevision(userId),
          userId,
          tombstone.hash
        )
        deleted += 1
      }
    }

    for (const meta of patch.assets) {
      const current = getAssetByHash(userId, meta.hash)
      const remoteStamp = stamp(meta)

      if (current) {
        if (current.deleted_at !== null && remoteStamp <= Number(current.deleted_at)) continue
        if (current.deleted_at === null && remoteStamp <= Number(current.updated_at)) continue

        const wasDeleted = current.deleted_at !== null
        db.prepare(
          `UPDATE assets SET
             name = ?, type = ?, format = ?, width = ?, height = ?, bytes = ?,
             favorite = ?, tags = ?, note = ?, collection_ids = ?,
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
           favorite, tags, note, collection_ids, created_at, updated_at, deleted_at, rev
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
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
      revision: getRevision(userId)
    }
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

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: true,
    bodyLimit: config.maxJsonBytes
  })

  await app.register(cors, {
    origin: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'OPTIONS'],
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
