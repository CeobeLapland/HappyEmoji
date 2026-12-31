import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import type { LanMetadataPatch, LanMetadataResult, LanTombstone } from '@shared/types'
import {
  clearLibrary,
  deleteTombstone,
  findByHash,
  getOriginal,
  getThumb,
  listAssets,
  listCollections,
  listDeletedAssets,
  listTombstones,
  putAsset,
  recordTombstone,
  saveAsset,
  saveCollection,
  saveConflict
} from './db'
import { makeThumbnail } from './image'
import {
  clearAiCardTombstones,
  mergeAiCards,
  readAiCards,
  writeAiCards,
  type AiCharacterCard
} from './aiCards'
import { assetStamp, conflictMetaFromAsset, conflictMetaFromRemote, metadataDiffers } from './sync'
import type { Asset, Collection } from './types'

type BackupManifest = {
  version: 1
  exportedAt: number
  assets: Asset[]
  collections: Collection[]
  tombstones?: LanTombstone[]
  // AI 工坊角色卡（旧备份可能没有）
  aiCards?: AiCharacterCard[]
}

export type RestoreResult = {
  added: number
  restored: number
  skipped: number
  failed: number
  collections: number
  // 本次从备份合并进来 / 更新的角色卡数量
  cards: number
}

export type RestoreOptions = {
  /** 先清空本地图库、回收站、草稿、墓碑与冲突副本，再用备份重建 */
  replace?: boolean
}

const MIME_BY_FORMAT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp'
}

function mimeFor(format: string): string {
  return MIME_BY_FORMAT[format.toLowerCase()] ?? 'application/octet-stream'
}

export function backupFileName(): string {
  const date = new Date()
  const stamp = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')
  ].join('-')
  return `HappyEmoji-备份-${stamp}.zip`
}

export async function createBackup(onlyHashes?: Set<string>): Promise<Uint8Array> {
  const [assets, collections] = await Promise.all([listAssets(), listCollections()])
  const files: Record<string, Uint8Array> = {}
  const exportedAssets: Asset[] = []

  for (const asset of assets) {
    if (onlyHashes && !onlyHashes.has(asset.hash)) continue
    const original = await getOriginal(asset.id)
    if (!original) continue

    const format = (asset.format || 'png').toLowerCase()
    files[`images/${asset.id}.${format}`] = new Uint8Array(await original.arrayBuffer())

    const thumb = await getThumb(asset.id)
    if (thumb) {
      files[`thumbs/${asset.id}.webp`] = new Uint8Array(await thumb.arrayBuffer())
    }

    exportedAssets.push(asset)
  }

  const manifest: BackupManifest = {
    version: 1,
    exportedAt: Date.now(),
    assets: exportedAssets,
    collections,
    // 只有整库备份才带角色卡；按 hash 增量拉取（LAN 互传补图）不混入
    ...(onlyHashes ? {} : { aiCards: readAiCards() })
  }
  files['manifest.json'] = strToU8(JSON.stringify(manifest))

  return zipSync(files, { level: 6 })
}

export async function createManifest(): Promise<Uint8Array> {
  const [assets, collections, tombstones] = await Promise.all([
    listAssets(),
    listCollections(),
    listTombstones()
  ])
  const manifest: BackupManifest = {
    version: 1,
    exportedAt: Date.now(),
    assets,
    collections,
    tombstones
  }
  return strToU8(JSON.stringify(manifest))
}

function resolveCollectionParentId(
  parentId: string | null | undefined,
  selfId: string,
  remoteIdToLocalId: Map<string, string>,
  localById: Map<string, Collection>
): string | null {
  if (!parentId) return null
  const mapped = remoteIdToLocalId.get(parentId) ?? (localById.has(parentId) ? parentId : null)
  if (!mapped || mapped === selfId) return null
  let cursor: string | null = mapped
  const seen = new Set<string>()
  while (cursor) {
    if (cursor === selfId || seen.has(cursor)) return null
    seen.add(cursor)
    cursor = localById.get(cursor)?.parentId ?? null
  }
  return mapped
}

