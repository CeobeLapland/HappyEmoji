import { create } from 'zustand'
import type { OcrResult, PickedImage } from '@shared/types'
import { platform } from '../platform'
import { applyMetadataPatch, backupFileName, createBackup, restoreBackup } from './backup'
import {
  CloudError,
  changeCloudPassword,
  clearCloudSession,
  clearCollectionDeletions,
  cloudTokenNeedsRefresh,
  deleteCloudAccount,
  forgetCollectionDeletion,
  loginAccount,
  logoutCloudAccount,
  postSyncLog,
  readCloudAutoSync,
  readCloudSession,
  refreshCloudToken,
  registerAccount,
  registerCloudDevice,
  rememberCollectionDeletion,
  resetCloudSyncState,
  saveCloudSession,
  saveLastCloudRev,
  saveLastCloudSync,
  updateCloudProfile,
  type CloudSession
} from './cloud'
import { syncCloud } from './cloudSync'
import { collectionSubtreeIds } from './collectionTree'
import { renderBatchAnimatedImage, renderBatchImage, type BatchOptions } from './batch'
import { GifTooLargeError } from './gif'
import {
  assetManualOrder,
  buildManualOrderAssignments,
  clearLegacyManualOrder,
  planLegacyManualOrder,
  planManualOrderMove,
  planManualOrderSwap,
  readLegacyManualOrder,
  type ManualOrderAssignment
} from './manualOrder'
import {
  deleteAssetsPermanently,
  deleteCollection as deleteCollectionRecord,
  deleteConflict,
  deleteTombstone,
  findByHash,
  getAsset,
  getConflict,
  listAssets,
  listCollections,
  listConflicts,
  listDeletedAssets,
  listTombstones,
  putAsset,
  recordTombstone,
  saveAsset,
  saveCollection,
  setAssetsCollection,
  updateAssets
} from './db'
import { encodeGif } from './gif'
import { convertHeic } from './heic'
import {
  detectImageMime,
  displayName,
  isAnimatedWebp,
  makeThumbnail,
  mimeOf,
  sha256Hex
} from './image'
import { recognizeAsset, tagCandidates, type OcrOptions } from './ocr'
import { videoBlobToGif, videoMimeForName } from './video'
import { readTrashLimitMb, readTrashRetentionDays } from './prefs'
import { computeAssetPhash, computeDHash } from './similar'
import { assetStamp, tombstoneStamp } from './sync'
import type { Asset, AssetConflict, Collection } from './types'
import { decodeAnimatedWebp } from './webp'

type ImportOutcome = 'added' | 'duplicate' | 'updated'
type AssetPatch = Partial<Pick<Asset, 'name' | 'note' | 'tags' | 'ocrText'>>

const AUTO_SYNC_INTERVAL_MS = 5 * 60 * 1000
let lastAutoSyncAt = 0

async function recordTombstonesFor(ids: string[], deletedAt: number): Promise<void> {
  for (const id of ids) {
    const asset = await getAsset(id)
    if (asset) await recordTombstone(asset.hash, deletedAt)
  }
}

async function clearTombstonesFor(ids: string[]): Promise<void> {
  for (const id of ids) {
    const asset = await getAsset(id)
    if (asset) await deleteTombstone(asset.hash)
  }
}

async function prepareImportedImage(
  data: Uint8Array,
  mime: string
): Promise<{ data: Uint8Array; mime: string }> {
  if (mime === 'image/webp' && isAnimatedWebp(data)) {
    try {
      const decoded = await decodeAnimatedWebp(data)
      const gif = await encodeGif(decoded.frames)
      return { data: new Uint8Array(await gif.arrayBuffer()), mime: 'image/gif' }
    } catch {
      return { data, mime }
    }
  }

  if (mime === 'image/heic') {
    return { data: await convertHeic(data), mime: 'image/jpeg' }
  }

  return { data, mime }
}

async function importOne(file: PickedImage): Promise<ImportOutcome> {
  const raw = new Uint8Array(file.data)
  const detected = detectImageMime(raw) ?? mimeOf(file.name)
  if (!detected) throw new Error('不支持的格式')

  const prepared = await prepareImportedImage(raw, detected)
  const data = prepared.data
  const mime = prepared.mime

  const hash = await sha256Hex(data)
  const existing = await findByHash(hash)
  if (existing) {
    const expectedType = mime === 'image/gif' ? 'animated' : 'static'
    const expectedFormat = mime.replace('image/', '')
    if (existing.format.toLowerCase() !== expectedFormat || existing.type !== expectedType) {
      await putAsset({
        ...existing,
        format: expectedFormat,
        type: expectedType,
        updatedAt: Date.now()
      })
      return 'updated'
    }
    return 'duplicate'
  }

  const original = new Blob([new Uint8Array(data)], { type: mime })
  const decoded = await makeThumbnail(original)
  const phash = await computeDHash(decoded.thumb).catch(() => undefined)
  const now = Date.now()

  const asset: Asset = {
    id: crypto.randomUUID(),
    name: displayName(file.name),
    type: mime === 'image/gif' ? 'animated' : 'static',
    format: mime.replace('image/', ''),
    width: decoded.width,
    height: decoded.height,
    bytes: original.size,
    hash,
    createdAt: now,
    updatedAt: now,
    favorite: false,
    tags: [],
    note: '',
    collectionIds: [],
    phash
  }

  await saveAsset(asset, original, decoded.thumb)
  await deleteTombstone(hash)
  return 'added'
}

