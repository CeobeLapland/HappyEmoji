import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Asset } from './types'

type AssetBlobs = {
  id: string
  original: Blob
  thumb: Blob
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
}

let dbPromise: Promise<IDBPDatabase<HappyDB>> | undefined

export function getDb(): Promise<IDBPDatabase<HappyDB>> {
  if (!dbPromise) {
    dbPromise = openDB<HappyDB>('happyemoji', 1, {
      upgrade(db) {
        const assets = db.createObjectStore('assets', { keyPath: 'id' })
        assets.createIndex('by-created', 'createdAt')
        assets.createIndex('by-hash', 'hash', { unique: true })
        assets.createIndex('by-deleted', 'deletedAt')
        db.createObjectStore('blobs', { keyPath: 'id' })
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
