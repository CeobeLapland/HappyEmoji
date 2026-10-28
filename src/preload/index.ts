import { contextBridge, ipcRenderer } from 'electron'
import type { PickedImage } from '../shared/types'

const api = {
  pickImages: (): Promise<PickedImage[]> => ipcRenderer.invoke('dialog:pick-images')
}

contextBridge.exposeInMainWorld('happy', api)
