import type { PickedImage } from '../shared/types'

declare global {
  interface Window {
    happy: {
      pickImages: () => Promise<PickedImage[]>
      saveLibrary: (data: Uint8Array, fileName: string) => Promise<boolean>
      openLibrary: () => Promise<Uint8Array | null>
    }
  }
}

export {}
