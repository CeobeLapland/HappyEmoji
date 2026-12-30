import { randomUUID } from 'node:crypto'
import { createReadStream, existsSync, statSync } from 'node:fs'
import type { Readable } from 'node:stream'
import type { FastifyInstance } from 'fastify'
import {
  bumpRevision,
  db,
  getBlob,
  getRevision,
  getUser,
  transaction,
  type AssetRow,
  type CollectionRow,
  type SyncLogRow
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
  type ConflictMeta
} from '../helpers.js'
import { HttpError, quotaLimitForUser, saveBlobFromStream } from '../storage.js'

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
      .all(userId, since) as { hash: string; deleted_at: number; rev: number }[]
    const hashRows = db
      .prepare('SELECT hash FROM assets WHERE user_id = ? AND deleted_at IS NULL')
      .all(userId) as { hash: string }[]

    const tombstones = new Map<string, { hash: string; deletedAt: number }>()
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
    const user = getUser(payload.uid)
    if (!user) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')

    const hash = String((request.params as { hash?: string }).hash ?? '').toLowerCase()
    if (!/^[a-f0-9]{64}$/.test(hash)) {
      return sendError(reply, 400, 'INVALID_HASH', 'hash 不合法')
    }

    const body = request.body as Readable | undefined
    if (!body || typeof (body as Readable)[Symbol.asyncIterator] !== 'function') {
      return sendError(reply, 400, 'EMPTY_BODY', '没有收到文件内容')
    }
    const contentLengthHeader = request.headers['content-length']
    const contentLength =
      typeof contentLengthHeader === 'string' && /^\d+$/.test(contentLengthHeader)
        ? Number(contentLengthHeader)
        : null

    try {
      const result = await saveBlobFromStream({
        userId: user.id,
        hash,
        stream: body,
        contentLength,
        quotaBytes: quotaLimitForUser(user),
        log: request.log
      })
      return { ok: true, hash, size: result.size, deduped: result.deduped }
    } catch (error) {
      if (error instanceof HttpError) {
        return sendError(reply, error.status, error.code, error.message)
      }
      request.log.error(error)
      return sendError(reply, 500, 'UPLOAD_FAILED', '上传失败，请稍后重试')
    }
  })

  app.get('/api/sync/blobs/:hash', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return

    const hash = String((request.params as { hash?: string }).hash ?? '').toLowerCase()
    const blob = getBlob(payload.uid, hash)
    if (!blob || !existsSync(blob.path)) {
      return sendError(reply, 404, 'BLOB_NOT_FOUND', '文件不存在')
    }
    let size = Number(blob.size)
    try {
      size = statSync(blob.path).size
    } catch {
      return sendError(reply, 404, 'BLOB_NOT_FOUND', '文件不存在')
    }

    reply.header('Content-Type', 'application/octet-stream')
    reply.header('Content-Length', String(size))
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

    // 整批补丁放进一个事务：一次预取现有资产 / 合集 / 墓碑 / blob，全部变更共用一次修订号
    transaction(() => {
      let batchRevision = 0
      const revOf = (): number => {
        if (batchRevision === 0) batchRevision = bumpRevision(userId)
        return batchRevision
      }

      const assetsByHash = new Map<string, AssetRow>()
      for (const row of db
        .prepare('SELECT * FROM assets WHERE user_id = ?')
        .all(userId) as AssetRow[]) {
        assetsByHash.set(row.hash, row)
      }
      const tombstonesByHash = new Map<string, number>()
      for (const row of db
        .prepare('SELECT hash, deleted_at FROM tombstones WHERE user_id = ?')
        .all(userId) as { hash: string; deleted_at: number }[]) {
        tombstonesByHash.set(row.hash, Number(row.deleted_at))
      }
      const blobsByHash = new Map<string, { size: number }>()
      for (const row of db
        .prepare('SELECT hash, size FROM blobs WHERE user_id = ?')
        .all(userId) as { hash: string; size: number }[]) {
        blobsByHash.set(row.hash, { size: Number(row.size) })
      }
      const collectionsById = new Map<string, CollectionRow>()
      for (const row of db
        .prepare('SELECT * FROM collections WHERE user_id = ?')
        .all(userId) as CollectionRow[]) {
        collectionsById.set(row.id, row)
      }

      const updateAssetDeleted = db.prepare(
        'UPDATE assets SET deleted_at = ?, rev = ? WHERE user_id = ? AND hash = ?'
      )
      const upsertTombstone = db.prepare(
        `INSERT INTO tombstones (user_id, hash, deleted_at, rev)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id, hash) DO UPDATE SET
           deleted_at = excluded.deleted_at,
           rev = excluded.rev`
      )
      const deleteTombstone = db.prepare(
        'DELETE FROM tombstones WHERE user_id = ? AND hash = ?'
      )
      const updateAsset = db.prepare(
        `UPDATE assets SET
           name = ?, type = ?, format = ?, width = ?, height = ?, bytes = ?,
           favorite = ?, tags = ?, note = ?, ocr_text = COALESCE(?, ocr_text), collection_ids = ?,
           manual_order = ?, created_at = ?, updated_at = ?, deleted_at = NULL, rev = ?
         WHERE user_id = ? AND hash = ?`
      )
      const insertAsset = db.prepare(
        `INSERT INTO assets (
           id, user_id, hash, name, type, format, width, height, bytes,
           favorite, tags, note, ocr_text, collection_ids, manual_order,
           created_at, updated_at, deleted_at, rev
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
      )
      const updateCollection = db.prepare(
        'UPDATE collections SET name = ?, parent_id = ?, rev = ? WHERE id = ? AND user_id = ?'
      )
      const insertCollection = db.prepare(
        'INSERT INTO collections (id, user_id, name, parent_id, created_at, rev) VALUES (?, ?, ?, ?, ?, ?)'
      )

      for (const tombstone of patch.tombstones) {
        const asset = assetsByHash.get(tombstone.hash)
        if (!asset) {
          const existingDeletedAt = tombstonesByHash.get(tombstone.hash)
          if (existingDeletedAt !== undefined && existingDeletedAt >= tombstone.deletedAt) continue
          upsertTombstone.run(userId, tombstone.hash, tombstone.deletedAt, revOf())
          tombstonesByHash.set(tombstone.hash, tombstone.deletedAt)
          deleted += 1
          continue
        }
        if (asset.deleted_at !== null) {
          if (Number(asset.deleted_at) < tombstone.deletedAt) {
            const rev = revOf()
            updateAssetDeleted.run(tombstone.deletedAt, rev, userId, tombstone.hash)
            asset.deleted_at = tombstone.deletedAt
            asset.rev = rev
            deleted += 1
          }
          continue
        }
        if (tombstone.deletedAt > Number(asset.updated_at)) {
          const rev = revOf()
          updateAssetDeleted.run(tombstone.deletedAt, rev, userId, tombstone.hash)
          asset.deleted_at = tombstone.deletedAt
          asset.rev = rev
          deleted += 1
        }
      }

      for (const meta of patch.assets) {
        const current = assetsByHash.get(meta.hash)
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
          const rev = revOf()
          const ocrText = typeof meta.ocrText === 'string' ? meta.ocrText : current.ocr_text
          const tagsJson = JSON.stringify(meta.tags ?? [])
          const collectionIdsJson = JSON.stringify(meta.collectionIds ?? [])
          const manualOrder =
            typeof meta.manualOrder === 'number' ? meta.manualOrder : current.manual_order ?? null
          updateAsset.run(
            meta.name,
            meta.type,
            meta.format,
            meta.width,
            meta.height,
            meta.bytes,
            meta.favorite ? 1 : 0,
            tagsJson,
            meta.note ?? '',
            typeof meta.ocrText === 'string' ? meta.ocrText : null,
            collectionIdsJson,
            manualOrder,
            meta.createdAt,
            remoteStamp,
            rev,
            userId,
            meta.hash
          )
          deleteTombstone.run(userId, meta.hash)
          tombstonesByHash.delete(meta.hash)
          assetsByHash.set(meta.hash, {
            ...current,
            name: meta.name,
            type: meta.type,
            format: meta.format,
            width: meta.width,
            height: meta.height,
            bytes: meta.bytes,
            favorite: meta.favorite ? 1 : 0,
            tags: tagsJson,
            note: meta.note ?? '',
            ocr_text: ocrText,
            collection_ids: collectionIdsJson,
            manual_order: manualOrder,
            created_at: meta.createdAt,
            updated_at: remoteStamp,
            deleted_at: null,
            rev
          })

          if (wasDeleted) restored += 1
          else updated += 1
          continue
        }

        const blob = blobsByHash.get(meta.hash)
        if (!blob) {
          missingHashes.push(meta.hash)
          continue
        }

        const rev = revOf()
        const id = randomUUID()
        const bytes = meta.bytes || blob.size
        const tagsJson = JSON.stringify(meta.tags ?? [])
        const collectionIdsJson = JSON.stringify(meta.collectionIds ?? [])
        const ocrText = meta.ocrText ?? ''
        const manualOrder = typeof meta.manualOrder === 'number' ? meta.manualOrder : null
        insertAsset.run(
          id,
          userId,
          meta.hash,
          meta.name,
          meta.type,
          meta.format,
          meta.width,
          meta.height,
          bytes,
          meta.favorite ? 1 : 0,
          tagsJson,
          meta.note ?? '',
          ocrText,
          collectionIdsJson,
          manualOrder,
          meta.createdAt,
          remoteStamp,
          rev
        )
        deleteTombstone.run(userId, meta.hash)
        tombstonesByHash.delete(meta.hash)
        assetsByHash.set(meta.hash, {
          id,
          user_id: userId,
          hash: meta.hash,
          name: meta.name,
          type: meta.type,
          format: meta.format,
          width: meta.width,
          height: meta.height,
          bytes,
          favorite: meta.favorite ? 1 : 0,
          tags: tagsJson,
          note: meta.note ?? '',
          ocr_text: ocrText,
          collection_ids: collectionIdsJson,
          manual_order: manualOrder,
          created_at: meta.createdAt,
          updated_at: remoteStamp,
          deleted_at: null,
          rev
        })
        added += 1
      }

      for (const meta of patch.collections) {
        const parentId =
          typeof meta.parentId === 'string' ? meta.parentId.trim().slice(0, 80) : ''
        const existing = collectionsById.get(meta.id)
        if (existing) {
          if (existing.name !== meta.name || (existing.parent_id ?? '') !== parentId) {
            const rev = revOf()
            updateCollection.run(meta.name, parentId, rev, meta.id, userId)
            existing.name = meta.name
            existing.parent_id = parentId
            existing.rev = rev
            collections += 1
          }
          continue
        }
        const rev = revOf()
        insertCollection.run(meta.id, userId, meta.name, parentId, meta.createdAt, rev)
        collectionsById.set(meta.id, {
          id: meta.id,
          user_id: userId,
          name: meta.name,
          parent_id: parentId,
          created_at: meta.createdAt,
          rev
        })
        collections += 1
      }
    })

    purgeOrphanBlobs(userId)

    const revision = getRevision(userId)
    emitToUser(userId, 'sync', { revision }, { exceptDeviceId: payload.did })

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
    const revision = transaction(() => {
      let batchRevision = 0
      const revOf = (): number => {
        if (batchRevision === 0) batchRevision = bumpRevision(payload.uid)
        return batchRevision
      }
      for (const tombstone of body.tombstones) {
        if (applyTombstone(payload.uid, tombstone, revOf)) deleted += 1
      }
      return getRevision(payload.uid)
    })
    const purged = purgeOrphanBlobs(payload.uid)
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
    const user = getUser(payload.uid)
    if (!user) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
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
      quotaBytes: quotaLimitForUser(user)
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
