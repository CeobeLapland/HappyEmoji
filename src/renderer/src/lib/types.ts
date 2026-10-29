export type AssetType = 'static' | 'animated'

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
  favorite: boolean
  tags: string[]
  note: string
  deletedAt?: number
}