type LibraryState = {
  assets: Asset[]
  trash: Asset[]
  collections: Collection[]
  conflicts: AssetConflict[]
  loading: boolean
  importing: boolean
  message: string | null
  batchProgress: { done: number; total: number } | null
  ocrProgress: { done: number; total: number } | null
  phashProgress: { done: number; total: number } | null
  cloudSession: CloudSession | null
  cloudSyncing: boolean
  cloudError: string | null
  cloudLogin: (server: string, username: string, password: string) => Promise<void>
  cloudRegister: (
    server: string,
    username: string,
    password: string,
    inviteCode?: string
  ) => Promise<void>
  cloudLogout: () => Promise<void>
  cloudUpdateProfile: (patch: { displayName?: string; avatar?: string; bio?: string }) => Promise<void>
  cloudChangePassword: (currentPassword: string, newPassword: string) => Promise<void>
  cloudDeleteAccount: (password: string) => Promise<void>
  cloudSyncNow: (options?: { silent?: boolean }) => Promise<void>
  maybeAutoSync: () => Promise<void>
  dismissConflict: (hash: string) => Promise<void>
  restoreConflict: (hash: string) => Promise<void>
  load: () => Promise<void>
  refreshLibrary: () => Promise<void>
  importImages: () => Promise<void>
  importFiles: (files: PickedImage[]) => Promise<void>
  saveExport: (blob: Blob, name: string) => Promise<string>
  saveStickerBatch: (
    files: { blob: Blob; name: string }[],
    tag: string
  ) => Promise<{ added: number; existing: number; failed: number }>
  notify: (message: string) => void
  toggleFavorite: (id: string) => Promise<void>
  trashAsset: (id: string) => Promise<void>
  restoreAsset: (id: string) => Promise<void>
  updateAsset: (id: string, patch: AssetPatch) => Promise<void>
  saveManualOrder: (orderedIds: string[]) => Promise<void>
  swapManualAssets: (sourceId: string, targetId: string) => Promise<boolean>
  moveManualAsset: (
    sourceId: string,
    targetId: string,
    side: 'before' | 'after'
  ) => Promise<boolean>
  recordUsage: (id: string) => Promise<void>
  renameAsset: (id: string, name: string) => Promise<void>
  restoreAssets: (ids: string[]) => Promise<void>
  deleteAssets: (ids: string[]) => Promise<void>
  addTag: (id: string, tag: string) => Promise<void>
  removeTag: (id: string, tag: string) => Promise<void>
  createCollection: (name: string, parentId?: string | null) => Promise<string | null>
  deleteCollection: (id: string) => Promise<void>
  setCollectionParent: (id: string, parentId: string | null) => Promise<boolean>
  addAssetsToCollection: (ids: string[], collectionId: string) => Promise<void>
  removeAssetFromCollection: (id: string, collectionId: string) => Promise<void>
  batchAddTag: (ids: string[], tag: string) => Promise<void>
  batchRemoveTag: (ids: string[], tag: string) => Promise<void>
  renameTag: (oldTag: string, newTag: string) => Promise<void>
  deleteTag: (tag: string) => Promise<void>
  purgeExpiredTrash: (days: number) => Promise<number>
  purgeTrashOverLimit: (limitMb: number) => Promise<number>
  batchSetFavorite: (ids: string[], favorite: boolean) => Promise<void>
  batchTrash: (ids: string[]) => Promise<void>
  batchConvert: (ids: string[], options: BatchOptions) => Promise<void>
  ocrAsset: (id: string, options?: OcrOptions) => Promise<OcrResult | null>
  ocrAssets: (ids: string[], options?: { autoTag?: boolean }) => Promise<void>
  ensurePhashes: () => Promise<void>
  batchRename: (ids: string[], prefix: string, suffix: string) => Promise<void>
  emptyTrash: () => Promise<void>
  exportLibrary: () => Promise<void>
  importLibrary: (mode?: 'merge' | 'replace') => Promise<void>
  sendLibraryToLan: (url: string, pin: string) => Promise<void>
  receiveLibraryFromLan: (url: string, pin: string) => Promise<void>
  importLanBackup: (data: Uint8Array) => Promise<void>
  clearMessage: () => void
}

