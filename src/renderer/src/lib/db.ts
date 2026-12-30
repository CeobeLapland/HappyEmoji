import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { EditorDraftState } from './editor'
import type { Asset, AssetConflict, Collection } from './types'

type AssetBlobs = {
  id: string
  original: Blob
  thumb: Blob
}

export type EditorDraft = {
  assetId: string
  updatedAt: number
  state: EditorDraftState
}

export type PixelDraft = {
  assetId: string
  updatedAt: number
  /** `.pixproj` 文本：源图、参数、调色板与手改 */
  text: string
}

export type Tombstone = {
  hash: string
  deletedAt: number
}

interface HappyDB extends DBSchema {
  assets: {
    key: string
    value: Asset
    indexes: {
      'by-created': number
      'by-hash': string
      'by-deleted': number
    }
  }
  blobs: {
    key: string
    value: AssetBlobs
  }
  collections: {
    key: string
    value: Collection
    indexes: {
      'by-created': number
    }
  }
  drafts: {
    key: string
    value: EditorDraft
  }
  pixelDrafts: {
    key: string
    value: PixelDraft
  }
  tombstones: {
    key: string
    value: Tombstone
  }
  conflicts: {
    key: string
    value: AssetConflict
  }
}

let dbPromise: Promise<IDBPDatabase<HappyDB>> | undefined

export function getDb(): Promise<IDBPDatabase<HappyDB>> {
  if (!dbPromise) {
    dbPromise = openDB<HappyDB>('happyemoji', 6, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          const assets = db.createObjectStore('assets', { keyPath: 'id' })
          assets.createIndex('by-created', 'createdAt')
          assets.createIndex('by-hash', 'hash', { unique: true })
          assets.createIndex('by-deleted', 'deletedAt')
          db.createObjectStore('blobs', { keyPath: 'id' })
        }
        if (oldVersion < 2) {
          const collections = db.createObjectStore('collections', { keyPath: 'id' })
          collections.createIndex('by-created', 'createdAt')
        }
        if (oldVersion < 3) {
          db.createObjectStore('drafts', { keyPath: 'assetId' })
        }
        if (oldVersion < 4) {
          db.createObjectStore('tombstones', { keyPath: 'hash' })
        }
        if (oldVersion < 5) {
          db.createObjectStore('conflicts')
        }
        if (oldVersion < 6) {
          db.createObjectStore('pixelDrafts', { keyPath: 'assetId' })
        }
      }
    })
  }
  return dbPromise
}

export async function clearLibrary(): Promise<void> {
  const db = await getDb()
  const tx = db.transaction(
    ['assets', 'blobs', 'collections', 'drafts', 'pixelDrafts', 'tombstones', 'conflicts'],
    'readwrite'
  )
  await Promise.all([
    tx.objectStore('assets').clear(),
    tx.objectStore('blobs').clear(),
    tx.objectStore('collections').clear(),
    tx.objectStore('drafts').clear(),
    tx.objectStore('pixelDrafts').clear(),
    tx.objectStore('tombstones').clear(),
    tx.objectStore('conflicts').clear()
  ])
  await tx.done
}

export async function listAssets(): Promise<Asset[]> {
  const db = await getDb()
  const all = await db.getAllFromIndex('assets', 'by-created')
  return all.filter((asset) => asset.deletedAt === undefined).reverse()
}

export async function listDeletedAssets(): Promise<Asset[]> {
  const db = await getDb()
  const all = await db.getAllFromIndex('assets', 'by-deleted')
  return all.reverse()
}

export async function findByHash(hash: string): Promise<Asset | undefined> {
  const db = await getDb()
  return db.getFromIndex('assets', 'by-hash', hash)
}

export async function getAsset(id: string): Promise<Asset | undefined> {
  const db = await getDb()
  return db.get('assets', id)
}

export async function saveAsset(asset: Asset, original: Blob, thumb: Blob): Promise<void> {
  const db = await getDb()
  const tx = db.transaction(['assets', 'blobs'], 'readwrite')
  await tx.objectStore('assets').add(asset)
  await tx.objectStore('blobs').add({ id: asset.id, original, thumb })
  await tx.done
}

export async function putAsset(asset: Asset): Promise<void> {
  const db = await getDb()
  await db.put('assets', asset)
}

export async function getThumb(id: string): Promise<Blob | undefined> {
  const db = await getDb()
  const record = await db.get('blobs', id)
  return record?.thumb
}

export async function getOriginal(id: string): Promise<Blob | undefined> {
  const db = await getDb()
  const record = await db.get('blobs', id)
  return record?.original
}

export async function listCollections(): Promise<Collection[]> {
  const db = await getDb()
  return db.getAllFromIndex('collections', 'by-created')
}

export async function saveCollection(collection: Collection): Promise<void> {
  const db = await getDb()
  await db.put('collections', collection)
}

export async function deleteCollection(id: string): Promise<void> {
  const db = await getDb()
  const tx = db.transaction(['assets', 'collections'], 'readwrite')
  const collections = await tx.objectStore('collections').getAll()
  const target = collections.find((item) => item.id === id)
  const fallbackParent =
    target?.parentId && collections.some((item) => item.id === target.parentId)
      ? target.parentId
      : null
  // 删除父合集时子合集上移一级，不连带删除子合集与里面的表情
  for (const collection of collections) {
    if (collection.parentId !== id) continue
    await tx.objectStore('collections').put({ ...collection, parentId: fallbackParent })
  }
  const assets = await tx.objectStore('assets').getAll()
  for (const asset of assets) {
    const current = asset.collectionIds ?? []
    if (!current.includes(id)) continue
    await tx
      .objectStore('assets')
      .put({
        ...asset,
        collectionIds: current.filter((item) => item !== id),
        updatedAt: Date.now()
      })
  }
  await tx.objectStore('collections').delete(id)
  await tx.done
}

