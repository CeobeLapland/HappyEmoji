import type {
  LanAssetMeta,
  LanCollectionMeta,
  LanMetadataPatch,
  LanTombstone
} from '@shared/types'
import { applyMetadataPatch } from './backup'
import { syncCloudCards } from './cardsSync'
import {
  deleteTombstone,
  findByHash,
  getOriginal,
  listAssets,
  listCollections,
  listDeletedAssets,
  listTombstones,
  putAsset,
  saveAsset,
  saveConflict
} from './db'
import { makeThumbnail, sha256Hex } from './image'
import {
  deleteCloudTombstones,
  downloadCloudBlob,
  fetchCloudManifest,
  postCloudMetadata,
  readCollectionDeletions,
  readLastCloudRev,
  readLastCloudSync,
  uploadCloudBlob,
  type CloudSession
} from './cloud'
import {
  assetStamp,
  computeCloudDiff,
  conflictMetaFromAsset,
  conflictMetaFromRemote,
  metadataDiffers,
  tombstoneStamp
} from './sync'
import type { Asset } from './types'

export type CloudSyncResult = {
  revision: number
  downloaded: number
  uploaded: number
  added: number
  updated: number
  restored: number
  deleted: number
  collections: number
  conflicts: number
  failed: number
  // 本次同步角色卡（AI 工坊）变更数量：新增 + 修改 + 删除
  cards: number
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

function toLanMeta(asset: Asset): LanAssetMeta {
  return {
    id: asset.id,
    hash: asset.hash,
    name: asset.name,
    type: asset.type,
    format: asset.format,
    width: asset.width,
    height: asset.height,
    bytes: asset.bytes,
    createdAt: asset.createdAt,
    updatedAt: asset.updatedAt,
    favorite: asset.favorite,
    tags: asset.tags,
    note: asset.note,
    ocrText: asset.ocrText,
    collectionIds: asset.collectionIds,
    manualOrder: asset.manualOrder
  }
}

function toLanCollection(collection: {
  id: string
  name: string
  createdAt: number
  parentId?: string | null
}): LanCollectionMeta {
  return {
    id: collection.id,
    name: collection.name,
    createdAt: collection.createdAt,
    parentId: collection.parentId ?? null
  }
}

export async function syncCloud(
  session: CloudSession,
  onProgress: (message: string) => void = () => {}
): Promise<CloudSyncResult> {
  const { server, token } = session
  const activeBefore = await listAssets()
  const deletedBefore = await listDeletedAssets()
  const tombstonesBefore = await listTombstones()
  const blankLocal =
    activeBefore.length === 0 && deletedBefore.length === 0 && tombstonesBefore.length === 0
  const previousRev = readLastCloudRev(session)
  let since = previousRev > 0 && !blankLocal ? previousRev : 0

  onProgress(since > 0 ? '正在读取云端增量…' : '正在读取云端清单…')
  let manifest = await fetchCloudManifest(server, token, since)
  if (since > 0 && manifest.revision < previousRev) {
    since = 0
    manifest = await fetchCloudManifest(server, token, 0)
  }

  const deletions = readCollectionDeletions()
  const remoteCollections = manifest.collections.filter((collection) => {
    if (!collection || !collection.name) return false
    const deletion = deletions.find((item) => item.name === collection.name)
    return !deletion || Number(collection.createdAt) > deletion.deletedAt
  })

  const localBefore = [...activeBefore, ...deletedBefore]
  const localBeforeByHash = new Map(localBefore.map((asset) => [asset.hash, asset]))
  const lastSyncAt = readLastCloudSync(session)
  const serverHashSet = new Set(manifest.hashes)
  let pulledConflicts = 0

  if (lastSyncAt > 0) {
    for (const remote of manifest.assets) {
      if (!remote || !remote.hash) continue
      const local = localBeforeByHash.get(remote.hash)
      if (!local || local.deletedAt !== undefined) continue

      const localStamp = assetStamp(local)
      const remoteStamp = assetStamp(remote)
      if (localStamp <= lastSyncAt || remoteStamp <= localStamp) continue
      if (!metadataDiffers(local, remote)) continue

      const saved = await saveConflict({
        hash: remote.hash,
        client: conflictMetaFromAsset(local),
        server: conflictMetaFromRemote(remote),
        detectedAt: Date.now(),
        source: 'cloud'
      })
      if (saved) pulledConflicts += 1
    }
  }

  const meta = await applyMetadataPatch({
    assets: manifest.assets,
    collections: remoteCollections,
    tombstones: manifest.tombstones
  })

  const localCollections = await listCollections()
  const localCollectionByName = new Map(localCollections.map((item) => [item.name, item]))
  const validCollectionIds = new Set(localCollections.map((item) => item.id))
  const collectionIdMap = new Map<string, string>()
  for (const remote of remoteCollections) {
    const local = localCollectionByName.get(remote.name)
    collectionIdMap.set(remote.id, local?.id ?? remote.id)
  }

  const currentAssets = [...(await listAssets()), ...(await listDeletedAssets())]
  const localHashes = new Set(currentAssets.map((asset) => asset.hash))
  const localTombstones = new Map(
    (await listTombstones()).map((item) => [item.hash, item])
  )
  const usedIds = new Set(currentAssets.map((asset) => asset.id))

  const toDownload = manifest.assets.filter((remote) => {
    if (!remote || !remote.hash) return false
    if (localHashes.has(remote.hash)) return false
    const tombstone = localTombstones.get(remote.hash)
    return !tombstone || assetStamp(remote) > tombstoneStamp(tombstone)
  })

  let downloaded = 0
  let failed = 0

  for (let index = 0; index < toDownload.length; index += 1) {
    const remote = toDownload[index]
    onProgress(`正在下载云端图片 ${index + 1}/${toDownload.length}…`)

    try {
      const bytes = await downloadCloudBlob(server, token, remote.hash)
      const actual = await sha256Hex(bytes)
      if (actual !== remote.hash) throw new Error('图片校验失败')

      const format = (remote.format || 'png').toLowerCase()
      const original = new Blob([bytes], { type: mimeFor(format) })
      const decoded = await makeThumbnail(original)

      let id = remote.id || crypto.randomUUID()
      if (usedIds.has(id)) id = crypto.randomUUID()

      const collectionIds = Array.from(
        new Set(
          (remote.collectionIds ?? [])
            .map((collectionId) => collectionIdMap.get(collectionId) ?? collectionId)
            .filter((collectionId) => validCollectionIds.has(collectionId))
        )
      )

      const asset: Asset = {
        id,
        hash: remote.hash,
        name: remote.name || '未命名',
        type: remote.type === 'animated' ? 'animated' : 'static',
        format,
        width: Number(remote.width) || decoded.width,
        height: Number(remote.height) || decoded.height,
        bytes: original.size,
        createdAt: Number(remote.createdAt) || Date.now(),
        updatedAt: Number(remote.updatedAt) || Number(remote.createdAt) || Date.now(),
        favorite: Boolean(remote.favorite),
        tags: Array.isArray(remote.tags) ? remote.tags : [],
        note: typeof remote.note === 'string' ? remote.note : '',
        ocrText: typeof remote.ocrText === 'string' ? remote.ocrText : undefined,
        collectionIds,
        manualOrder:
          typeof remote.manualOrder === 'number' ? remote.manualOrder : undefined
      }

      await saveAsset(asset, original, decoded.thumb)
      await deleteTombstone(remote.hash)
      usedIds.add(id)
      localHashes.add(remote.hash)
      downloaded += 1
    } catch {
      failed += 1
    }
  }

  const [localActive, localTombstonesNow, localCollectionsNow] = await Promise.all([
    listAssets(),
    listTombstones(),
    listCollections()
  ])

  const remoteByHash = new Map(manifest.assets.map((asset) => [asset.hash, asset]))
  const remoteTombstoneByHash = new Map(
    manifest.tombstones.map((item) => [item.hash, item])
  )

  const { missing, metaUpdates, tombstonesToPush } = computeCloudDiff({
    localActive,
    localTombstones: localTombstonesNow,
    remoteByHash,
    remoteTombstoneByHash,
    serverHashes: serverHashSet,
    lastSyncAt
  })

  let uploaded = 0
  for (let index = 0; index < missing.length; index += 1) {
    const asset = missing[index]
    onProgress(`正在上传 ${index + 1}/${missing.length} 张…`)
    try {
      const original = await getOriginal(asset.id)
      if (!original) continue
      await uploadCloudBlob(
        server,
        token,
        asset.hash,
        new Uint8Array(await original.arrayBuffer())
      )
      uploaded += 1
    } catch {
      // 上传失败留给服务端在 metadata 结果里返回 missingHashes
    }
  }

  let pushedDeleted = 0
  let pushedRevision = manifest.revision
  if (tombstonesToPush.length > 0) {
    onProgress('正在同步删除状态…')
    const removed = await deleteCloudTombstones(
      server,
      token,
      tombstonesToPush.map<LanTombstone>((item) => ({
        hash: item.hash,
        deletedAt: item.deletedAt
      }))
    )
    pushedDeleted = removed.deleted
    if (removed.revision > pushedRevision) pushedRevision = removed.revision
  }

  const patch: LanMetadataPatch = {
    assets: [...missing, ...metaUpdates].map(toLanMeta),
    collections: localCollectionsNow.map(toLanCollection)
  }

  let pushed = {
    updated: 0,
    added: 0,
    restored: 0,
    deleted: pushedDeleted,
    collections: 0,
    conflicts: 0,
    revision: pushedRevision
  }

  if (patch.assets.length > 0 || patch.collections.length > 0) {
    onProgress('正在合并云端资料…')
    const result = await postCloudMetadata(server, token, patch)
    pushed = {
      updated: result.updated,
      added: result.added,
      restored: result.restored,
      deleted: result.deleted + pushedDeleted,
      collections: result.collections,
      conflicts: result.conflicts.length,
      revision: result.revision || pushedRevision
    }

    if (result.conflicts.length > 0) {
      const validCollectionIdsForConflicts = new Set(
        (await listCollections()).map((item) => item.id)
      )
      for (const conflict of result.conflicts) {
        await saveConflict({
          hash: conflict.hash,
          client: conflictMetaFromRemote(conflict.clientAsset),
          server: conflictMetaFromRemote(conflict.serverAsset),
          detectedAt: Date.now()
        })

        const local = await findByHash(conflict.hash)
        if (local && local.deletedAt === undefined) {
          await putAsset({
            ...local,
            name: conflict.serverAsset.name,
            favorite: Boolean(conflict.serverAsset.favorite),
            tags: conflict.serverAsset.tags ?? [],
            note: conflict.serverAsset.note ?? '',
            ocrText:
              typeof conflict.serverAsset.ocrText === 'string'
                ? conflict.serverAsset.ocrText
                : local.ocrText,
            collectionIds: (conflict.serverAsset.collectionIds ?? []).filter((id) =>
              validCollectionIdsForConflicts.has(id)
            ),
            updatedAt: conflict.serverUpdatedAt
          })
        }
      }
    }

    failed += result.missingHashes.length
  }

  // AI 工坊角色卡（本机 localStorage）跟着图库一起同步；失败不影响图库同步结果
  let cards = 0
  try {
    onProgress('正在同步角色卡…')
    cards = (await syncCloudCards(session)).changes
  } catch {
    cards = 0
  }

  return {
    revision: failed > 0 ? previousRev : pushed.revision,
    downloaded,
    uploaded,
    added: pushed.added,
    updated: meta.updated + pushed.updated,
    restored: meta.restored + pushed.restored,
    deleted: meta.deleted + pushed.deleted,
    collections: meta.collections + pushed.collections,
    conflicts: pushed.conflicts + pulledConflicts,
    failed,
    cards
  }
}
