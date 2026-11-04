declare module 'heic-decode' {
  export type HeicDecodeResult = {
    width: number
    height: number
    data: Uint8ClampedArray
  }

  export default function decode(options: {
    buffer: Uint8Array | ArrayBuffer
  }): Promise<HeicDecodeResult>
}
