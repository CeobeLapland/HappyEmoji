export function isImageAvatar(avatar?: string | null): avatar is string {
  return Boolean(avatar && avatar.startsWith('data:image/'))
}

export function avatarInitial(name?: string | null): string {
  return (Array.from((name ?? '').trim())[0] ?? 'H').toUpperCase()
}

// 把任意图片裁成居中正方形并压成 96×96 WebP data URL，用于头像上传
export async function fileToAvatarDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file)
  try {
    const side = Math.min(bitmap.width, bitmap.height)
    if (side <= 0) throw new Error('图片尺寸不合法')
    const sx = Math.floor((bitmap.width - side) / 2)
    const sy = Math.floor((bitmap.height - side) / 2)
    const canvas = document.createElement('canvas')
    canvas.width = 96
    canvas.height = 96
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法创建画布')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, 96, 96)
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/webp', 0.82)
    )
    if (!blob) throw new Error('图片压缩失败')
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(new Error('读取图片失败'))
      reader.readAsDataURL(blob)
    })
  } finally {
    bitmap.close()
  }
}
