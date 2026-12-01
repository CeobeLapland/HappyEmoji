import { Capacitor } from '@capacitor/core'
import type { Platform } from './types'
import { electronPlatform } from './electron'
import { capacitorPlatform } from './capacitor'

const webPlatform: Platform = {
  runtime: 'web',
  label: '浏览器',
  capabilities: {
    systemDialog: false,
    clipboardImage: false,
    dragOut: false,
    clipboardWatch: false,
    folderSettings: false,
    autoBackup: false,
    saveToAlbum: false,
    systemShare: false,
    receiveShare: false,
    galleryScan: false,
    lanServer: false,
    lanSend: false,
    ocr: false,
    tray: false
  },
  pickImages: async () => [],
  ocrImage: async () => {
    throw new Error('当前环境不支持文字识别')
  },
  saveImage: async () => null,
  copyImage: async () => {
    throw new Error('当前环境不支持系统剪贴板')
  },
  shareFile: async () => {
    throw new Error('当前环境不支持分享')
  },
  saveLibrary: async () => false,
  openLibrary: async () => null,
  autoBackupLibrary: async () => {
    throw new Error('当前环境不支持自动备份')
  },
  getSettings: async () => null,
  setCloseToTray: async () => null,
  setAutoStart: async () => null,
  setTrayState: () => {},
  onTraySyncNow: () => () => {},
  setClipboardWatch: async () => {},
  setClipboardHotkey: async () => null,
  chooseSaveDir: async () => null,
  resetSaveDir: async () => null,
  openSettingsDir: async () => false,
  readClipboardImage: async () => null,
  onClipboardImage: () => () => {},
  onClipboardEmpty: () => () => {},
  prepareDrag: async () => null,
  prepareDragSync: () => null,
  startDrag: () => {},
  onSharedImages: () => () => {},
  takePendingShares: async () => [],
  galleryAccess: async () => ({ granted: false }),
  requestGalleryAccess: async () => ({ granted: false }),
  listRecentGallery: async (_since, _withScreenshots) => [],
  readGalleryImage: async () => null,
  startLanServer: async () => null,
  stopLanServer: async () => {},
  getLanInfo: async () => null,
  onLanBackup: () => () => {},
  onLanExportRequest: () => () => {},
  respondLanExport: async () => undefined,
  sendLanBackup: async () => {
    throw new Error('当前环境不支持互传')
  },
  fetchLanManifest: async () => {
    throw new Error('当前环境不支持互传')
  },
  fetchLanBackup: async () => {
    throw new Error('当前环境不支持互传')
  },
  pushLanMetadata: async () => {
    throw new Error('当前环境不支持互传')
  }
}

export const platform: Platform = window.happy
  ? electronPlatform
  : Capacitor.isNativePlatform()
    ? capacitorPlatform
    : webPlatform

export const isMobile = platform.runtime === 'android'
export type { Platform, PlatformCapabilities, Runtime } from './types'
