export type AssetType = 'static' | 'animated'

export type Collection = {
  id: string
  name: string
  createdAt: number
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
  collectionIds: string[]
  deletedAt?: number
}
