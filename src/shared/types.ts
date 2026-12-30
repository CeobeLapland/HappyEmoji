export type AssetType = 'static' | 'animated'

export type PickedImage = {
  name: string
  data: Uint8Array
}

export type OcrResult = {
  text: string
  confidence: number
  durationMs: number
}

export type AppSettings = {
  defaultSaveDir: string | null
  clipboardHotkey: string
  dataDir: string
  picturesDir: string
  autoBackupDir: string
  closeToTray: boolean
  autoStart: boolean
  autoStartAvailable: boolean
}

export type AutoBackupResult = {
  path: string
  removed: number
}

export type TraySyncState = {
  loggedIn: boolean
  syncing: boolean
  error: boolean
}

export type HotkeyResult = {
  ok: boolean
  hotkey: string
  message?: string
}

export type LanUrl = {
  label: string
  url: string
}

export type LanInfo = {
  running: boolean
  port: number
  pin: string
  urls: LanUrl[]
  usbUrl: string
  usbConnected: boolean
  usbMessage?: string
}

export type LanBackup = {
  data: Uint8Array
  fileName: string
}

export type LanAssetMeta = {
  id: string
  hash: string
  name: string
  type: 'static' | 'animated'
  format: string
  width: number
  height: number
  bytes: number
  createdAt: number
  updatedAt?: number
  favorite?: boolean
  tags?: string[]
  note?: string
  ocrText?: string
  collectionIds?: string[]
  manualOrder?: number
}

export type LanCollectionMeta = {
  id: string
  name: string
  createdAt: number
  parentId?: string | null
}

export type LanTombstone = {
  hash: string
  deletedAt: number
}

export type LanManifest = {
  version: number
  exportedAt: number
  assets: LanAssetMeta[]
  collections?: LanCollectionMeta[]
  tombstones?: LanTombstone[]
}

export type LanMetadataPatch = {
  assets: LanAssetMeta[]
  collections: LanCollectionMeta[]
  tombstones?: LanTombstone[]
}

export type LanMetadataResult = {
  updated: number
  collections: number
  deleted: number
  restored: number
  conflicts: number
}

export type LanExportRequest = {
  requestId: string
  kind: 'manifest' | 'backup' | 'metadata'
  hashes?: string[]
  metadata?: LanMetadataPatch
}
