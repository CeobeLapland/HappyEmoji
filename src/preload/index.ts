import { contextBridge, ipcRenderer } from 'electron'
import type { PickedImage } from '../shared/types'

const api = {
  pickImages: (): Promise<PickedImage[]> => ipcRenderer.invoke('dialog:pick-images'),
  saveLibrary: (data: Uint8Array, fileName: string): Promise<boolean> =>
    ipcRenderer.invoke('dialog:save-library', data, fileName),
  openLibrary: (): Promise<Uint8Array | null> =>
    ipcRenderer.invoke('dialog:open-library')
}

contextBridge.exposeInMainWorld('happy', api)
