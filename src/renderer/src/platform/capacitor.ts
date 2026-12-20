import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { FilePicker, type PickedFile } from '@capawesome/capacitor-file-picker'
import { Filesystem, Directory } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import type { LanManifest, LanMetadataPatch, LanMetadataResult, PickedImage } from '@shared/types'
import type { GalleryEntry, Platform } from './types'

type SharedPayload = {
  images: { name: string; data: string }[]
}

interface ReceiveSharePlugin {
  getPending: () => Promise<SharedPayload>
  addListener: (
    eventName: 'shareReceived',
    listener: (payload: SharedPayload) => void
  ) => Promise<PluginListenerHandle>
}

interface GalleryPlugin {
  save: (options: { data: string; fileName: string; mime: string }) => Promise<{ uri: string }>
}

interface RecentGalleryPlugin {
  checkAccess: () => Promise<{ granted: boolean }>
  requestAccess: () => Promise<{ granted: boolean }>
  listSince: (options: { since: number; scope: string }) => Promise<{ images: GalleryEntry[] }>
  read: (options: { id: number; name: string }) => Promise<{ name: string; data: string }>
}

interface OcrPlugin {
  recognize: (options: { data: string }) => Promise<{
    text: string
    confidence: number
    durationMs: number
  }>
}

interface SystemUiPlugin {
  setBars: (options: { dark: boolean }) => Promise<void>
}

const ReceiveShare = registerPlugin<ReceiveSharePlugin>('ReceiveShare')
const HappyGallery = registerPlugin<GalleryPlugin>('HappyGallery')
const RecentGallery = registerPlugin<RecentGalleryPlugin>('RecentGallery')
const Ocr = registerPlugin<OcrPlugin>('Ocr')
const SystemUi = registerPlugin<SystemUiPlugin>('SystemUi')

function encodeBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return btoa(binary)
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value.replace(/^data:[^;]+;base64,/, ''))
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

function extensionOf(mime: string): string {
  if (mime === 'image/jpeg') return 'jpg'
  if (mime === 'image/gif') return 'gif'
  if (mime === 'image/webp') return 'webp'
  return 'png'
}