export async function updateAssets(
  ids: string[],
  update: (asset: Asset) => Asset
): Promise<void> {
  const db = await getDb()
  const tx = db.transaction('assets', 'readwrite')
  const now = Date.now()
  for (const id of ids) {
    const asset = await tx.store.get(id)
    if (!asset) continue
    const next = update(asset)
    if (next === asset) continue
    await tx.store.put({ ...next, updatedAt: now })
  }
  await tx.done
}

export async function setAssetsCollection(
  ids: string[],
  collectionId: string,
  add: boolean
): Promise<void> {
  await updateAssets(ids, (asset) => {
    const current = asset.collectionIds ?? []
    const has = current.includes(collectionId)
    if (add === has) return asset
    return {
      ...asset,
      collectionIds: add
        ? [...current, collectionId]
        : current.filter((item) => item !== collectionId)
    }
  })
}

export async function getDraft(assetId: string): Promise<EditorDraft | undefined> {
  const db = await getDb()
  return db.get('drafts', assetId)
}

export async function saveDraft(assetId: string, state: EditorDraftState): Promise<void> {
  const db = await getDb()
  await db.put('drafts', { assetId, updatedAt: Date.now(), state })
}

export async function deleteDraft(assetId: string): Promise<void> {
  const db = await getDb()
  await db.delete('drafts', assetId)
}

export async function getPixelDraft(assetId: string): Promise<PixelDraft | undefined> {
  const db = await getDb()
  return db.get('pixelDrafts', assetId)
}

export async function savePixelDraft(assetId: string, text: string): Promise<void> {
  const db = await getDb()
  await db.put('pixelDrafts', { assetId, updatedAt: Date.now(), text })
}

export async function deletePixelDraft(assetId: string): Promise<void> {
  const db = await getDb()
  await db.delete('pixelDrafts', assetId)
}

export async function listTombstones(): Promise<Tombstone[]> {
  const db = await getDb()
  const [stored, deleted] = await Promise.all([db.getAll('tombstones'), listDeletedAssets()])
  const map = new Map<string, Tombstone>(stored.map((item) => [item.hash, item]))

  for (const asset of deleted) {
    if (asset.deletedAt === undefined) continue
    const existing = map.get(asset.hash)
    if (!existing || existing.deletedAt < asset.deletedAt) {
      map.set(asset.hash, { hash: asset.hash, deletedAt: asset.deletedAt })
    }
  }

  return Array.from(map.values())
}

export async function getTombstone(hash: string): Promise<Tombstone | undefined> {
  const db = await getDb()
  const stored = await db.get('tombstones', hash)
  const asset = await findByHash(hash)
  if (asset?.deletedAt !== undefined) {
    if (!stored || stored.deletedAt < asset.deletedAt) {
      return { hash, deletedAt: asset.deletedAt }
    }
  }
  return stored
}

export async function recordTombstone(hash: string, deletedAt: number): Promise<void> {
  const db = await getDb()
  const existing = await db.get('tombstones', hash)
  if (existing && existing.deletedAt >= deletedAt) return
  await db.put('tombstones', { hash, deletedAt })
}

export async function deleteTombstone(hash: string): Promise<void> {
  const db = await getDb()
  await db.delete('tombstones', hash)
}

export async function listConflicts(): Promise<AssetConflict[]> {
  const db = await getDb()
  const all = await db.getAll('conflicts')
  return all.sort((a, b) => b.detectedAt - a.detectedAt)
}

export async function getConflict(hash: string): Promise<AssetConflict | undefined> {
  const db = await getDb()
  return db.get('conflicts', hash)
}

export async function saveConflict(conflict: AssetConflict): Promise<boolean> {
  const db = await getDb()
  const existing = await db.get('conflicts', conflict.hash)
  if (
    existing &&
    existing.client.updatedAt === conflict.client.updatedAt &&
    existing.server.updatedAt === conflict.server.updatedAt
  ) {
    return false
  }
  await db.put('conflicts', conflict, conflict.hash)
  return true
}

export async function deleteConflict(hash: string): Promise<void> {
  const db = await getDb()
  await db.delete('conflicts', hash)
}

export async function deleteAssetsPermanently(ids: string[]): Promise<void> {
  if (ids.length === 0) return
  const db = await getDb()
  const tx = db.transaction(
    ['assets', 'blobs', 'drafts', 'pixelDrafts', 'tombstones'],
    'readwrite'
  )
  const now = Date.now()
  const tombstones = tx.objectStore('tombstones')
  for (const id of ids) {
    const asset = await tx.objectStore('assets').get(id)
    if (asset) {
      const existing = await tombstones.get(asset.hash)
      if (!existing || existing.deletedAt < now) {
        await tombstones.put({ hash: asset.hash, deletedAt: now })
      }
    }
    tx.objectStore('assets').delete(id)
    tx.objectStore('blobs').delete(id)
    tx.objectStore('drafts').delete(id)
    tx.objectStore('pixelDrafts').delete(id)
  }
  await tx.done
}
