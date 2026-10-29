import type { PickedImage } from '../shared/types'

declare global {
  interface Window {
    happy: {
      pickImages: () => Promise<PickedImage[]>
      saveLibrary: (data: Uint8Array, fileName: string) => Promise<boolean>
      openLibrary: () => Promise<Uint8Array | null>
      saveImage: (data: Uint8Array, fileName: string, mime: string) => Promise<string | null>
      copyImage: (data: Uint8Array, mime: string) => Promise<void>
      copyFile: (data: Uint8Array, fileName: string, mime: string) => Promise<void>
    }
  }
}

export {}
