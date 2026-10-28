import type { PickedImage } from '../shared/types'

declare global {
  interface Window {
    happy: {
      pickImages: () => Promise<PickedImage[]>
    }
  }
}

export {}
