import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { EditorDraftState } from './editor'
import type { Asset, Collection } from './types'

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
}

let dbPromise: Promise<IDBPDatabase<HappyDB>> | undefined

export function getDb(): Promise<IDBPDatabase<HappyDB>> {
  if (!dbPromise) {
    dbPromise = openDB<HappyDB>('happyemoji', 3, {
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
      }
    })
  }
  return dbPromise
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

export async function deleteAssetsPermanently(ids: string[]): Promise<void> {
  if (ids.length === 0) return
  const db = await getDb()
  const tx = db.transaction(['assets', 'blobs'], 'readwrite')
  for (const id of ids) {
    tx.objectStore('assets').delete(id)
    tx.objectStore('blobs').delete(id)
  }
  await tx.done
}
