import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import type { LanMetadataPatch, LanMetadataResult } from '@shared/types'
import {
  findByHash,
  getOriginal,
  getThumb,
  listAssets,
  listCollections,
  putAsset,
  saveAsset,
  saveCollection
} from './db'
import { makeThumbnail } from './image'
import type { Asset, Collection } from './types'

type BackupManifest = {
  version: 1
  exportedAt: number
  assets: Asset[]
  collections: Collection[]
}

export type RestoreResult = {
  added: number
  skipped: number
  failed: number
  collections: number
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
    collections
  }
  files['manifest.json'] = strToU8(JSON.stringify(manifest))

  return zipSync(files, { level: 6 })
}

export async function createManifest(): Promise<Uint8Array> {
  const [assets, collections] = await Promise.all([listAssets(), listCollections()])
  const manifest: BackupManifest = {
    version: 1,
    exportedAt: Date.now(),
    assets,
    collections
  }
  return strToU8(JSON.stringify(manifest))
}

function metaStamp(meta: { updatedAt?: number; createdAt?: number }): number {
  return Number(meta.updatedAt) || Number(meta.createdAt) || 0
}

export async function applyMetadataPatch(
  patch: LanMetadataPatch
): Promise<LanMetadataResult> {
  const existingCollections = await listCollections()
  const collectionByName = new Map(existingCollections.map((item) => [item.name, item]))
  const validCollectionIds = new Set(existingCollections.map((item) => item.id))
  const collectionIdMap = new Map<string, string>()
  let collections = 0

  for (const collection of patch.collections ?? []) {
    if (!collection || !collection.name) continue
    const existing = collectionByName.get(collection.name)
    if (existing) {
      collectionIdMap.set(collection.id, existing.id)
      continue
    }

    let id = collection.id || crypto.randomUUID()
    if (validCollectionIds.has(id)) id = crypto.randomUUID()

    const created: Collection = {
      id,
      name: collection.name,
      createdAt: Number(collection.createdAt) || Date.now()
    }
    await saveCollection(created)
    validCollectionIds.add(id)
    collectionByName.set(created.name, created)
    collectionIdMap.set(collection.id, created.id)
    collections += 1
  }

  let updated = 0

  for (const meta of patch.assets ?? []) {
    if (!meta || !meta.hash) continue
    const local = await findByHash(meta.hash)
    if (!local || local.deletedAt !== undefined) continue

    const remoteStamp = metaStamp(meta)
    if (remoteStamp <= metaStamp(local)) continue

    const collectionIds = Array.from(
      new Set(
        (meta.collectionIds ?? [])
          .map((collectionId) => collectionIdMap.get(collectionId) ?? collectionId)
          .filter((collectionId) => validCollectionIds.has(collectionId))
      )
    )

    await putAsset({
      ...local,
      name: meta.name || local.name,
      favorite: Boolean(meta.favorite),
      tags: Array.isArray(meta.tags) ? meta.tags : [],
      note: typeof meta.note === 'string' ? meta.note : '',
      collectionIds,
      updatedAt: remoteStamp
    })
    updated += 1
  }

  return { updated, collections }
}

export async function restoreBackup(data: Uint8Array): Promise<RestoreResult> {
  const files = unzipSync(data)
  const manifestBytes = files['manifest.json']
  if (!manifestBytes) throw new Error('备份缺少 manifest.json')

  const manifest = JSON.parse(strFromU8(manifestBytes)) as BackupManifest
  if (manifest.version !== 1 || !Array.isArray(manifest.assets)) {
    throw new Error('备份版本不支持')
  }

  const existingCollections = await listCollections()
  const collectionByName = new Map(existingCollections.map((item) => [item.name, item]))
  const validCollectionIds = new Set(existingCollections.map((item) => item.id))
  const collectionIdMap = new Map<string, string>()
  let addedCollections = 0

  for (const collection of manifest.collections ?? []) {
    const existing = collectionByName.get(collection.name)
    if (existing) {
      collectionIdMap.set(collection.id, existing.id)
      continue
    }

    let id = collection.id
    if (validCollectionIds.has(id)) id = crypto.randomUUID()

    const created: Collection = {
      id,
      name: collection.name,
      createdAt: Number(collection.createdAt) || Date.now()
    }
    await saveCollection(created)
    validCollectionIds.add(id)
    collectionByName.set(created.name, created)
    collectionIdMap.set(collection.id, created.id)
    addedCollections += 1
  }

  const existingAssets = await listAssets()
  const existingHashes = new Set(existingAssets.map((asset) => asset.hash))
  const usedAssetIds = new Set(existingAssets.map((asset) => asset.id))

  let added = 0
  let skipped = 0
  let failed = 0

  for (const meta of manifest.assets) {
    if (!meta || !meta.hash) {
      failed += 1
      continue
    }
    if (existingHashes.has(meta.hash)) {
      skipped += 1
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
        collectionIds
      }
      delete asset.deletedAt

      await saveAsset(asset, original, thumbBlob)
      existingHashes.add(asset.hash)
      usedAssetIds.add(id)
      added += 1
    } catch {
      failed += 1
    }
  }

  return { added, skipped, failed, collections: addedCollections }
}
