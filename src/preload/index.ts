import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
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

const api = {
  minimizeWindow: (): Promise<void> => ipcRenderer.invoke('window:minimize'),
  toggleMaximizeWindow: (): Promise<boolean> => ipcRenderer.invoke('window:toggle-maximize'),
  closeWindow: (): Promise<void> => ipcRenderer.invoke('window:close'),
  isWindowMaximized: (): Promise<boolean> => ipcRenderer.invoke('window:is-maximized'),
  onWindowMaximized: (callback: (maximized: boolean) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, maximized: boolean) => callback(maximized)
    ipcRenderer.on('window:maximized', listener)
    return () => ipcRenderer.removeListener('window:maximized', listener)
  },
  pickImages: (): Promise<PickedImage[]> => ipcRenderer.invoke('dialog:pick-images'),
  ocrImage: (data: Uint8Array): Promise<OcrResult> =>
    ipcRenderer.invoke('ocr:recognize', data),
  saveLibrary: (data: Uint8Array, fileName: string): Promise<boolean> =>
    ipcRenderer.invoke('dialog:save-library', data, fileName),
  openLibrary: (): Promise<Uint8Array | null> =>
    ipcRenderer.invoke('dialog:open-library'),
  autoBackupLibrary: (
    data: Uint8Array,
    fileName: string,
    keep: number
  ): Promise<AutoBackupResult> =>
    ipcRenderer.invoke('backup:auto-save', data, fileName, keep),
  saveImage: (data: Uint8Array, fileName: string, mime: string): Promise<string | null> =>
    ipcRenderer.invoke('dialog:save-image', data, fileName, mime),
  copyImage: (data: Uint8Array, mime: string): Promise<void> =>
    ipcRenderer.invoke('clipboard:copy-image', data, mime),
  copyFile: (data: Uint8Array, fileName: string, mime: string): Promise<void> =>
    ipcRenderer.invoke('clipboard:copy-file', data, fileName, mime),
  readClipboardImage: (): Promise<PickedImage | null> =>
    ipcRenderer.invoke('clipboard:read-image'),
  setClipboardWatch: (enabled: boolean): Promise<void> =>
    ipcRenderer.invoke('clipboard:watch', enabled),
  onClipboardImage: (callback: (image: PickedImage) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, image: PickedImage) => callback(image)
    ipcRenderer.on('clipboard:image', listener)
    return () => ipcRenderer.removeListener('clipboard:image', listener)
  },
  onClipboardEmpty: (callback: () => void): (() => void) => {
    const listener = () => callback()
    ipcRenderer.on('clipboard:empty', listener)
    return () => ipcRenderer.removeListener('clipboard:empty', listener)
  },
  prepareDrag: (
    data: Uint8Array,
    fileName: string,
    mime: string
  ): Promise<string> => ipcRenderer.invoke('drag:prepare', data, fileName, mime),
  prepareDragSync: (data: Uint8Array, fileName: string, mime: string): string =>
    ipcRenderer.sendSync('drag:prepare-sync', data, fileName, mime),
  startDrag: (filePaths: string | string[], iconDataUrl?: string): void => {
    ipcRenderer.send('drag:start', filePaths, iconDataUrl)
  },
  getSettings: (): Promise<AppSettings> => ipcRenderer.invoke('settings:get'),
  setCloseToTray: (enabled: boolean): Promise<AppSettings> =>
    ipcRenderer.invoke('settings:set-close-to-tray', enabled),
  setAutoStart: (enabled: boolean): Promise<AppSettings> =>
    ipcRenderer.invoke('settings:set-auto-start', enabled),
  setTrayState: (state: TraySyncState): void => ipcRenderer.send('tray:state', state),
  onTraySyncNow: (callback: () => void): (() => void) => {
    const listener = () => callback()
    ipcRenderer.on('tray:sync-now', listener)
    return () => ipcRenderer.removeListener('tray:sync-now', listener)
  },
  chooseSaveDir: (): Promise<AppSettings | null> =>
    ipcRenderer.invoke('settings:choose-save-dir'),
  resetSaveDir: (): Promise<AppSettings> =>
    ipcRenderer.invoke('settings:reset-save-dir'),
  setClipboardHotkey: (accelerator: string): Promise<HotkeyResult> =>
    ipcRenderer.invoke('settings:set-hotkey', accelerator),
  openSettingsDir: (kind: 'data' | 'save'): Promise<boolean> =>
    ipcRenderer.invoke('settings:open-dir', kind),
  startLanServer: (): Promise<LanInfo> => ipcRenderer.invoke('lan:start'),
  stopLanServer: (): Promise<void> => ipcRenderer.invoke('lan:stop'),
  getLanInfo: (): Promise<LanInfo | null> => ipcRenderer.invoke('lan:info'),
  onLanBackup: (callback: (backup: LanBackup) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, backup: LanBackup) => callback(backup)
    ipcRenderer.on('lan:backup', listener)
    return () => ipcRenderer.removeListener('lan:backup', listener)
  },
  onLanExportRequest: (callback: (request: LanExportRequest) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, request: LanExportRequest) => callback(request)
    ipcRenderer.on('lan:export-request', listener)
    return () => ipcRenderer.removeListener('lan:export-request', listener)
  },
  respondLanExport: (requestId: string, data: Uint8Array | null): Promise<boolean> =>
    ipcRenderer.invoke('lan:export-result', requestId, data)
}

contextBridge.exposeInMainWorld('happy', api)
