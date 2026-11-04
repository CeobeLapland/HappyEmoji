import decodeHeic from 'heic-decode'

export async function convertHeic(data: Uint8Array): Promise<Uint8Array> {
  const decoded = await decodeHeic({ buffer: data })

  const source = document.createElement('canvas')
  source.width = decoded.width
  source.height = decoded.height
  const sourceCtx = source.getContext('2d')
  if (!sourceCtx) throw new Error('无法创建画布')

  const image = sourceCtx.createImageData(decoded.width, decoded.height)
  image.data.set(decoded.data)
  sourceCtx.putImageData(image, 0, 0)

  const canvas = document.createElement('canvas')
  canvas.width = decoded.width
  canvas.height = decoded.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建画布')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(source, 0, 0)

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => (result ? resolve(result) : reject(new Error('HEIC 转换失败'))),
      'image/jpeg',
      0.92
    )
  })

  return new Uint8Array(await blob.arrayBuffer())
}