export async function applyMetadataPatch(
  patch: LanMetadataPatch,
  options: { saveConflicts?: boolean } = {}
): Promise<LanMetadataResult> {
  const existingCollections = await listCollections()
  const collectionByName = new Map(existingCollections.map((item) => [item.name, item]))
  const localById = new Map(existingCollections.map((item) => [item.id, item]))
  const validCollectionIds = new Set(localById.keys())
  const collectionIdMap = new Map<string, string>()
  const createdCollectionIds = new Set<string>()
  let collections = 0

  for (const collection of patch.collections ?? []) {
    if (!collection || !collection.name) continue
    const existing = collectionByName.get(collection.name)
    if (existing) {
      collectionIdMap.set(collection.id, existing.id)
      continue
    }

    let id = collection.id || crypto.randomUUID()
    if (localById.has(id)) id = crypto.randomUUID()

    const created: Collection = {
      id,
      name: collection.name,
      createdAt: Number(collection.createdAt) || Date.now(),
      parentId: null
    }
    await saveCollection(created)
    localById.set(id, created)
    validCollectionIds.add(id)
    collectionByName.set(created.name, created)
    collectionIdMap.set(collection.id, created.id)
    createdCollectionIds.add(id)
    collections += 1
  }

  // 第二遍解析父子关系：新建合集设置父级；旧版本无 parentId 的本地合集补一次父级
  for (const collection of patch.collections ?? []) {
    if (!collection || !collection.name) continue
    const localId = collectionIdMap.get(collection.id)
    if (!localId) continue
    const local = localById.get(localId)
    if (!local) continue
    const isNew = createdCollectionIds.has(localId)
    if (!isNew && local.parentId !== undefined) continue
    const parentId = resolveCollectionParentId(
      collection.parentId,
      localId,
      collectionIdMap,
      localById
    )
    if ((local.parentId ?? null) !== parentId) {
      local.parentId = parentId
      await saveCollection({ ...local })
    }
  }

  let updated = 0
  let deleted = 0
  let restored = 0
  let conflicts = 0

  for (const tombstone of patch.tombstones ?? []) {
    if (!tombstone || !tombstone.hash) continue
    const local = await findByHash(tombstone.hash)
    const deletedAt = Number(tombstone.deletedAt) || Date.now()

    if (!local) {
      await recordTombstone(tombstone.hash, deletedAt)
      continue
    }

    if (local.deletedAt !== undefined) {
      if (local.deletedAt < deletedAt) {
        await putAsset({ ...local, deletedAt })
        await recordTombstone(tombstone.hash, deletedAt)
      }
      continue
    }

    if (deletedAt > assetStamp(local)) {
      await putAsset({ ...local, deletedAt, updatedAt: assetStamp(local) })
      await recordTombstone(tombstone.hash, deletedAt)
      deleted += 1
    }
  }

  for (const meta of patch.assets ?? []) {
    if (!meta || !meta.hash) continue
    const local = await findByHash(meta.hash)
    if (!local) continue

    const remoteStamp = assetStamp(meta)
    const collectionIds = Array.from(
      new Set(
        (meta.collectionIds ?? [])
          .map((collectionId) => collectionIdMap.get(collectionId) ?? collectionId)
          .filter((collectionId) => validCollectionIds.has(collectionId))
      )
    )

    if (local.deletedAt !== undefined) {
      if (remoteStamp <= local.deletedAt) continue

      const next: Asset = {
        ...local,
        name: meta.name || local.name,
        favorite: Boolean(meta.favorite),
        tags: Array.isArray(meta.tags) ? meta.tags : [],
        note: typeof meta.note === 'string' ? meta.note : '',
        ocrText: typeof meta.ocrText === 'string' ? meta.ocrText : local.ocrText,
        collectionIds,
        manualOrder:
          typeof meta.manualOrder === 'number' ? meta.manualOrder : local.manualOrder,
        updatedAt: remoteStamp
      }
      delete next.deletedAt
      await putAsset(next)
      await deleteTombstone(meta.hash)
      restored += 1
      continue
    }

    if (remoteStamp <= assetStamp(local)) {
      if (options.saveConflicts && metadataDiffers(local, meta)) {
        const saved = await saveConflict({
          hash: meta.hash,
          client: conflictMetaFromAsset(local),
          server: conflictMetaFromRemote(meta),
          detectedAt: Date.now(),
          source: 'lan'
        })
        if (saved) conflicts += 1
      }
      continue
    }

    await putAsset({
      ...local,
      name: meta.name || local.name,
      favorite: Boolean(meta.favorite),
      tags: Array.isArray(meta.tags) ? meta.tags : [],
      note: typeof meta.note === 'string' ? meta.note : '',
      ocrText: typeof meta.ocrText === 'string' ? meta.ocrText : local.ocrText,
      collectionIds,
      manualOrder:
        typeof meta.manualOrder === 'number' ? meta.manualOrder : local.manualOrder,
      updatedAt: remoteStamp
    })
    await deleteTombstone(meta.hash)
    updated += 1
  }

  return { updated, collections, deleted, restored, conflicts }
}

