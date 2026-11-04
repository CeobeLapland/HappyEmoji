import type {
  LanAssetMeta,
  LanCollectionMeta,
  LanMetadataPatch,
  LanTombstone
} from '@shared/types'
import { applyMetadataPatch } from './backup'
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
  downloadCloudBlob,
  fetchCloudManifest,
  postCloudMetadata,
  readCollectionDeletions,
  readLastCloudSync,
  uploadCloudBlob,
  type CloudSession
} from './cloud'
import type { Asset, ConflictAssetMeta } from './types'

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

function assetStamp(meta: { updatedAt?: number; createdAt?: number }): number {
  return Number(meta.updatedAt) || Number(meta.createdAt) || 0
}

function tombstoneStamp(tombstone: { deletedAt: number }): number {
  return Number(tombstone.deletedAt) || 0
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
    collectionIds: asset.collectionIds
  }
}

function toLanCollection(collection: { id: string; name: string; createdAt: number }): LanCollectionMeta {
  return {
    id: collection.id,
    name: collection.name,
    createdAt: collection.createdAt
  }
}

function conflictMetaFromAsset(asset: Asset): ConflictAssetMeta {
  return {
    name: asset.name,
    favorite: Boolean(asset.favorite),
    tags: asset.tags ?? [],
    note: asset.note ?? '',
    ocrText: asset.ocrText,
    collectionIds: asset.collectionIds ?? [],
    updatedAt: assetStamp(asset)
  }
}

function conflictMetaFromRemote(remote: LanAssetMeta): ConflictAssetMeta {
  return {
    name: remote.name,
    favorite: Boolean(remote.favorite),
    tags: remote.tags ?? [],
    note: remote.note ?? '',
    ocrText: remote.ocrText,
    collectionIds: remote.collectionIds ?? [],
    updatedAt: assetStamp(remote)
  }
}

function metadataDiffers(local: Asset, remote: LanAssetMeta): boolean {
  return (
    local.name !== remote.name ||
    Boolean(local.favorite) !== Boolean(remote.favorite) ||
    (local.tags ?? []).join('\u0000') !== (remote.tags ?? []).join('\u0000') ||
    (local.note ?? '') !== (remote.note ?? '') ||
    (local.ocrText ?? '') !== (remote.ocrText ?? '') ||
    (local.collectionIds ?? []).join('\u0000') !==
      (remote.collectionIds ?? []).join('\u0000')
  )
}

export async function syncCloud(
  session: CloudSession,
  onProgress: (message: string) => void = () => {}
): Promise<CloudSyncResult> {
  const { server, token } = session

  onProgress('正在读取云端清单…')
  const manifest = await fetchCloudManifest(server, token)

  const deletions = readCollectionDeletions()
  const remoteCollections = manifest.collections.filter((collection) => {
    if (!collection || !collection.name) return false
    const deletion = deletions.find((item) => item.name === collection.name)
    return !deletion || Number(collection.createdAt) > deletion.deletedAt
  })

  const localBefore = [...(await listAssets()), ...(await listDeletedAssets())]
  const localBeforeByHash = new Map(localBefore.map((asset) => [asset.hash, asset]))
  const lastSyncAt = readLastCloudSync(session)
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
        detectedAt: Date.now()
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
        collectionIds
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

  const missing = localActive.filter((asset) => {
    if (remoteByHash.has(asset.hash)) return false
    const tombstone = remoteTombstoneByHash.get(asset.hash)
    return !tombstone || assetStamp(asset) > tombstoneStamp(tombstone)
  })

  const metaUpdates = localActive.filter((asset) => {
    const remote = remoteByHash.get(asset.hash)
    return remote ? assetStamp(asset) > assetStamp(remote) : false
  })

  const tombstonesToPush = localTombstonesNow.filter((tombstone) => {
    const remoteTombstone = remoteTombstoneByHash.get(tombstone.hash)
    if (remoteTombstone && tombstoneStamp(remoteTombstone) >= tombstoneStamp(tombstone)) {
      return false
    }
    const remoteAsset = remoteByHash.get(tombstone.hash)
    if (remoteAsset && assetStamp(remoteAsset) > tombstoneStamp(tombstone)) return false
    return true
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

  const patch: LanMetadataPatch = {
    assets: [...missing, ...metaUpdates].map(toLanMeta),
    collections: localCollectionsNow.map(toLanCollection),
    tombstones: tombstonesToPush.map<LanTombstone>((item) => ({
      hash: item.hash,
      deletedAt: item.deletedAt
    }))
  }

  let pushed = {
    updated: 0,
    added: 0,
    restored: 0,
    deleted: 0,
    collections: 0,
    conflicts: 0,
    revision: manifest.revision
  }

  if (
    patch.assets.length > 0 ||
    (patch.tombstones?.length ?? 0) > 0 ||
    patch.collections.length > 0
  ) {
    onProgress('正在合并云端资料…')
    const result = await postCloudMetadata(server, token, patch)
    pushed = {
      updated: result.updated,
      added: result.added,
      restored: result.restored,
      deleted: result.deleted,
      collections: result.collections,
      conflicts: result.conflicts.length,
      revision: result.revision || manifest.revision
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

  return {
    revision: pushed.revision,
    downloaded,
    uploaded,
    added: pushed.added,
    updated: meta.updated + pushed.updated,
    restored: meta.restored + pushed.restored,
    deleted: meta.deleted + pushed.deleted,
    collections: meta.collections + pushed.collections,
    conflicts: pushed.conflicts + pulledConflicts,
    failed
  }
}
