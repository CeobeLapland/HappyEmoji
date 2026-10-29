import { contextBridge, ipcRenderer } from 'electron'
import type { PickedImage } from '../shared/types'

const api = {
  pickImages: (): Promise<PickedImage[]> => ipcRenderer.invoke('dialog:pick-images'),
  saveLibrary: (data: Uint8Array, fileName: string): Promise<boolean> =>
    ipcRenderer.invoke('dialog:save-library', data, fileName),
  openLibrary: (): Promise<Uint8Array | null> =>
    ipcRenderer.invoke('dialog:open-library'),
  saveImage: (data: Uint8Array, fileName: string, mime: string): Promise<string | null> =>
    ipcRenderer.invoke('dialog:save-image', data, fileName, mime),
  copyImage: (data: Uint8Array, mime: string): Promise<void> =>
    ipcRenderer.invoke('clipboard:copy-image', data, mime),
  copyFile: (data: Uint8Array, fileName: string, mime: string): Promise<void> =>
    ipcRenderer.invoke('clipboard:copy-file', data, fileName, mime)
}

contextBridge.exposeInMainWorld('happy', api)
