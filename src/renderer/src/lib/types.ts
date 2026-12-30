export type AssetType = 'static' | 'animated'

export type Collection = {
  id: string
  name: string
  createdAt: number
  parentId?: string | null
}

export type Asset = {
  id: string
  name: string
  type: AssetType
  format: string
  width: number
  height: number
  bytes: number
  hash: string
  createdAt: number
  updatedAt?: number
  favorite: boolean
  tags: string[]
  note: string
  ocrText?: string
  collectionIds: string[]
  useCount?: number
  lastUsedAt?: number
  phash?: string
  manualOrder?: number
  deletedAt?: number
}

export type ConflictAssetMeta = {
  name: string
  favorite: boolean
  tags: string[]
  note: string
  ocrText?: string
  collectionIds: string[]
  manualOrder?: number
  updatedAt: number
}

export type AssetConflict = {
  hash: string
  client: ConflictAssetMeta
  server: ConflictAssetMeta
  detectedAt: number
  source?: 'cloud' | 'lan'
}
