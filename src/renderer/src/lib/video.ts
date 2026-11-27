const MP4_BRANDS = new Set([
  'isom',
  'iso2',
  'iso4',
  'iso5',
  'mp41',
  'mp42',
  'avc1',
  'M4V ',
  'qt  ',
  'dash',
  'MSNV'
])

/**
 * Android / Google Motion Photo 把 MP4 追加在 JPEG 后面。
 * 这里不解析 XMP，直接从 JPEG 里找第一个可信的 `ftyp` box。
 * Apple Live Photo 的 HEIC 不包含视频，需直接选择导出的 .mov。
 */
export function extractMotionPhotoVideo(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < 16) return null
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null

  const limit = bytes.length - 12
  for (let index = 4; index <= limit; index += 1) {
    if (
      bytes[index] !== 0x66 ||
      bytes[index + 1] !== 0x74 ||
      bytes[index + 2] !== 0x79 ||
      bytes[index + 3] !== 0x70
    ) {
      continue
    }

    const brand = String.fromCharCode(
      bytes[index + 4],
      bytes[index + 5],
      bytes[index + 6],
      bytes[index + 7]
    )
    if (!MP4_BRANDS.has(brand)) continue

    const start = index - 4
    if (start <= 0) continue
    const size =
      ((bytes[start] << 24) |
        (bytes[start + 1] << 16) |
        (bytes[start + 2] << 8) |
        bytes[start + 3]) >>>
      0
    if (size !== 0 && size < 8) continue

    return bytes.subarray(start)
  }

  return null
}

const VIDEO_EXTENSION_MIME: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  ogv: 'video/ogg'
}

export function videoMimeForName(name: string): string | null {
  const extension = name.split('.').pop()?.toLowerCase() ?? ''
  return VIDEO_EXTENSION_MIME[extension] ?? null
}
