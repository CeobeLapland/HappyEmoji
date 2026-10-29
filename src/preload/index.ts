import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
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
  }
}

contextBridge.exposeInMainWorld('happy', api)
