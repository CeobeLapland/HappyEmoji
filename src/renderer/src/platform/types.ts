import type {
  AppSettings,
  AutoBackupResult,
  HotkeyResult,
  LanBackup,
  LanExportRequest,
  LanInfo,
  LanManifest,
  LanMetadataPatch,
  LanMetadataResult,
  OcrResult,
  PickedImage,
  TraySyncState
} from '@shared/types'

export type Runtime = 'desktop' | 'android' | 'web'

export type GalleryAccess = {
  granted: boolean
}

export type GalleryEntry = {
  id: number
  name: string
  mime: string
  dateAdded: number
}

export type PlatformCapabilities = {
  /** 原生保存对话框，能返回落盘路径 */
  systemDialog: boolean
  /** 能把图片写入系统剪贴板 */
  clipboardImage: boolean
  /** 能把文件拖出到其他应用 */
  dragOut: boolean
  /** 全局热键与剪贴板自动监听 */
  clipboardWatch: boolean
  /** 默认保存位置、数据目录等桌面设置 */
  folderSettings: boolean
  /** 定时把整库写入自动备份文件夹 */
  autoBackup: boolean
  /** 保存到系统相册 */
  saveToAlbum: boolean
  /** 系统分享面板 */
  systemShare: boolean
  /** 能接收系统分享 */
  receiveShare: boolean
  /** 能扫描系统相册的新图 */
  galleryScan: boolean
  /** 能作为电脑端开启互传服务 */
  lanServer: boolean
  /** 能向电脑发送整库 */
  lanSend: boolean
  /** 本地文字识别 */
  ocr: boolean
  /** 系统托盘 */
  tray: boolean
}

export interface Platform {
  runtime: Runtime
  label: string
  capabilities: PlatformCapabilities

  pickImages: () => Promise<PickedImage[]>
  ocrImage: (data: Uint8Array) => Promise<OcrResult>
  saveImage: (data: Uint8Array, fileName: string, mime: string) => Promise<string | null>
  copyImage: (data: Uint8Array, mime: string) => Promise<void>
  shareFile: (data: Uint8Array, fileName: string, mime: string) => Promise<void>
  saveLibrary: (data: Uint8Array, fileName: string) => Promise<boolean>
  openLibrary: () => Promise<Uint8Array | null>
  autoBackupLibrary: (
    data: Uint8Array,
    fileName: string,
    keep: number
  ) => Promise<AutoBackupResult>

  getSettings: () => Promise<AppSettings | null>
  setCloseToTray: (enabled: boolean) => Promise<AppSettings | null>
  setAutoStart: (enabled: boolean) => Promise<AppSettings | null>
  setTrayState: (state: TraySyncState) => void
  onTraySyncNow: (callback: () => void) => () => void
  setClipboardWatch: (enabled: boolean) => Promise<void>
  setClipboardHotkey: (hotkey: string) => Promise<HotkeyResult | null>
  chooseSaveDir: () => Promise<AppSettings | null>
  resetSaveDir: () => Promise<AppSettings | null>
  openSettingsDir: (kind: 'data' | 'save' | 'auto-backup') => Promise<boolean>
  readClipboardImage: () => Promise<PickedImage | null>
  onClipboardImage: (callback: (image: PickedImage) => void) => () => void
  onClipboardEmpty: (callback: () => void) => () => void

  prepareDrag: (data: Uint8Array, fileName: string, mime: string) => Promise<string | null>
  prepareDragSync?: (data: Uint8Array, fileName: string, mime: string) => string | null
  startDrag: (paths: string | string[], icon?: string) => void

  onSharedImages: (callback: (images: PickedImage[]) => void) => () => void
  takePendingShares: () => Promise<PickedImage[]>

  galleryAccess: () => Promise<GalleryAccess>
  requestGalleryAccess: () => Promise<GalleryAccess>
  listRecentGallery: (
    since: number,
    scope?: 'chat' | 'chat-screenshots' | 'all'
  ) => Promise<GalleryEntry[]>
  setSystemBars?: (dark: boolean) => Promise<void>
  readGalleryImage: (id: number, name: string) => Promise<PickedImage | null>

  startLanServer: () => Promise<LanInfo | null>
  stopLanServer: () => Promise<void>
  getLanInfo: () => Promise<LanInfo | null>
  onLanBackup: (callback: (backup: LanBackup) => void) => () => void
  onLanExportRequest: (callback: (request: LanExportRequest) => void) => () => void
  respondLanExport: (requestId: string, data: Uint8Array | null) => Promise<unknown>
  sendLanBackup: (data: Uint8Array, fileName: string, url: string, pin: string) => Promise<void>
  fetchLanManifest: (url: string, pin: string) => Promise<LanManifest>
  fetchLanBackup: (url: string, pin: string, hashes: string[]) => Promise<LanBackup>
  pushLanMetadata: (
    url: string,
    pin: string,
    patch: LanMetadataPatch
  ) => Promise<LanMetadataResult>
}
