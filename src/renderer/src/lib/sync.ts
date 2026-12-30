import type { LanAssetMeta, LanTombstone } from '@shared/types'
import type { Tombstone } from './db'
import type { Asset, ConflictAssetMeta } from './types'

export function assetStamp(meta: { updatedAt?: number; createdAt?: number }): number {
  return Number(meta.updatedAt) || Number(meta.createdAt) || 0
}

export function tombstoneStamp(tombstone: { deletedAt: number }): number {
  return Number(tombstone.deletedAt) || 0
}

export function metadataDiffers(local: Asset, remote: LanAssetMeta): boolean {
  const localOrder = typeof local.manualOrder === 'number' ? local.manualOrder : null
  const remoteOrder = typeof remote.manualOrder === 'number' ? remote.manualOrder : null
  return (
    local.name !== remote.name ||
    Boolean(local.favorite) !== Boolean(remote.favorite) ||
    (local.tags ?? []).join('\u0000') !== (remote.tags ?? []).join('\u0000') ||
    (local.note ?? '') !== (remote.note ?? '') ||
    (local.ocrText ?? '') !== (remote.ocrText ?? '') ||
    (local.collectionIds ?? []).join('\u0000') !==
      (remote.collectionIds ?? []).join('\u0000') ||
    localOrder !== remoteOrder
  )
}

export function conflictMetaFromAsset(asset: Asset): ConflictAssetMeta {
  return {
    name: asset.name,
    favorite: Boolean(asset.favorite),
    tags: asset.tags ?? [],
    note: asset.note ?? '',
    ocrText: asset.ocrText,
    collectionIds: asset.collectionIds ?? [],
    manualOrder: asset.manualOrder,
    updatedAt: assetStamp(asset)
  }
}

export function conflictMetaFromRemote(remote: LanAssetMeta): ConflictAssetMeta {
  return {
    name: remote.name,
    favorite: Boolean(remote.favorite),
    tags: remote.tags ?? [],
    note: remote.note ?? '',
    ocrText: remote.ocrText,
    collectionIds: remote.collectionIds ?? [],
    manualOrder: remote.manualOrder,
    updatedAt: assetStamp(remote)
  }
}

export type CloudDiffResult = {
  missing: Asset[]
  metaUpdates: Asset[]
  tombstonesToPush: Tombstone[]
}

export function computeCloudDiff(input: {
  localActive: Asset[]
  localTombstones: Tombstone[]
  remoteByHash: Map<string, LanAssetMeta>
  remoteTombstoneByHash: Map<string, LanTombstone>
  serverHashes: Set<string>
  lastSyncAt: number
}): CloudDiffResult {
  const { localActive, localTombstones, remoteByHash, remoteTombstoneByHash } = input
  const { serverHashes, lastSyncAt } = input

  const missing = localActive.filter((asset) => {
    if (serverHashes.has(asset.hash)) return false
    const remoteTombstone = remoteTombstoneByHash.get(asset.hash)
    return !remoteTombstone || assetStamp(asset) > tombstoneStamp(remoteTombstone)
  })

  const metaUpdates = localActive.filter((asset) => {
    const remote = remoteByHash.get(asset.hash)
    if (remote) return assetStamp(asset) > assetStamp(remote)
    if (!serverHashes.has(asset.hash)) return false
    return lastSyncAt > 0 && assetStamp(asset) > lastSyncAt
  })

  const tombstonesToPush = localTombstones.filter((tombstone) => {
    const remoteTombstone = remoteTombstoneByHash.get(tombstone.hash)
    if (remoteTombstone && tombstoneStamp(remoteTombstone) >= tombstoneStamp(tombstone)) {
      return false
    }
    const remoteAsset = remoteByHash.get(tombstone.hash)
    if (remoteAsset && assetStamp(remoteAsset) > tombstoneStamp(tombstone)) return false
    if (!serverHashes.has(tombstone.hash) && tombstoneStamp(tombstone) <= lastSyncAt) {
      return false
    }
    return true
  })

  return { missing, metaUpdates, tombstonesToPush }
}
