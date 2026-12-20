import type { OcrResult, PickedImage } from '@shared/types'
import type { Worker } from 'tesseract.js'
import type { Platform } from './types'

function pickFiles(accept: string, multiple: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.multiple = multiple
    input.style.position = 'fixed'
    input.style.left = '-9999px'
    input.style.top = '-9999px'
    document.body.appendChild(input)

    let settled = false
    const finish = (files: File[]): void => {
      if (settled) return
      settled = true
      window.removeEventListener('focus', onFocus)
      input.remove()
      resolve(files)
    }
    const onFocus = (): void => {
      window.setTimeout(() => {
        if (!settled && (!input.files || input.files.length === 0)) finish([])
      }, 400)
    }
    input.addEventListener('change', () => finish(Array.from(input.files ?? [])))
    window.addEventListener('focus', onFocus)
    input.click()
  })
}

async function filesToPicked(files: File[]): Promise<PickedImage[]> {
  const result: PickedImage[] = []
  for (const file of files) {
    try {
      const data = new Uint8Array(await file.arrayBuffer())
      if (data.byteLength > 0) result.push({ name: file.name || '粘贴图片.png', data })
    } catch {
      // 单个文件读取失败跳过
    }
  }
  return result
}

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName || 'download'
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 60000)
}

async function toPngBlob(data: Uint8Array, mime: string): Promise<Blob> {
  if (mime === 'image/png') return new Blob([new Uint8Array(data)], { type: 'image/png' })
  const bitmap = await createImageBitmap(
    new Blob([new Uint8Array(data)], { type: mime || 'image/png' })
  )
  try {
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法创建画布')
    ctx.drawImage(bitmap, 0, 0)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('转换为 PNG 失败')
    return blob
  } finally {
    bitmap.close()
  }
}

let ocrWorkerPromise: Promise<Worker> | null = null

function getOcrWorker(): Promise<Worker> {
  if (!ocrWorkerPromise) {
    ocrWorkerPromise = (async () => {
      const { createWorker, OEM } = await import('tesseract.js')
      const base = window.location.origin
      try {
        return await createWorker(['chi_sim', 'eng'], OEM.LSTM_ONLY, {
          workerPath: `${base}/ocr/worker.min.js`,
          corePath: `${base}/ocr/core`,
          langPath: `${base}/ocr/tessdata`,
          logger: () => {},
          gzip: true
        })
      } catch (error) {
        throw new Error(
          `网页端文字识别初始化失败：${
            error instanceof Error ? error.message : '请确认已运行 npm run web:build 并部署 /ocr 资源'
          }`
        )
      }
    })().catch((error) => {
      ocrWorkerPromise = null
      throw error
    })
  }
  return ocrWorkerPromise
}

const canClipboardImage =
  typeof navigator !== 'undefined' &&
  typeof window !== 'undefined' &&
  Boolean(navigator.clipboard?.write) &&
  'ClipboardItem' in window

export const webPlatform: Platform = {
  runtime: 'web',
  label: '浏览器',
  capabilities: {
    // 用文件选择器选图/导入备份（桌面语义是系统对话框，网页端同样能拿到文件字节）
    systemDialog: true,
    clipboardImage: canClipboardImage,
    dragOut: false,
    clipboardWatch: false,
    folderSettings: false,
    autoBackup: false,
    saveToAlbum: false,
    systemShare: false,
    receiveShare: false,
    galleryScan: false,
    lanServer: false,
    lanSend: false,
    ocr: true,
    tray: false
  },

  pickImages: async () => {
    const files = await pickFiles('image/*,.heic,.heif', true)
    return filesToPicked(files)
  },

  ocrImage: async (data) => {
    if (data.length === 0) throw new Error('图片内容为空')
    const started = Date.now()
    const worker = await getOcrWorker()
    const result = await worker.recognize(new Blob([new Uint8Array(data)], { type: 'image/png' }))
    return {
      text: String(result.data.text ?? '')
        .replace(/\r\n/g, '\n')
        .trim(),
      confidence: Math.round(Number(result.data.confidence) || 0),
      durationMs: Date.now() - started
    } satisfies OcrResult
  },

  saveImage: async (data, fileName, mime) => {
    downloadBlob(new Blob([new Uint8Array(data)], { type: mime || 'application/octet-stream' }), fileName)
    return fileName
  },

  copyImage: async (data, mime) => {
    if (!canClipboardImage) {
      throw new Error('当前浏览器不支持写入图片剪贴板，请改用「另存为」或右键复制图片')
    }
    const png = await toPngBlob(data, mime)
    const ClipboardItemCtor = (
      window as unknown as {
        ClipboardItem: new (items: Record<string, Blob>) => unknown
      }
    ).ClipboardItem
    await navigator.clipboard.write([new ClipboardItemCtor({ 'image/png': png })] as unknown as ClipboardItems)
  },

  shareFile: async (data, fileName, mime) => {
    const file = new File([new Uint8Array(data)], fileName, {
      type: mime || 'application/octet-stream'
    })
    const nav = navigator as unknown as {
      share?: (payload: { files?: File[]; title?: string }) => Promise<void>
      canShare?: (payload: { files?: File[] }) => boolean
    }
    if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file], title: fileName })
        return
      } catch {
        // 用户取消分享或系统不支持时回退为下载
      }
    }
    downloadBlob(file, fileName)
  },

  saveLibrary: async (data, fileName) => {
    downloadBlob(new Blob([new Uint8Array(data)], { type: 'application/zip' }), fileName)
    return true
  },

  openLibrary: async () => {
    const files = await pickFiles('.zip,application/zip', false)
    const picked = await filesToPicked(files)
    return picked[0]?.data ?? null
  },

  autoBackupLibrary: async () => {
    throw new Error('网页端不支持自动备份到本地目录，请用整库导出或云同步')
  },

  getSettings: async () => null,
  setCloseToTray: async () => null,
  setAutoStart: async () => null,
  setTrayState: () => {},
  onTraySyncNow: () => () => {},
  setClipboardWatch: async () => {},
  setClipboardHotkey: async () => null,
  chooseSaveDir: async () => null,
  resetSaveDir: async () => null,
  openSettingsDir: async () => false,
  readClipboardImage: async () => null,
  onClipboardImage: () => () => {},
  onClipboardEmpty: () => () => {},

  prepareDrag: async () => null,
  prepareDragSync: () => null,
  startDrag: () => {},

  onSharedImages: () => () => {},
  takePendingShares: async () => [],

  galleryAccess: async () => ({ granted: false }),
  requestGalleryAccess: async () => ({ granted: false }),
  listRecentGallery: async () => [],
  readGalleryImage: async () => null,

  startLanServer: async () => null,
  stopLanServer: async () => {},
  getLanInfo: async () => null,
  onLanBackup: () => () => {},
  onLanExportRequest: () => () => {},
  respondLanExport: async () => undefined,
  sendLanBackup: async () => {
    throw new Error('网页端不支持互传，请使用云同步')
  },
  fetchLanManifest: async () => {
    throw new Error('网页端不支持互传，请使用云同步')
  },
  fetchLanBackup: async () => {
    throw new Error('网页端不支持互传，请使用云同步')
  },
  pushLanMetadata: async () => {
    throw new Error('网页端不支持互传，请使用云同步')
  }
}