export async function restoreBackup(
  data: Uint8Array,
  options: RestoreOptions = {}
): Promise<RestoreResult> {
  const files = unzipSync(data)
  const manifestBytes = files['manifest.json']
  if (!manifestBytes) throw new Error('备份缺少 manifest.json')

  const manifest = JSON.parse(strFromU8(manifestBytes)) as BackupManifest
  if (manifest.version !== 1 || !Array.isArray(manifest.assets)) {
    throw new Error('备份版本不支持')
  }

  if (options.replace) {
    for (const meta of manifest.assets) {
      const format = (meta?.format || 'png').toLowerCase()
      if (!meta?.id || !meta.hash || !files[`images/${meta.id}.${format}`]) {
        throw new Error('备份缺少图片文件，已取消替换，本地图库未改动')
      }
    }
    await clearLibrary()
    // 整库替换时角色卡也按备份重建（旧备份没有角色卡则清空本机角色卡）
    writeAiCards([])
    clearAiCardTombstones()
  }

  // 角色卡：按 id 合并（updatedAt 新的覆盖旧的；老备份没有 aiCards 字段时不动本机；replace 模式前面已清空再按备份重建）
  let cards = 0
  if (Array.isArray(manifest.aiCards) && manifest.aiCards.length > 0) {
    const merged = mergeAiCards(manifest.aiCards)
    cards = merged.added + merged.updated
  }

  const existingCollections = await listCollections()
  const collectionByName = new Map(existingCollections.map((item) => [item.name, item]))
  const localById = new Map(existingCollections.map((item) => [item.id, item]))
  const validCollectionIds = new Set(localById.keys())
  const collectionIdMap = new Map<string, string>()
  const createdCollectionIds = new Set<string>()
  let addedCollections = 0

  for (const collection of manifest.collections ?? []) {
    if (!collection || !collection.name) continue
    const existing = collectionByName.get(collection.name)
    if (existing) {
      collectionIdMap.set(collection.id, existing.id)
      continue
    }

    let id = collection.id || crypto.randomUUID()
    if (localById.has(id)) id = crypto.randomUUID()

    const created: Collection = {
      id,
      name: collection.name,
      createdAt: Number(collection.createdAt) || Date.now(),
      parentId: null
    }
    await saveCollection(created)
    localById.set(id, created)
    validCollectionIds.add(id)
    collectionByName.set(created.name, created)
    collectionIdMap.set(collection.id, created.id)
    createdCollectionIds.add(id)
    addedCollections += 1
  }

  for (const collection of manifest.collections ?? []) {
    if (!collection || !collection.name) continue
    const localId = collectionIdMap.get(collection.id)
    if (!localId) continue
    const local = localById.get(localId)
    if (!local) continue
    const isNew = createdCollectionIds.has(localId)
    if (!isNew && local.parentId !== undefined) continue
    const parentId = resolveCollectionParentId(
      collection.parentId,
      localId,
      collectionIdMap,
      localById
    )
    if ((local.parentId ?? null) !== parentId) {
      local.parentId = parentId
      await saveCollection({ ...local })
    }
  }

  const [activeAssets, deletedAssets] = await Promise.all([listAssets(), listDeletedAssets()])
  const existingByHash = new Map(
    [...activeAssets, ...deletedAssets].map((asset) => [asset.hash, asset])
  )
  const usedAssetIds = new Set([...activeAssets, ...deletedAssets].map((asset) => asset.id))

  let added = 0
  let restored = 0
  let skipped = 0
  let failed = 0

  for (const meta of manifest.assets) {
    if (!meta || !meta.hash) {
      failed += 1
      continue
    }

    const existing = existingByHash.get(meta.hash)
    if (existing) {
      if (existing.deletedAt === undefined) {
        skipped += 1
        continue
      }
      if (assetStamp(meta) <= existing.deletedAt) {
        skipped += 1
        continue
      }

      try {
        const collectionIds = Array.from(
          new Set(
            (meta.collectionIds ?? [])
              .map((collectionId) => collectionIdMap.get(collectionId) ?? collectionId)
              .filter((collectionId) => validCollectionIds.has(collectionId))
          )
        )
        const next: Asset = {
          ...existing,
          name: meta.name || existing.name,
          favorite: Boolean(meta.favorite),
          tags: Array.isArray(meta.tags) ? meta.tags : [],
          note: typeof meta.note === 'string' ? meta.note : '',
          collectionIds,
          manualOrder:
            typeof meta.manualOrder === 'number' ? meta.manualOrder : existing.manualOrder,
          updatedAt: assetStamp(meta)
        }
        delete next.deletedAt
        await putAsset(next)
        await deleteTombstone(meta.hash)
        existingByHash.set(meta.hash, next)
        restored += 1
      } catch {
        failed += 1
      }
      continue
    }

    try {
      const format = (meta.format || 'png').toLowerCase()
      const originalBytes = files[`images/${meta.id}.${format}`]
      if (!originalBytes) {
        failed += 1
        continue
      }

      const original = new Blob([new Uint8Array(originalBytes)], {
        type: mimeFor(format)
      })

      let thumbBlob: Blob
      const thumbBytes = files[`thumbs/${meta.id}.webp`]
      if (thumbBytes) {
        thumbBlob = new Blob([new Uint8Array(thumbBytes)], { type: 'image/webp' })
      } else {
        thumbBlob = (await makeThumbnail(original)).thumb
      }

      let id = meta.id || crypto.randomUUID()
      if (usedAssetIds.has(id)) id = crypto.randomUUID()

      const collectionIds = Array.from(
        new Set(
          (meta.collectionIds ?? [])
            .map((collectionId) => collectionIdMap.get(collectionId) ?? collectionId)
            .filter((collectionId) => validCollectionIds.has(collectionId))
        )
      )

      const asset: Asset = {
        ...meta,
        id,
        name: meta.name || '未命名',
        type: meta.type === 'animated' ? 'animated' : 'static',
        format,
        width: Number(meta.width) || 0,
        height: Number(meta.height) || 0,
        bytes: original.size,
        hash: meta.hash,
        createdAt: Number(meta.createdAt) || Date.now(),
        updatedAt: Number(meta.updatedAt) || Number(meta.createdAt) || Date.now(),
        favorite: Boolean(meta.favorite),
        tags: Array.isArray(meta.tags) ? meta.tags : [],
        note: typeof meta.note === 'string' ? meta.note : '',
        ocrText: typeof meta.ocrText === 'string' ? meta.ocrText : undefined,
        collectionIds,
        manualOrder: typeof meta.manualOrder === 'number' ? meta.manualOrder : undefined
      }
      delete asset.deletedAt

      await saveAsset(asset, original, thumbBlob)
      await deleteTombstone(asset.hash)
      existingByHash.set(asset.hash, asset)
      usedAssetIds.add(id)
      added += 1
    } catch {
      failed += 1
    }
  }

  return { added, restored, skipped, failed, collections: addedCollections, cards }
}