export const useLibrary = create<LibraryState>((set, get) => {
  const refresh = async (): Promise<void> => {
    const [assets, trash, collections, conflicts] = await Promise.all([
      listAssets(),
      listDeletedAssets(),
      listCollections(),
      listConflicts()
    ])
    set({ assets, trash, collections, conflicts })
  }

  const fail = (): void => {
    set({ message: '操作失败，请重试' })
  }

  const applyManualOrderAssignments = async (
    assignments: ManualOrderAssignment[]
  ): Promise<void> => {
    if (assignments.length === 0) return
    const values = new Map(assignments.map((item) => [item.id, item.manualOrder]))
    await updateAssets(Array.from(values.keys()), (asset) => {
      const value = values.get(asset.id)
      if (value === undefined || assetManualOrder(asset) === value) return asset
      return { ...asset, manualOrder: value }
    })
  }

  let phashTask: Promise<void> | null = null
  const ensurePhashes = async (): Promise<void> => {
    if (phashTask) return phashTask
    phashTask = (async () => {
      const all = await listAssets()
      const missing = all.filter((asset) => !asset.phash)
      if (missing.length === 0) return

      set({ phashProgress: { done: 0, total: missing.length } })
      let done = 0
      for (const asset of missing) {
        try {
          const current = await getAsset(asset.id)
          if (current && current.deletedAt === undefined && !current.phash) {
            const phash = await computeAssetPhash(current)
            if (phash) {
              const updated: Asset = { ...current, phash }
              await putAsset(updated)
              set((state) => ({
                assets: state.assets.map((item) =>
                  item.id === current.id ? updated : item
                )
              }))
            }
          }
        } catch {
          // 单张失败跳过，下次再试
        }
        done += 1
        if (done % 5 === 0) {
          set({ phashProgress: { done, total: missing.length } })
          await new Promise((resolve) => setTimeout(resolve, 0))
        }
      }
      set({ phashProgress: null })
    })()
      .catch(() => {
        set({ phashProgress: null })
      })
      .finally(() => {
        phashTask = null
      })
    return phashTask
  }

  const runImport = async (files: PickedImage[]): Promise<void> => {
    if (files.length === 0) return

    set({ importing: true, message: null })

    let added = 0
    let duplicate = 0
    let updated = 0
    let failed = 0
    let livePhotos = 0

    // Apple Live Photo：同名 HEIC/HEIF + MOV/MP4 自动配对，复用视频转 GIF 管线生成动图
    const stemOf = (name: string): string => name.replace(/\.[^.]+$/, '').toLowerCase()
    const isHeicName = (name: string): boolean => /\.(heic|heif)$/i.test(name)
    const videoByStem = new Map<string, PickedImage>()
    for (const file of files) {
      if (videoMimeForName(file.name)) videoByStem.set(stemOf(file.name), file)
    }
    const pairs: { heic: PickedImage; video: PickedImage }[] = []
    const paired = new Set<PickedImage>()
    for (const file of files) {
      if (!isHeicName(file.name)) continue
      const video = videoByStem.get(stemOf(file.name))
      if (!video) continue
      pairs.push({ heic: file, video })
      paired.add(file)
      paired.add(video)
    }

    try {
      for (const pair of pairs) {
        const stem = displayName(pair.heic.name)
        try {
          set({ message: `正在把 Live Photo「${stem}」转成动图…` })
          const mime = videoMimeForName(pair.video.name) ?? 'video/quicktime'
          const source = new Blob([new Uint8Array(pair.video.data)], { type: mime })
          const result = await videoBlobToGif(source, {
            fps: 10,
            maxDuration: 3,
            maxSide: 320,
            maxFrames: platform.runtime === 'android' ? 30 : 60,
            background: 'white'
          })
          const gifBlob = new Blob([await result.blob.arrayBuffer()], { type: 'image/gif' })
          await get().saveExport(gifBlob, `${stem}_LivePhoto.gif`)
          livePhotos += 1
        } catch {
          failed += 1
        }
      }

      for (const file of files) {
        if (paired.has(file)) continue
        try {
          const outcome = await importOne(file)
          if (outcome === 'added') added += 1
          else if (outcome === 'updated') updated += 1
          else duplicate += 1
        } catch {
          failed += 1
        }
      }

      await refresh()
      const parts = [`已入库 ${added} 张`]
      if (livePhotos > 0) parts.push(`自动配对 Live Photo ${livePhotos} 组`)
      if (updated > 0) parts.push(`修复 ${updated} 张格式信息`)
      if (duplicate > 0) parts.push(`跳过 ${duplicate} 张重复`)
      if (failed > 0) parts.push(`失败 ${failed} 张`)

      set({ importing: false, message: parts.join('，') })
    } catch {
      set({ importing: false, message: '入库失败，请重试' })
    }
  }

  return {
    assets: [],
    trash: [],
    collections: [],
    conflicts: [],
    loading: true,
    importing: false,
    message: null,
    batchProgress: null,
    ocrProgress: null,
    phashProgress: null,
    cloudSession: readCloudSession(),
    cloudSyncing: false,
    cloudError: null,

    load: async () => {
      try {
        await refresh()

        const legacyOrder = readLegacyManualOrder()
        if (legacyOrder.length > 0) {
          const activeAssets = get().assets
          if (
            activeAssets.length > 0 &&
            !activeAssets.some((asset) => assetManualOrder(asset) !== null)
          ) {
            const assignments = planLegacyManualOrder(activeAssets, legacyOrder)
            await applyManualOrderAssignments(assignments)
            await refresh()
          }
          clearLegacyManualOrder()
        }

        const days = readTrashRetentionDays()
        if (days > 0) {
          const cutoff = Date.now() - days * 24 * 60 * 60 * 1000
          const expired = get()
            .trash.filter((asset) => asset.deletedAt !== undefined && asset.deletedAt < cutoff)
            .map((asset) => asset.id)
          if (expired.length > 0) {
            await deleteAssetsPermanently(expired)
            await refresh()
            set({ message: `已自动清理回收站 ${expired.length} 张超过 ${days} 天的表情` })
          }
        }

        const limitMb = readTrashLimitMb()
        if (limitMb > 0) {
          await get().purgeTrashOverLimit(limitMb)
        }

        set({ loading: false })
        window.setTimeout(() => {
          void ensurePhashes()
        }, 1500)
      } catch {
        set({ loading: false, message: '图库读取失败，请重启应用再试' })
      }
    },

    refreshLibrary: async () => {
      await refresh()
      void ensurePhashes()
    },

    ensurePhashes,

    cloudLogin: async (server, username, password) => {
      if (get().cloudSyncing) return
      set({ message: '正在登录云端账号…' })
      try {
        const session = await loginAccount(server, username, password)
        saveCloudSession(session)
        set({ cloudSession: session, message: `已登录 ${session.user.displayName}` })
        await get().cloudSyncNow()
      } catch (error) {
        set({
          message: error instanceof Error ? error.message : '登录失败，请检查地址与账号'
        })
      }
    },

    cloudRegister: async (server, username, password, inviteCode) => {
      if (get().cloudSyncing) return
      set({ message: '正在注册云端账号…' })
      try {
        const session = await registerAccount(server, username, password, inviteCode)
        saveCloudSession(session)
        set({ cloudSession: session, message: `已注册并登录 ${session.user.displayName}` })
        await get().cloudSyncNow()
      } catch (error) {
        set({
          message: error instanceof Error ? error.message : '注册失败，请检查地址与用户名'
        })
      }
    },

    cloudLogout: async () => {
      const session = get().cloudSession
      if (session) {
        try {
          await logoutCloudAccount(session)
        } catch {
          // 服务端不可达时仍清掉本地会话
        }
      }
      clearCloudSession()
      set({ cloudSession: null, cloudError: null, message: '已退出云端账号' })
    },

    cloudUpdateProfile: async (patch) => {
      const session = get().cloudSession
      if (!session) return
      const user = await updateCloudProfile(session, patch)
      const next: CloudSession = { ...session, user: { ...session.user, ...user } }
      saveCloudSession(next)
      set({ cloudSession: next, message: '个人资料已更新' })
    },

    cloudChangePassword: async (currentPassword, newPassword) => {
      const session = get().cloudSession
      if (!session) return
      const next = await changeCloudPassword(session, currentPassword, newPassword)
      saveCloudSession(next)
      set({ cloudSession: next, message: '密码已修改，其他设备需要重新登录' })
    },

    cloudDeleteAccount: async (password) => {
      const session = get().cloudSession
      if (!session) return
      await deleteCloudAccount(session, password)
      clearCloudSession()
      set({
        cloudSession: null,
        cloudError: null,
        message: '云端账号已注销，云端数据已删除；本地图库保留'
      })
    },

    cloudSyncNow: async (options) => {
      let session = get().cloudSession
      if (!session) {
        set({ message: '先登录云端账号' })
        return
      }
      if (get().cloudSyncing) return

      const silent = Boolean(options?.silent)
      if (silent) {
        set({ cloudSyncing: true, cloudError: null })
      } else {
        set({ cloudSyncing: true, cloudError: null, message: '正在连接云端…' })
      }

      const startedAt = Date.now()
      const deviceName =
        platform.runtime === 'android'
          ? 'Android 手机'
          : platform.runtime === 'desktop'
            ? 'Windows 桌面端'
            : '浏览器'

      try {
        if (cloudTokenNeedsRefresh(session.token)) {
          try {
            const refreshed = await refreshCloudToken(session)
            saveCloudSession(refreshed)
            session = refreshed
            set({ cloudSession: refreshed })
          } catch {
            // 刷新失败时继续用旧 token；真正 401 时再提示重新登录
          }
        }

        try {
          await registerCloudDevice(session, deviceName, platform.runtime)
        } catch {
          // 设备登记失败不影响同步
        }

        const result = await syncCloud(
          session,
          silent ? () => {} : (message) => set({ message })
        )
        saveLastCloudSync(session)
        saveLastCloudRev(session, result.revision)
        lastAutoSyncAt = Date.now()
        void postSyncLog(session, {
          uploaded: result.uploaded,
          downloaded: result.downloaded,
          updated: result.updated,
          deleted: result.deleted,
          conflicts: result.conflicts,
          failed: result.failed,
          durationMs: Date.now() - startedAt,
          deviceName
        }).catch(() => {})
        await refresh()
        void ensurePhashes()

        const parts: string[] = []
        if (result.downloaded > 0) parts.push(`下载 ${result.downloaded} 张`)
        if (result.added > 0) parts.push(`上传 ${result.added} 张`)
        if (result.updated > 0) parts.push(`更新 ${result.updated} 张资料`)
        if (result.restored > 0) parts.push(`恢复 ${result.restored} 张`)
        if (result.deleted > 0) parts.push(`删除 ${result.deleted} 张`)
        if (result.collections > 0) parts.push(`合集 ${result.collections} 个`)
        if (result.cards > 0) parts.push('角色卡已更新')
        if (result.conflicts > 0) parts.push(`冲突 ${result.conflicts} 张（已保留副本）`)
        if (result.failed > 0) parts.push(`失败 ${result.failed} 张`)

        const summary =
          parts.length > 0 ? `云端同步完成：${parts.join('，')}` : '云端已是最新'
        if (silent && parts.length === 0) {
          set({ cloudSyncing: false, cloudError: null })
        } else {
          set({
            cloudSyncing: false,
            cloudError: null,
            message: summary
          })
        }
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : '云端同步失败，请重试'

        if (error instanceof CloudError && error.status === 401) {
          clearCloudSession()
          set({
            cloudSession: null,
            cloudSyncing: false,
            cloudError: null,
            message: '登录已过期，请重新登录云端账号'
          })
          return
        }

        if (silent) {
          set({ cloudSyncing: false, cloudError: errorMessage })
          return
        }

        set({ cloudSyncing: false, cloudError: errorMessage, message: errorMessage })
      }
    },

    maybeAutoSync: async () => {
      const session = get().cloudSession
      if (!session || get().cloudSyncing || !readCloudAutoSync()) return

      const now = Date.now()
      if (now - lastAutoSyncAt < AUTO_SYNC_INTERVAL_MS) return
      lastAutoSyncAt = now
      await get().cloudSyncNow({ silent: true })
    },

    dismissConflict: async (hash) => {
      try {
        const conflict = await getConflict(hash)
        if (conflict?.source === 'lan') {
          const asset = await findByHash(hash)
          if (!asset) {
            await deleteConflict(hash)
            await refresh()
            set({ message: '对应表情已不存在，已丢弃冲突副本' })
            return
          }
          const collections = await listCollections()
          const validCollectionIds = new Set(collections.map((item) => item.id))
          await putAsset({
            ...asset,
            name: conflict.server.name || asset.name,
            favorite: Boolean(conflict.server.favorite),
            tags: conflict.server.tags ?? [],
            note: conflict.server.note ?? '',
            ocrText:
              typeof conflict.server.ocrText === 'string'
                ? conflict.server.ocrText
                : asset.ocrText,
            collectionIds: (conflict.server.collectionIds ?? []).filter((id) =>
              validCollectionIds.has(id)
            ),
            manualOrder: conflict.server.manualOrder,
            updatedAt: Date.now()
          })
        }
        await deleteConflict(hash)
        await refresh()
        set({
          message: conflict?.source === 'lan' ? '已改用对方版本' : '已保留云端版本'
        })
        if (conflict?.source === 'lan' && get().cloudSession) {
          await get().cloudSyncNow()
        }
      } catch {
        fail()
      }
    },

    restoreConflict: async (hash) => {
      try {
        const conflict = await getConflict(hash)
        if (!conflict) return

        const asset = await findByHash(hash)
        if (!asset) {
          await deleteConflict(hash)
          await refresh()
          set({ message: '对应表情已不存在，已丢弃冲突副本' })
          return
        }

        const collections = await listCollections()
        const validCollectionIds = new Set(collections.map((item) => item.id))
        const restored: Asset = {
          ...asset,
          name: conflict.client.name || asset.name,
          favorite: Boolean(conflict.client.favorite),
          tags: conflict.client.tags ?? [],
          note: conflict.client.note ?? '',
          ocrText:
            typeof conflict.client.ocrText === 'string'
              ? conflict.client.ocrText
              : asset.ocrText,
          collectionIds: (conflict.client.collectionIds ?? []).filter((id) =>
            validCollectionIds.has(id)
          ),
          manualOrder: conflict.client.manualOrder,
          updatedAt: Date.now()
        }

        await putAsset(restored)
        await deleteConflict(hash)
        await refresh()
        set({
          message: get().cloudSession ? '已恢复你的版本，正在同步…' : '已恢复你的版本'
        })

        if (get().cloudSession) await get().cloudSyncNow()
      } catch {
        fail()
      }
    },

    importImages: async () => {
      if (get().importing) return

      if (!platform.capabilities.systemDialog && platform.runtime !== 'android') {
        set({ message: '当前环境不支持系统文件选择，请用桌面端打开' })
        return
      }

      try {
        const files = await platform.pickImages()
        await runImport(files)
      } catch {
        set({ message: '选择图片失败，请重试' })
      }
    },

    importFiles: async (files) => {
      if (get().importing) return
      await runImport(files)
    },

    saveExport: async (blob, name) => {
      const hash = await sha256Hex(new Uint8Array(await blob.arrayBuffer()))
      const existing = await findByHash(hash)

      if (existing) {
        if (existing.deletedAt !== undefined) {
          const restored = { ...existing, updatedAt: Date.now() }
          delete restored.deletedAt
          await putAsset(restored)
          await deleteTombstone(hash)
          await refresh()
          set({ message: '已有相同图片，已从回收站恢复' })
        } else {
          set({ message: '已有相同图片，已为你选中' })
        }
        return existing.id
      }

      const decoded = await makeThumbnail(blob)
      const phash = await computeDHash(decoded.thumb).catch(() => undefined)
      const now = Date.now()
      const asset: Asset = {
        id: crypto.randomUUID(),
        name,
        type: blob.type === 'image/gif' ? 'animated' : 'static',
        format: blob.type.replace('image/', '') || 'png',
        width: decoded.width,
        height: decoded.height,
        bytes: blob.size,
        hash,
        createdAt: now,
        updatedAt: now,
        favorite: false,
        tags: [],
        note: '',
        collectionIds: [],
        phash
      }

      await saveAsset(asset, blob, decoded.thumb)
      await deleteTombstone(hash)
      await refresh()
      set({ message: '已保存为新表情包' })
      return asset.id
    },

    saveStickerBatch: async (files, tag) => {
      let added = 0
      let existing = 0
      let failed = 0
      const label = tag.trim()

      try {
        for (const file of files) {
          try {
            const hash = await sha256Hex(new Uint8Array(await file.blob.arrayBuffer()))
            const old = await findByHash(hash)

            if (old) {
              existing += 1
              let current = old
              if (old.deletedAt !== undefined) {
                const restored = { ...old, updatedAt: Date.now() }
                delete restored.deletedAt
                await putAsset(restored)
                await deleteTombstone(hash)
                current = restored
              }
              if (label && !(current.tags ?? []).includes(label)) {
                await putAsset({
                  ...current,
                  tags: [...(current.tags ?? []), label],
                  updatedAt: Date.now()
                })
              }
              continue
            }

            const decoded = await makeThumbnail(file.blob)
            const phash = await computeDHash(decoded.thumb).catch(() => undefined)
            const now = Date.now()
            const asset: Asset = {
              id: crypto.randomUUID(),
              name: file.name,
              type: 'static',
              format: 'png',
              width: decoded.width,
              height: decoded.height,
              bytes: file.blob.size,
              hash,
              createdAt: now,
              updatedAt: now,
              favorite: false,
              tags: label ? [label] : [],
              note: '',
              collectionIds: [],
              phash
            }

            await saveAsset(asset, file.blob, decoded.thumb)
            await deleteTombstone(hash)
            added += 1
          } catch {
            failed += 1
          }
        }

        await refresh()
        if (added === 0 && existing > 0 && failed === 0) {
          set({ message: `这 ${existing} 张已经生成过，直接复用` })
        } else if (added === 0 && existing === 0 && failed > 0) {
          fail()
        } else {
          const parts = [`已生成 ${added} 张贴纸`]
          if (existing > 0) parts.push(`复用已有 ${existing} 张`)
          if (failed > 0) parts.push(`失败 ${failed} 张`)
          set({ message: parts.join('，') })
        }
      } catch {
        fail()
      }

      return { added, existing, failed }
    },

    notify: (message) => set({ message }),

    toggleFavorite: async (id) => {
      try {
        const asset = await getAsset(id)
        if (!asset) return
        await putAsset({ ...asset, favorite: !asset.favorite, updatedAt: Date.now() })
        await refresh()
        set({ message: asset.favorite ? '已取消收藏' : '已收藏' })
      } catch {
        fail()
      }
    },

    trashAsset: async (id) => {
      try {
        const asset = await getAsset(id)
        if (!asset) return
        const now = Date.now()
        await putAsset({ ...asset, deletedAt: now })
        await recordTombstone(asset.hash, now)
        await refresh()
        set({ message: '已移入回收站' })
      } catch {
        fail()
      }
    },

    restoreAsset: async (id) => {
      try {
        const asset = await getAsset(id)
        if (!asset) return
        const restored = { ...asset, updatedAt: Date.now() }
        delete restored.deletedAt
        await putAsset(restored)
        await deleteTombstone(asset.hash)
        await refresh()
        set({ message: '已恢复' })
      } catch {
        fail()
      }
    },

    updateAsset: async (id, patch) => {
      try {
        const asset = await getAsset(id)
        if (!asset) return
        await putAsset({ ...asset, ...patch, updatedAt: Date.now() })
        await refresh()
      } catch {
        fail()
      }
    },

    saveManualOrder: async (orderedIds) => {
      try {
        const assignments = buildManualOrderAssignments(get().assets, orderedIds)
        if (assignments.length === 0) return
        await applyManualOrderAssignments(assignments)
        await refresh()
      } catch {
        fail()
      }
    },

    swapManualAssets: async (sourceId, targetId) => {
      try {
        const assignments = planManualOrderSwap(get().assets, sourceId, targetId)
        if (assignments.length === 0) return false
        await applyManualOrderAssignments(assignments)
        await refresh()
        return true
      } catch {
        fail()
        return false
      }
    },

    moveManualAsset: async (sourceId, targetId, side) => {
      try {
        const assignments = planManualOrderMove(get().assets, sourceId, targetId, side)
        if (assignments.length === 0) return false
        await applyManualOrderAssignments(assignments)
        await refresh()
        return true
      } catch {
        fail()
        return false
      }
    },

    recordUsage: async (id) => {
      try {
        const asset = await getAsset(id)
        if (!asset || asset.deletedAt !== undefined) return
        const updated: Asset = {
          ...asset,
          useCount: (asset.useCount ?? 0) + 1,
          lastUsedAt: Date.now()
        }
        await putAsset(updated)
        set((state) => ({
          assets: state.assets.map((item) => (item.id === id ? updated : item))
        }))
      } catch {
        // 使用记录失败不影响发送
      }
    },

    renameAsset: async (id, name) => {
      const value = name.trim().slice(0, 80)
      if (!value) return
      try {
        await updateAssets([id], (asset) => ({ ...asset, name: value }))
        await refresh()
        set({ message: `已重命名为「${value}」` })
      } catch {
        fail()
      }
    },

    restoreAssets: async (ids) => {
      if (ids.length === 0) return
      try {
        await updateAssets(ids, (asset) => {
          const restored = { ...asset }
          delete restored.deletedAt
          return restored
        })
        await clearTombstonesFor(ids)
        await refresh()
        set({ message: `已恢复 ${ids.length} 张` })
      } catch {
        fail()
      }
    },

    deleteAssets: async (ids) => {
      if (ids.length === 0) return
      try {
        await deleteAssetsPermanently(ids)
        await refresh()
        set({ message: `已永久删除 ${ids.length} 张` })
      } catch {
        fail()
      }
    },

    addTag: async (id, tag) => {
      const value = tag.trim()
      if (!value) return
      try {
        const asset = await getAsset(id)
        if (!asset) return
        const tags = asset.tags ?? []
        if (tags.includes(value)) return
        await putAsset({ ...asset, tags: [...tags, value], updatedAt: Date.now() })
        await refresh()
      } catch {
        fail()
      }
    },

    removeTag: async (id, tag) => {
      try {
        const asset = await getAsset(id)
        if (!asset) return
        await putAsset({
          ...asset,
          tags: (asset.tags ?? []).filter((item) => item !== tag),
          updatedAt: Date.now()
        })
        await refresh()
      } catch {
        fail()
      }
    },

    createCollection: async (name, parentId = null) => {
      const value = name.trim()
      if (!value) return null
      const validParent =
        parentId && get().collections.some((item) => item.id === parentId) ? parentId : null
      try {
        const collection: Collection = {
          id: crypto.randomUUID(),
          name: value,
          createdAt: Date.now(),
          parentId: validParent
        }
        await saveCollection(collection)
        forgetCollectionDeletion(value)
        await refresh()
        set({
          message: validParent ? `已新建子合集「${value}」` : `已新建合集「${value}」`
        })
        return collection.id
      } catch {
        fail()
        return null
      }
    },

    deleteCollection: async (id) => {
      const collections = get().collections
      const target = collections.find((item) => item.id === id)
      const hasChildren = collections.some((item) => item.parentId === id)
      try {
        await deleteCollectionRecord(id)
        if (target) rememberCollectionDeletion(target.name)
        await refresh()
        set({ message: hasChildren ? '已删除合集，子合集已上移' : '已删除合集' })
      } catch {
        fail()
      }
    },

    setCollectionParent: async (id, parentId) => {
      const collections = get().collections
      const target = collections.find((item) => item.id === id)
      if (!target) return false
      const nextParent =
        parentId && collections.some((item) => item.id === parentId) ? parentId : null
      if (nextParent === id) {
        set({ message: '不能把合集移动到自身' })
        return false
      }
      if (nextParent && collectionSubtreeIds(collections, id).includes(nextParent)) {
        set({ message: '不能把合集移动到自己的子合集下' })
        return false
      }
      if ((target.parentId ?? null) === nextParent) return true
      try {
        await saveCollection({ ...target, parentId: nextParent })
        await refresh()
        const parentName = nextParent
          ? collections.find((item) => item.id === nextParent)?.name ?? '合集'
          : ''
        set({ message: parentName ? `已移动到「${parentName}」下` : '已移到顶层' })
        return true
      } catch {
        fail()
        return false
      }
    },

    addAssetsToCollection: async (ids, collectionId) => {
      if (ids.length === 0) return
      try {
        await setAssetsCollection(ids, collectionId, true)
        await refresh()
        set({ message: `已把 ${ids.length} 张加入合集` })
      } catch {
        fail()
      }
    },

    removeAssetFromCollection: async (id, collectionId) => {
      try {
        await setAssetsCollection([id], collectionId, false)
        await refresh()
        set({ message: '已移出合集' })
      } catch {
        fail()
      }
    },

    batchAddTag: async (ids, tag) => {
      const value = tag.trim()
      if (!value || ids.length === 0) return
      try {
        await updateAssets(ids, (asset) => {
          const tags = asset.tags ?? []
          if (tags.includes(value)) return asset
          return { ...asset, tags: [...tags, value] }
        })
        await refresh()
        set({ message: `已给 ${ids.length} 张加上标签「${value}」` })
      } catch {
        fail()
      }
    },

    batchRemoveTag: async (ids, tag) => {
      const value = tag.trim()
      if (!value || ids.length === 0) return
      try {
        await updateAssets(ids, (asset) => {
          const tags = asset.tags ?? []
          if (!tags.includes(value)) return asset
          return { ...asset, tags: tags.filter((item) => item !== value) }
        })
        await refresh()
        set({ message: `已从 ${ids.length} 张移除标签「${value}」` })
      } catch {
        fail()
      }
    },

    renameTag: async (oldTag, newTag) => {
      const from = oldTag.trim()
      const to = newTag.trim()
      if (!from || !to || from === to) return

      try {
        const ids = [...get().assets, ...get().trash].map((asset) => asset.id)
        let changed = 0
        await updateAssets(ids, (asset) => {
          const tags = asset.tags ?? []
          if (!tags.includes(from)) return asset
          changed += 1
          return {
            ...asset,
            tags: Array.from(new Set(tags.map((tag) => (tag === from ? to : tag))))
          }
        })
        await refresh()
        set({ message: `已把标签「${from}」改名为「${to}」，共 ${changed} 张` })
      } catch {
        fail()
      }
    },

    deleteTag: async (tag) => {
      const value = tag.trim()
      if (!value) return
      try {
        const ids = [...get().assets, ...get().trash].map((asset) => asset.id)
        let changed = 0
        await updateAssets(ids, (asset) => {
          const tags = asset.tags ?? []
          if (!tags.includes(value)) return asset
          changed += 1
          return { ...asset, tags: tags.filter((item) => item !== value) }
        })
        await refresh()
        set({ message: `已删除标签「${value}」，共 ${changed} 张` })
      } catch {
        fail()
      }
    },

    purgeExpiredTrash: async (days) => {
      if (days <= 0) return 0
      const cutoff = Date.now() - days * 24 * 60 * 60 * 1000
      const ids = get()
        .trash.filter((asset) => asset.deletedAt !== undefined && asset.deletedAt < cutoff)
        .map((asset) => asset.id)
      if (ids.length === 0) return 0

      try {
        await deleteAssetsPermanently(ids)
        await refresh()
        set({ message: `已清理 ${ids.length} 张超过 ${days} 天的表情` })
        return ids.length
      } catch {
        fail()
        return 0
      }
    },

    purgeTrashOverLimit: async (limitMb) => {
      if (limitMb <= 0) return 0
      const limitBytes = limitMb * 1024 * 1024
      const items = get()
        .trash.filter((asset) => asset.deletedAt !== undefined)
        .sort((a, b) => (a.deletedAt ?? 0) - (b.deletedAt ?? 0))
      let total = items.reduce(
        (sum, asset) => sum + (Number(asset.bytes) || 0),
        0
      )
      if (total <= limitBytes) return 0

      const ids: string[] = []
      for (const asset of items) {
        if (total <= limitBytes) break
        ids.push(asset.id)
        total -= Number(asset.bytes) || 0
      }
      if (ids.length === 0) return 0

      try {
        await deleteAssetsPermanently(ids)
        await refresh()
        set({
          message: `回收站超过 ${limitMb}MB，已清理最早删除的 ${ids.length} 张表情`
        })
        return ids.length
      } catch {
        fail()
        return 0
      }
    },

    batchSetFavorite: async (ids, favorite) => {
      if (ids.length === 0) return
      try {
        await updateAssets(ids, (asset) => ({ ...asset, favorite }))
        await refresh()
        set({ message: favorite ? '已收藏所选' : '已取消收藏' })
      } catch {
        fail()
      }
    },

    batchTrash: async (ids) => {
      if (ids.length === 0) return
      try {
        const now = Date.now()
        await updateAssets(ids, (asset) => ({ ...asset, deletedAt: now }))
        await recordTombstonesFor(ids, now)
        await refresh()
        set({ message: `已把 ${ids.length} 张移入回收站` })
      } catch {
        fail()
      }
    },

    batchConvert: async (ids, options) => {
      if (ids.length === 0 || get().batchProgress) return

      const targets = get().assets.filter((asset) => ids.includes(asset.id))
      if (targets.length === 0) return

      set({ batchProgress: { done: 0, total: targets.length } })

      let converted = 0
      let animatedConverted = 0
      let duplicate = 0
      let failed = 0
      let oversized = 0
      const convertedIds: string[] = []

      try {
        for (let index = 0; index < targets.length; index += 1) {
          const asset = targets[index]
          try {
            const result =
              asset.type === 'animated'
                ? await renderBatchAnimatedImage(asset.id, options)
                : await renderBatchImage(asset.id, options)
            const hash = await sha256Hex(new Uint8Array(await result.blob.arrayBuffer()))
            const existing = await findByHash(hash)

            if (existing) {
              duplicate += 1
            } else {
              const decoded = await makeThumbnail(result.blob)
              const phash = await computeDHash(decoded.thumb).catch(() => undefined)
              const suffix =
                options.mode === 'wechat'
                  ? '微信'
                  : options.mode === 'outline'
                    ? '描边'
                    : String(Math.max(result.width, result.height))
              const now = Date.now()
              const animated = result.mime === 'image/gif'
              const next: Asset = {
                id: crypto.randomUUID(),
                name: `${asset.name}_${suffix}`.slice(0, 80),
                type: animated ? 'animated' : 'static',
                format: result.mime.replace('image/', ''),
                width: decoded.width,
                height: decoded.height,
                bytes: result.blob.size,
                hash,
                createdAt: now,
                updatedAt: now,
                favorite: false,
                tags: [],
                note: '',
                collectionIds: [],
                phash
              }
              await saveAsset(next, result.blob, decoded.thumb)
              await deleteTombstone(hash)
              converted += 1
              if (animated) animatedConverted += 1
              convertedIds.push(asset.id)
            }
          } catch (error) {
            failed += 1
            if (error instanceof GifTooLargeError) oversized += 1
          }

          set({ batchProgress: { done: index + 1, total: targets.length } })
        }

        if (options.trashOriginal && convertedIds.length > 0) {
          const now = Date.now()
          await updateAssets(convertedIds, (asset) => ({ ...asset, deletedAt: now }))
        }

        await refresh()

        const parts = [`已转换 ${converted} 张`]
        if (animatedConverted > 0) parts.push(`含动图 ${animatedConverted} 张`)
        if (duplicate > 0) parts.push(`跳过 ${duplicate} 张重复`)
        if (oversized > 0) parts.push(`${oversized} 张动图超出上限`)
        if (failed - oversized > 0) parts.push(`失败 ${failed - oversized} 张`)
        if (options.trashOriginal && convertedIds.length > 0) {
          parts.push('原图已移入回收站')
        }

        set({ batchProgress: null, message: parts.join('，') })
      } catch {
        set({ batchProgress: null })
        fail()
      }
    },

    ocrAsset: async (id, options) => {
      if (!platform.capabilities.ocr) {
        set({ message: '当前环境不支持文字识别' })
        return null
      }

      try {
        const result = await recognizeAsset(id, options)
        const asset = await getAsset(id)
        if (asset) {
          await putAsset({ ...asset, ocrText: result.text, updatedAt: Date.now() })
          await refresh()
        }
        return result
      } catch (error) {
        set({ message: error instanceof Error ? error.message : '文字识别失败，请重试' })
        return null
      }
    },

    ocrAssets: async (ids, options) => {
      if (!platform.capabilities.ocr) {
        set({ message: '当前环境不支持文字识别' })
        return
      }
      if (ids.length === 0 || get().ocrProgress) return

      const targets = get().assets.filter((asset) => ids.includes(asset.id))
      if (targets.length === 0) return

      set({ ocrProgress: { done: 0, total: targets.length } })

      let withText = 0
      let empty = 0
      let failed = 0
      let tagsAdded = 0

      for (let index = 0; index < targets.length; index += 1) {
        const asset = targets[index]
        try {
          const result = await recognizeAsset(asset.id)
          const fresh = await getAsset(asset.id)

          if (fresh) {
            if (result.text) withText += 1
            else empty += 1

            const tags = [...(fresh.tags ?? [])]
            if (options?.autoTag && result.text) {
              for (const candidate of tagCandidates(result.text)) {
                if (tags.includes(candidate)) continue
                tags.push(candidate)
                tagsAdded += 1
              }
            }

            await putAsset({
              ...fresh,
              ocrText: result.text,
              tags,
              updatedAt: Date.now()
            })
          }
        } catch {
          failed += 1
        }

        set({ ocrProgress: { done: index + 1, total: targets.length } })
      }

      await refresh()

      const parts = [`已识别 ${withText} 张`]
      if (empty > 0) parts.push(`${empty} 张没有文字`)
      if (tagsAdded > 0) parts.push(`新增 ${tagsAdded} 个标签`)
      if (failed > 0) parts.push(`${failed} 张失败`)

      set({ ocrProgress: null, message: parts.join('，') })
    },

    batchRename: async (ids, prefix, suffix) => {
      const head = prefix.trim().slice(0, 20)
      const tail = suffix.trim().slice(0, 20)
      if (ids.length === 0 || (!head && !tail)) return

      try {
        await updateAssets(ids, (asset) => ({
          ...asset,
          name: `${head}${asset.name}${tail}`.slice(0, 80)
        }))
        await refresh()
        set({ message: `已为 ${ids.length} 张追加前后缀` })
      } catch {
        fail()
      }
    },

    emptyTrash: async () => {
      const ids = get().trash.map((asset) => asset.id)
      if (ids.length === 0) return
      try {
        await deleteAssetsPermanently(ids)
        await refresh()
        set({ message: '回收站已清空' })
      } catch {
        fail()
      }
    },

    exportLibrary: async () => {
      try {
        set({ message: '正在打包整库…' })
        const data = await createBackup()
        const saved = await platform.saveLibrary(data, backupFileName())
        set({
          message: saved
            ? platform.capabilities.systemShare
              ? '备份已生成，可在系统面板里保存或发送'
              : '整库已导出'
            : '已取消导出'
        })
      } catch {
        set({ message: '导出失败，请重试' })
      }
    },

    importLibrary: async (mode = 'merge') => {
      try {
        const replace = mode === 'replace'
        if (replace && get().cloudSyncing) {
          set({ message: '云端同步进行中，稍后再替换整库' })
          return
        }
        const data = await platform.openLibrary()
        if (!data) return
        set({ message: replace ? '正在替换整库…' : '正在导入备份…' })
        if (replace) {
          const session = get().cloudSession
          if (session) resetCloudSyncState(session)
          clearCollectionDeletions()
        }
        const result = await restoreBackup(data, { replace })
        await refresh()
        const parts = [`${replace ? '恢复' : '新增'} ${result.added} 张`]
        if (result.restored > 0) parts.push(`恢复 ${result.restored} 张`)
        if (result.skipped > 0) parts.push(`跳过 ${result.skipped} 张重复`)
        if (result.failed > 0) parts.push(`失败 ${result.failed} 张`)
        if (result.collections > 0) parts.push(`新建 ${result.collections} 个合集`)
        if (result.cards > 0) parts.push(`角色卡 ${result.cards} 张`)
        set({
          message: `${replace ? '替换完成' : '导入完成'}：${parts.join('，')}`
        })
      } catch (error) {
        set({
          message:
            error instanceof Error && error.message
              ? `${mode === 'replace' ? '替换失败' : '导入失败'}：${error.message}`
              : mode === 'replace'
                ? '替换失败，备份可能已损坏；本地图库可能已被清空'
                : '导入失败，备份可能已损坏'
        })
      }
    },

    sendLibraryToLan: async (url, pin) => {
      try {
        const target = /^http/i.test(url.trim()) ? url.trim() : `http://${url.trim()}`
        set({ message: '正在读取电脑清单…' })
        const manifest = await platform.fetchLanManifest(target, pin)
        const remoteByHash = new Map(manifest.assets.map((asset) => [asset.hash, asset]))
        const remoteTombByHash = new Map(
          (manifest.tombstones ?? []).map((item) => [item.hash, item])
        )
        let local = await listAssets()
        let remoteDeletes = 0

        for (const asset of local) {
          const remoteTomb = remoteTombByHash.get(asset.hash)
          if (!remoteTomb || tombstoneStamp(remoteTomb) <= assetStamp(asset)) continue
          await putAsset({ ...asset, deletedAt: remoteTomb.deletedAt })
          await recordTombstone(asset.hash, remoteTomb.deletedAt)
          remoteDeletes += 1
        }

        if (remoteDeletes > 0) local = await listAssets()

        const localTombstones = await listTombstones()
        const missing = local.filter((asset) => {
          if (remoteByHash.has(asset.hash)) return false
          const remoteTomb = remoteTombByHash.get(asset.hash)
          return !remoteTomb || assetStamp(asset) > tombstoneStamp(remoteTomb)
        })
        const metaUpdates = local.filter((asset) => {
          const remote = remoteByHash.get(asset.hash)
          return remote ? assetStamp(asset) > assetStamp(remote) : false
        })
        const tombstonesToPush = localTombstones.filter((tombstone) => {
          const remoteTomb = remoteTombByHash.get(tombstone.hash)
          if (remoteTomb && tombstoneStamp(remoteTomb) >= tombstoneStamp(tombstone)) {
            return false
          }
          const remote = remoteByHash.get(tombstone.hash)
          if (remote && assetStamp(remote) > tombstoneStamp(tombstone)) return false
          return true
        })

        if (
          missing.length === 0 &&
          metaUpdates.length === 0 &&
          tombstonesToPush.length === 0 &&
          remoteDeletes === 0
        ) {
          set({ message: '电脑已是最新，没有需要同步的内容' })
          return
        }

        if (missing.length > 0) {
          set({ message: `正在打包 ${missing.length} 张新增…` })
          const data = await createBackup(new Set(missing.map((asset) => asset.hash)))
          set({ message: `正在发送 ${missing.length} 张新增到电脑…` })
          await platform.sendLanBackup(data, backupFileName(), target, pin)
        }

        let updated = 0
        let collections = 0
        let deleted = 0
        let restored = 0
        let conflicts = 0
        if (
          missing.length > 0 ||
          metaUpdates.length > 0 ||
          tombstonesToPush.length > 0
        ) {
          set({ message: '正在同步图片资料与删除状态…' })
          const result = await platform.pushLanMetadata(target, pin, {
            assets: [...missing, ...metaUpdates],
            collections: await listCollections(),
            tombstones: tombstonesToPush
          })
          updated = result.updated
          collections = result.collections
          deleted = result.deleted
          restored = result.restored
          conflicts = result.conflicts
        }

        const parts: string[] = []
        if (remoteDeletes > 0) parts.push(`按电脑删除 ${remoteDeletes} 张`)
        if (missing.length > 0) parts.push(`新增 ${missing.length} 张`)
        if (updated > 0) parts.push(`更新 ${updated} 张资料`)
        if (deleted > 0) parts.push(`电脑删除 ${deleted} 张`)
        if (restored > 0) parts.push(`电脑恢复 ${restored} 张`)
        if (collections > 0) parts.push(`新建 ${collections} 个合集`)
        if (conflicts > 0) parts.push(`电脑发现 ${conflicts} 张资料冲突并保留副本`)
        set({
          message: parts.length > 0 ? `已同步到电脑：${parts.join('，')}` : '电脑已是最新'
        })
      } catch (error) {
        set({
          message:
            error instanceof Error
              ? `发送失败：${error.message}`
              : '发送失败，请检查地址、PIN 和网络'
        })
      }
    },

    receiveLibraryFromLan: async (url, pin) => {
      try {
        const target = /^http/i.test(url.trim()) ? url.trim() : `http://${url.trim()}`
        set({ message: '正在读取电脑清单…' })
        const manifest = await platform.fetchLanManifest(target, pin)
        const local = await listAssets()
        const localHashes = new Set(local.map((asset) => asset.hash))
        const localTombByHash = new Map(
          (await listTombstones()).map((item) => [item.hash, item])
        )
        const missing = manifest.assets
          .filter((asset) => {
            if (localHashes.has(asset.hash)) return false
            const tombstone = localTombByHash.get(asset.hash)
            return !tombstone || assetStamp(asset) > tombstoneStamp(tombstone)
          })
          .map((asset) => asset.hash)

        let added = 0
        let restored = 0
        let skipped = 0
        let failed = 0
        if (missing.length > 0) {
          set({ message: `正在下载 ${missing.length} 张新增…` })
          const backup = await platform.fetchLanBackup(target, pin, missing)
          set({ message: '下载完成，正在合并…' })
          const result = await restoreBackup(backup.data)
          added = result.added
          restored = result.restored
          skipped = result.skipped
          failed = result.failed
        }

        set({ message: '正在合并电脑图片资料与删除状态…' })
        const meta = await applyMetadataPatch(
          {
            assets: manifest.assets,
            collections: manifest.collections ?? [],
            tombstones: manifest.tombstones ?? []
          },
          { saveConflicts: true }
        )
        await refresh()
        void ensurePhashes()

        if (
          missing.length === 0 &&
          meta.updated === 0 &&
          meta.collections === 0 &&
          meta.deleted === 0 &&
          meta.restored === 0 &&
          meta.conflicts === 0
        ) {
          set({ message: '手机已是最新，没有需要同步的内容' })
          return
        }

        restored += meta.restored
        const parts: string[] = []
        if (added > 0) parts.push(`新增 ${added} 张`)
        if (restored > 0) parts.push(`恢复 ${restored} 张`)
        if (meta.deleted > 0) parts.push(`按电脑删除 ${meta.deleted} 张`)
        if (skipped > 0) parts.push(`跳过 ${skipped} 张重复`)
        if (failed > 0) parts.push(`失败 ${failed} 张`)
        if (meta.updated > 0) parts.push(`更新 ${meta.updated} 张资料`)
        if (meta.collections > 0) parts.push(`新建 ${meta.collections} 个合集`)
        if (meta.conflicts > 0) parts.push(`冲突 ${meta.conflicts} 张已保留副本`)
        set({
          message: parts.length > 0 ? `已从电脑同步：${parts.join('，')}` : '手机已是最新'
        })
      } catch (error) {
        set({
          message:
            error instanceof Error
              ? `接收失败：${error.message}`
              : '接收失败，请检查地址、PIN 和网络'
        })
      }
    },

    importLanBackup: async (data) => {
      try {
        set({ message: '电脑收到备份，正在合并…' })
        const result = await restoreBackup(data)
        await refresh()
        void ensurePhashes()
        const parts = [`新增 ${result.added} 张`]
        if (result.restored > 0) parts.push(`恢复 ${result.restored} 张`)
        parts.push(`跳过 ${result.skipped} 张重复`)
        if (result.failed > 0) parts.push(`失败 ${result.failed} 张`)
        if (result.collections > 0) parts.push(`新建 ${result.collections} 个合集`)
        set({ message: `已从手机导入：${parts.join('，')}` })
      } catch {
        set({ message: '收到手机备份，但导入失败：备份可能损坏' })
      }
    },

    clearMessage: () => set({ message: null })
  }
})
