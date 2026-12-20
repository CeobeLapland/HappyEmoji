import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { FastifyInstance } from 'fastify'
import { config } from '../config.js'
import {
  bumpRevision,
  db,
  getAssetByHash,
  getBlob,
  getRevision,
  type AssetRow,
  type CollectionRow,
  type SyncLogRow,
  type TombstoneRow
} from '../db.js'
import { requireUser } from '../auth.js'
import { emitToUser } from '../events.js'
import {
  applyTombstone,
  metadataChanged,
  parseZod,
  patchSchema,
  purgeOrphanBlobs,
  rowToAsset,
  rowToCollection,
  sendError,
  stamp,
  syncDeleteSchema,
  syncLogSchema,
  type ConflictMeta,
  type TombstoneMeta
} from '../helpers.js'

export function registerSyncRoutes(app: FastifyInstance): void {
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
      return sendError(reply, 400, 'INVALID_HASH', 'hash 不合法')
    }

    const body = request.body
    if (!Buffer.isBuffer(body) || body.length === 0) {
      return sendError(reply, 400, 'EMPTY_BODY', '没有收到文件内容')
    }

    const actual = createHash('sha256').update(body).digest('hex')
    if (actual !== hash) {
      return sendError(reply, 400, 'HASH_MISMATCH', '文件 hash 校验失败')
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
      return sendError(reply, 404, 'BLOB_NOT_FOUND', '文件不存在')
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

    purgeOrphanBlobs(userId)

    const revision = getRevision(userId)
    emitToUser(
      userId,
      'sync',
      { revision },
      { exceptDeviceId: payload.did }
    )

    return {
      ok: true,
      updated,
      added,
      restored,
      deleted,
      collections,
      missingHashes,
      conflicts,
      revision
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
    const purged = purgeOrphanBlobs(payload.uid)
    const revision = getRevision(payload.uid)
    emitToUser(payload.uid, 'sync', { revision }, { exceptDeviceId: payload.did })
    return { ok: true, deleted, revision, purged: purged.removed }
  })

  app.post('/api/sync/gc', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const result = purgeOrphanBlobs(payload.uid)
    return { ok: true, removed: result.removed, bytes: result.bytes }
  })

  app.get('/api/sync/usage', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const userId = payload.uid
    const count = (sql: string): number =>
      Number((db.prepare(sql).get(userId) as { count: number }).count)
    const blobRow = db
      .prepare('SELECT COUNT(*) AS count, COALESCE(SUM(size), 0) AS bytes FROM blobs WHERE user_id = ?')
      .get(userId) as { count: number; bytes: number }

    return {
      ok: true,
      assets: count('SELECT COUNT(*) AS count FROM assets WHERE user_id = ? AND deleted_at IS NULL'),
      trashed: count('SELECT COUNT(*) AS count FROM assets WHERE user_id = ? AND deleted_at IS NOT NULL'),
      tombstones: Number(
        (
          db
            .prepare(
              `SELECT COUNT(*) AS count FROM (
                 SELECT hash FROM tombstones WHERE user_id = ?
                 UNION
                 SELECT hash FROM assets WHERE user_id = ? AND deleted_at IS NOT NULL
               )`
            )
            .get(userId, userId) as { count: number }
        ).count
      ),
      blobs: Number(blobRow.count),
      blobBytes: Number(blobRow.bytes),
      posts: count('SELECT COUNT(*) AS count FROM posts WHERE user_id = ?'),
      quotaBytes: config.storageQuotaBytes
    }
  })

  app.post('/api/sync/logs', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const body = parseZod(syncLogSchema, request.body, reply)
    if (!body) return

    const id = randomUUID()
    db.prepare(
      `INSERT INTO sync_logs (
         id, user_id, uploaded, downloaded, updated, deleted, conflicts, failed,
         duration_ms, device_name, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      payload.uid,
      body.uploaded,
      body.downloaded,
      body.updated,
      body.deleted,
      body.conflicts,
      body.failed,
      body.durationMs,
      body.deviceName ?? '',
      Date.now()
    )
    db.prepare(
      `DELETE FROM sync_logs WHERE user_id = ? AND id NOT IN (
         SELECT id FROM sync_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 100
       )`
    ).run(payload.uid, payload.uid)
    return { ok: true, id }
  })

  app.get('/api/sync/logs', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const limit = Math.min(
      Math.max(Number((request.query as { limit?: string }).limit) || 10, 1),
      50
    )
    const rows = db
      .prepare('SELECT * FROM sync_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(payload.uid, limit) as SyncLogRow[]
    return {
      ok: true,
      items: rows.map((row) => ({
        id: row.id,
        uploaded: Number(row.uploaded),
        downloaded: Number(row.downloaded),
        updated: Number(row.updated),
        deleted: Number(row.deleted),
        conflicts: Number(row.conflicts),
        failed: Number(row.failed),
        durationMs: Number(row.duration_ms),
        deviceName: row.device_name,
        createdAt: Number(row.created_at)
      }))
    }
  })
}