function safeName(fileName: string): string {
  return fileName.replace(/[\\/:*?"<>|]/g, '_').slice(0, 80)
}

function fileToImage(file: PickedFile, index: number): PickedImage | null {
  if (file.data) {
    return { name: file.name || `图片-${Date.now()}-${index}`, data: decodeBase64(file.data) }
  }
  return null
}

export const capacitorPlatform: Platform = {
  runtime: 'android',
  label: 'Android',
  capabilities: {
    systemDialog: false,
    clipboardImage: false,
    dragOut: false,
    clipboardWatch: false,
    folderSettings: false,
    autoBackup: false,
    saveToAlbum: true,
    systemShare: true,
    receiveShare: true,
    galleryScan: true,
    lanServer: false,
    lanSend: true,
    ocr: true,
    tray: false
  },

  async pickImages() {
    try {
      const result = await FilePicker.pickImages({ readData: true, limit: 0 })
      return result.files
        .map((file, index) => fileToImage(file, index))
        .filter((image): image is PickedImage => image !== null)
    } catch {
      return []
    }
  },

  async ocrImage(data) {
    const result = await Ocr.recognize({ data: encodeBase64(data) })
    return {
      text: String(result.text ?? ''),
      confidence: Math.round(Number(result.confidence) || 0),
      durationMs: Number(result.durationMs) || 0
    }
  },

  async saveImage(data, fileName, mime) {
    const result = await HappyGallery.save({
      data: encodeBase64(data),
      fileName: safeName(fileName),
      mime
    })
    return result.uri
  },

  async copyImage() {
    throw new Error('Android 端请使用分享')
  },

  async shareFile(data, fileName, mime) {
    const path = `share/${Date.now()}/${safeName(fileName) || `image.${extensionOf(mime)}`}`
    const { uri } = await Filesystem.writeFile({
      path,
      data: encodeBase64(data),
      directory: Directory.Cache,
      recursive: true
    })
    await Share.share({
      title: fileName,
      files: [uri],
      dialogTitle: '分享表情包'
    })
  },

  async saveLibrary(data, fileName) {
    const path = `backup/${safeName(fileName)}`
    const { uri } = await Filesystem.writeFile({
      path,
      data: encodeBase64(data),
      directory: Directory.Cache,
      recursive: true
    })
    await Share.share({
      title: fileName,
      files: [uri],
      dialogTitle: '保存整库备份'
    })
    return true
  },

  async openLibrary() {
    try {
      const result = await FilePicker.pickFiles({
        types: ['application/zip', 'application/octet-stream'],
        readData: true,
        limit: 1
      })
      const file = result.files[0]
      return file?.data ? decodeBase64(file.data) : null
    } catch {
      return null
    }
  },

  async autoBackupLibrary() {
    throw new Error('当前环境不支持自动备份')
  },

  async getSettings() {
    return null
  },
  async setCloseToTray() {
    return null
  },
  async setAutoStart() {
    return null
  },
  setTrayState() {},
  onTraySyncNow() {
    return () => {}
  },
  async setClipboardWatch() {},
  async setClipboardHotkey() {
    return null
  },
  async chooseSaveDir() {
    return null
  },
  async resetSaveDir() {
    return null
  },
  async openSettingsDir() {
    return false
  },
  async readClipboardImage() {
    return null
  },
  onClipboardImage: () => () => {},
  onClipboardEmpty: () => () => {},

  async prepareDrag() {
    return null
  },
  prepareDragSync: () => null,
  startDrag: () => {},

  onSharedImages(callback) {
    let handle: PluginListenerHandle | null = null
    let disposed = false

    void ReceiveShare.addListener('shareReceived', (payload) => {
      const images = (payload.images ?? [])
        .filter((image) => image.data)
        .map((image) => ({ name: image.name, data: decodeBase64(image.data) }))
      if (images.length > 0) callback(images)
    }).then((listener) => {
      if (disposed) void listener.remove()
      else handle = listener
    })

    return () => {
      disposed = true
      if (handle) void handle.remove()
    }
  },

  async takePendingShares() {
    if (!Capacitor.isNativePlatform()) return []
    try {
      const payload = await ReceiveShare.getPending()
      return (payload.images ?? [])
        .filter((image) => image.data)
        .map((image) => ({ name: image.name, data: decodeBase64(image.data) }))
    } catch {
      return []
    }
  },

  async galleryAccess() {
    try {
      return await RecentGallery.checkAccess()
    } catch {
      return { granted: false }
    }
  },

  async requestGalleryAccess() {
    try {
      return await RecentGallery.requestAccess()
    } catch {
      return { granted: false }
    }
  },

  async listRecentGallery(since, scope = 'chat') {
    try {
      const result = await RecentGallery.listSince({
        since,
        scope: scope === 'all' ? 'all' : scope === 'chat-screenshots' ? 'chat-screenshots' : 'chat'
      })
      return result.images ?? []
    } catch {
      return []
    }
  },

  async setSystemBars(dark) {
    try {
      await SystemUi.setBars({ dark })
    } catch {
      // 非 Android 或插件不可用时忽略
    }
  },

  async readGalleryImage(id, name) {
    try {
      const result = await RecentGallery.read({ id, name })
      return { name: result.name || name, data: decodeBase64(result.data) }
    } catch {
      return null
    }
  },

  startLanServer: async () => null,
  stopLanServer: async () => {},
  getLanInfo: async () => null,
  onLanBackup: () => () => {},
  onLanExportRequest: () => () => {},
  respondLanExport: async () => undefined,

  async sendLanBackup(data, fileName, url, pin) {
    const target = url.replace(/\/+$/, '')
    const total = data.byteLength
    const chunkSize = 1024 * 1024
    const uploadId =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`
    let offset = 0
    let attempts = 0
    while (offset < total) {
      const end = Math.min(total, offset + chunkSize)
      const chunk = data.subarray(offset, end)
      const isFinal = end >= total
      try {
        const response = await fetch(`${target}/api/backup/chunk`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            'X-Happy-Pin': pin,
            'X-Happy-File-Name': encodeURIComponent(fileName),
            'X-Happy-Upload-Id': uploadId,
            'X-Happy-Upload-Offset': String(offset),
            'X-Happy-Upload-Total': String(total),
            'X-Happy-Upload-Final': isFinal ? '1' : '0'
          },
          body: chunk as unknown as BodyInit
        })
        let payload: { ok?: boolean; error?: string; received?: number } | null = null
        try {
          payload = await response.json()
        } catch {
          payload = null
        }
        if (response.status === 409 && payload && typeof payload.received === 'number') {
          offset = payload.received
          attempts = 0
          continue
        }
        if (!response.ok || !payload?.ok) {
          const message = payload?.error ?? `电脑返回 ${response.status}`
          if (response.status === 401 || response.status === 400 || response.status === 413) {
            throw new Error(message)
          }
          throw new Error(message)
        }
        offset =
          typeof payload.received === 'number' && payload.received > offset
            ? payload.received
            : end
        attempts = 0
      } catch (error) {
        attempts += 1
        if (attempts >= 4) {
          if (
            error instanceof Error &&
            /PIN|超过|不合法|不完整|顺序|会话/.test(error.message)
          ) {
            throw error
          }
          throw new Error('连不上电脑，检查地址和端口；校园网请用 USB 模式填 127.0.0.1')
        }
        await new Promise((resolve) => setTimeout(resolve, 400 * attempts))
      }
    }
  },

  async fetchLanManifest(url, pin) {
    const target = url.replace(/\/+$/, '')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 30000)
    let response: Response
    try {
      response = await fetch(`${target}/api/manifest`, {
        headers: { 'X-Happy-Pin': pin },
        cache: 'no-store',
        signal: controller.signal
      })
    } catch {
      throw new Error('连不上电脑，检查地址和端口；校园网请用 USB 模式填 127.0.0.1')
    } finally {
      clearTimeout(timer)
    }

    if (!response.ok) {
      let payload: { error?: string } | null = null
      try {
        payload = await response.json()
      } catch {
        payload = null
      }
      throw new Error(payload?.error ?? `电脑返回 ${response.status}`)
    }

    let manifest: LanManifest
    try {
      manifest = (await response.json()) as LanManifest
    } catch {
      throw new Error('电脑返回的清单无法解析')
    }
    if (!manifest || manifest.version !== 1 || !Array.isArray(manifest.assets)) {
      throw new Error('电脑返回的清单版本不支持')
    }
    return manifest
  },

  async fetchLanBackup(url, pin, hashes) {
    const target = url.replace(/\/+$/, '')
    let total: number | null = null
    let offset = 0
    const parts: Uint8Array[] = []
    let attempts = 0

    // 按 Range 分块拉取，断线后从已下载的字节继续
    while (total === null || offset < total) {
      try {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 60000)
        let response: Response
        try {
          response = await fetch(`${target}/api/library`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Happy-Pin': pin,
              Range: `bytes=${offset}-`
            },
            body: JSON.stringify({ hashes }),
            cache: 'no-store',
            signal: controller.signal
          })
        } finally {
          clearTimeout(timer)
        }

        if (!response.ok) {
          let payload: { error?: string } | null = null
          try {
            payload = await response.json()
          } catch {
            payload = null
          }
          throw new Error(payload?.error ?? `电脑返回 ${response.status}`)
        }

        if (response.status !== 206) {
          // 旧版电脑端不支持 Range：直接收完整包
          const full = new Uint8Array(await response.arrayBuffer())
          if (full.byteLength === 0) throw new Error('电脑返回了空备份')
          return { data: full, fileName: '电脑新增.zip' }
        }

        const range = response.headers.get('content-range') ?? ''
        const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(range)
        const buffer = new Uint8Array(await response.arrayBuffer())
        if (buffer.byteLength === 0) throw new Error('电脑返回了空备份')
        parts.push(buffer)
        if (match) {
          total = Number(match[3])
          offset = Number(match[2]) + 1
        } else {
          offset += buffer.byteLength
        }
        attempts = 0
      } catch (error) {
        attempts += 1
        if (attempts >= 4) {
          if (error instanceof Error && /PIN|没有请求|打包失败|空备份/.test(error.message)) {
            throw error
          }
          throw new Error('连不上电脑，检查地址和端口；校园网请用 USB 模式填 127.0.0.1')
        }
        await new Promise((resolve) => setTimeout(resolve, 400 * attempts))
      }
    }

    if (!total || offset < total) throw new Error('电脑备份下载不完整，请重试')
    const data = new Uint8Array(total)
    let position = 0
    for (const part of parts) {
      data.set(part, position)
      position += part.byteLength
    }
    return { data, fileName: '电脑新增.zip' }
  },

  async pushLanMetadata(url, pin, patch) {
    const target = url.replace(/\/+$/, '')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 30000)
    let response: Response
    try {
      response = await fetch(`${target}/api/metadata`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Happy-Pin': pin
        },
        body: JSON.stringify(patch),
        cache: 'no-store',
        signal: controller.signal
      })
    } catch {
      throw new Error('连不上电脑，检查地址和端口；校园网请用 USB 模式填 127.0.0.1')
    } finally {
      clearTimeout(timer)
    }

    let payload: (LanMetadataResult & { ok?: boolean; error?: string }) | null = null
    try {
      payload = await response.json()
    } catch {
      payload = null
    }

    if (!response.ok || !payload) {
      throw new Error(payload?.error ?? `电脑返回 ${response.status}`)
    }
    return {
      updated: Number(payload.updated) || 0,
      collections: Number(payload.collections) || 0,
      deleted: Number(payload.deleted) || 0,
      restored: Number(payload.restored) || 0,
      conflicts: Number(payload.conflicts) || 0
    }
  }
}
