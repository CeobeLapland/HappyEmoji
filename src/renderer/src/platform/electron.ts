import type { Platform } from './types'

const bridge = window.happy

export const electronPlatform: Platform = {
  runtime: 'desktop',
  label: '桌面端',
  capabilities: {
    systemDialog: true,
    clipboardImage: true,
    dragOut: true,
    clipboardWatch: true,
    folderSettings: true,
    autoBackup: true,
    saveToAlbum: false,
    systemShare: false,
    receiveShare: false,
    galleryScan: false,
    lanServer: true,
    lanSend: false,
    ocr: true,
    tray: true
  },

  pickImages: () => bridge.pickImages(),
  ocrImage: (data) => bridge.ocrImage(data),
  saveImage: (data, fileName, mime) => bridge.saveImage(data, fileName, mime),
  copyImage: (data, mime) => bridge.copyImage(data, mime),
  shareFile: (data, fileName, mime) => bridge.copyFile(data, fileName, mime),
  saveLibrary: (data, fileName) => bridge.saveLibrary(data, fileName),
  openLibrary: () => bridge.openLibrary(),
  autoBackupLibrary: (data, fileName, keep) =>
    bridge.autoBackupLibrary(data, fileName, keep),

  getSettings: () => bridge.getSettings(),
  setCloseToTray: (enabled) => bridge.setCloseToTray(enabled),
  setAutoStart: (enabled) => bridge.setAutoStart(enabled),
  setTrayState: (state) => bridge.setTrayState(state),
  onTraySyncNow: (callback) => bridge.onTraySyncNow(callback),
  setClipboardWatch: (enabled) => bridge.setClipboardWatch(enabled),
  setClipboardHotkey: (hotkey) => bridge.setClipboardHotkey(hotkey),
  chooseSaveDir: () => bridge.chooseSaveDir(),
  resetSaveDir: () => bridge.resetSaveDir(),
  openSettingsDir: (kind) => bridge.openSettingsDir(kind),
  readClipboardImage: () => bridge.readClipboardImage(),
  onClipboardImage: (callback) => bridge.onClipboardImage(callback),
  onClipboardEmpty: (callback) => bridge.onClipboardEmpty(callback),

  prepareDrag: (data, fileName, mime) => bridge.prepareDrag(data, fileName, mime),
  prepareDragSync: (data, fileName, mime) => bridge.prepareDragSync(data, fileName, mime),
  startDrag: (paths, icon) => bridge.startDrag(paths, icon),

  onSharedImages: () => () => {},
  takePendingShares: async () => [],

  galleryAccess: async () => ({ granted: false }),
  requestGalleryAccess: async () => ({ granted: false }),
  listRecentGallery: async (_since, _withScreenshots) => [],
  readGalleryImage: async () => null,

  startLanServer: () => bridge.startLanServer(),
  stopLanServer: () => bridge.stopLanServer(),
  getLanInfo: () => bridge.getLanInfo(),
  onLanBackup: (callback) => bridge.onLanBackup(callback),
  onLanExportRequest: (callback) => bridge.onLanExportRequest(callback),
  respondLanExport: (requestId, data) => bridge.respondLanExport(requestId, data),
  sendLanBackup: async () => {
    throw new Error('电脑端不需要发送整库')
  },
  fetchLanManifest: async () => {
    throw new Error('电脑端不需要拉取清单')
  },
  fetchLanBackup: async () => {
    throw new Error('电脑端不需要接收整库')
  },
  pushLanMetadata: async () => {
    throw new Error('电脑端不需要推送资料')
  }
}
