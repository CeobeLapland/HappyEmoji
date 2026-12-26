import type {
  AppSettings,
  AutoBackupResult,
  HotkeyResult,
  LanBackup,
  LanExportRequest,
  LanInfo,
  OcrResult,
  PickedImage,
  TraySyncState
} from '../shared/types'

declare global {
  interface Window {
    happy: {
      minimizeWindow: () => Promise<void>
      toggleMaximizeWindow: () => Promise<boolean>
      closeWindow: () => Promise<void>
      isWindowMaximized: () => Promise<boolean>
      onWindowMaximized: (callback: (maximized: boolean) => void) => () => void
      pickImages: () => Promise<PickedImage[]>
      ocrImage: (data: Uint8Array) => Promise<OcrResult>
      saveLibrary: (data: Uint8Array, fileName: string) => Promise<boolean>
      openLibrary: () => Promise<Uint8Array | null>
      autoBackupLibrary: (
        data: Uint8Array,
        fileName: string,
        keep: number
      ) => Promise<AutoBackupResult>
      saveImage: (data: Uint8Array, fileName: string, mime: string) => Promise<string | null>
      copyImage: (data: Uint8Array, mime: string) => Promise<void>
      copyFile: (data: Uint8Array, fileName: string, mime: string) => Promise<void>
      readClipboardImage: () => Promise<PickedImage | null>
      setClipboardWatch: (enabled: boolean) => Promise<void>
      onClipboardImage: (callback: (image: PickedImage) => void) => () => void
      onClipboardEmpty: (callback: () => void) => () => void
      prepareDrag: (data: Uint8Array, fileName: string, mime: string) => Promise<string>
      prepareDragSync: (data: Uint8Array, fileName: string, mime: string) => string
      startDrag: (filePaths: string | string[], iconDataUrl?: string) => void
      getSettings: () => Promise<AppSettings>
      setCloseToTray: (enabled: boolean) => Promise<AppSettings>
      setAutoStart: (enabled: boolean) => Promise<AppSettings>
      setTrayState: (state: TraySyncState) => void
      onTraySyncNow: (callback: () => void) => () => void
      chooseSaveDir: () => Promise<AppSettings | null>
      resetSaveDir: () => Promise<AppSettings>
      setClipboardHotkey: (accelerator: string) => Promise<HotkeyResult>
      openSettingsDir: (kind: 'data' | 'save' | 'auto-backup') => Promise<boolean>
      startLanServer: () => Promise<LanInfo>
      stopLanServer: () => Promise<void>
      getLanInfo: () => Promise<LanInfo | null>
      onLanBackup: (callback: (backup: LanBackup) => void) => () => void
      onLanExportRequest: (callback: (request: LanExportRequest) => void) => () => void
      respondLanExport: (requestId: string, data: Uint8Array | null) => Promise<boolean>
    }
  }
}

export {}
