import { create } from 'zustand'
import type { PickedImage } from '@shared/types'
import { platform } from '../platform'
import { applyMetadataPatch, backupFileName, createBackup, restoreBackup } from './backup'
import {
  CloudError,
  clearCloudSession,
  forgetCollectionDeletion,
  loginAccount,
  readCloudSession,
  registerAccount,
  registerCloudDevice,
  rememberCollectionDeletion,
  saveCloudSession,
  saveLastCloudSync,
  type CloudSession
} from './cloud'
import { syncCloud } from './cloudSync'
import { renderBatchImage, type BatchOptions } from './batch'
import {
  deleteAssetsPermanently,
  deleteCollection as deleteCollectionRecord,
  deleteTombstone,
  findByHash,
  getAsset,
  listAssets,
  listCollections,
  listDeletedAssets,
  listTombstones,
  putAsset,
  recordTombstone,
  saveAsset,
  saveCollection,
  setAssetsCollection,
  updateAssets
} from './db'
import { detectImageMime, displayName, makeThumbnail, mimeOf, sha256Hex } from './image'
import { readTrashRetentionDays } from './prefs'
import type { Asset, Collection } from './types'

type ImportOutcome = 'added' | 'duplicate' | 'updated'
type AssetPatch = Partial<Pick<Asset, 'name' | 'note' | 'tags'>>

function assetStamp(asset: { updatedAt?: number; createdAt: number }): number {
  return Number(asset.updatedAt) || Number(asset.createdAt) || 0
}

function tombstoneStamp(tombstone: { deletedAt: number }): number {
  return Number(tombstone.deletedAt) || 0
}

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

async function importOne(file: PickedImage): Promise<ImportOutcome> {
  const data = new Uint8Array(file.data)
  const mime = detectImageMime(data) ?? mimeOf(file.name)
  if (!mime) throw new Error('不支持的格式')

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

  const original = new Blob([data], { type: mime })
  const decoded = await makeThumbnail(original)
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
    collectionIds: []
  }

  await saveAsset(asset, original, decoded.thumb)
  await deleteTombstone(hash)
  return 'added'
}

type LibraryState = {
  assets: Asset[]
  trash: Asset[]
  collections: Collection[]
  loading: boolean
  importing: boolean
  message: string | null
  batchProgress: { done: number; total: number } | null
  cloudSession: CloudSession | null
  cloudSyncing: boolean
  cloudLogin: (server: string, username: string, password: string) => Promise<void>
  cloudRegister: (server: string, username: string, password: string) => Promise<void>
  cloudLogout: () => void
  cloudSyncNow: () => Promise<void>
  load: () => Promise<void>
  refreshLibrary: () => Promise<void>
  importImages: () => Promise<void>
  importFiles: (files: PickedImage[]) => Promise<void>
  saveExport: (blob: Blob, name: string) => Promise<string>
  notify: (message: string) => void
  toggleFavorite: (id: string) => Promise<void>
  trashAsset: (id: string) => Promise<void>
  restoreAsset: (id: string) => Promise<void>
  updateAsset: (id: string, patch: AssetPatch) => Promise<void>
  renameAsset: (id: string, name: string) => Promise<void>
  restoreAssets: (ids: string[]) => Promise<void>
  deleteAssets: (ids: string[]) => Promise<void>
  addTag: (id: string, tag: string) => Promise<void>
  removeTag: (id: string, tag: string) => Promise<void>
  createCollection: (name: string) => Promise<string | null>
  deleteCollection: (id: string) => Promise<void>
  addAssetsToCollection: (ids: string[], collectionId: string) => Promise<void>
  removeAssetFromCollection: (id: string, collectionId: string) => Promise<void>
  batchAddTag: (ids: string[], tag: string) => Promise<void>
  batchRemoveTag: (ids: string[], tag: string) => Promise<void>
  renameTag: (oldTag: string, newTag: string) => Promise<void>
  deleteTag: (tag: string) => Promise<void>
  purgeExpiredTrash: (days: number) => Promise<number>
  batchSetFavorite: (ids: string[], favorite: boolean) => Promise<void>
  batchTrash: (ids: string[]) => Promise<void>
  batchConvert: (ids: string[], options: BatchOptions) => Promise<void>
  batchRename: (ids: string[], prefix: string, suffix: string) => Promise<void>
  emptyTrash: () => Promise<void>
  exportLibrary: () => Promise<void>
  importLibrary: () => Promise<void>
  sendLibraryToLan: (url: string, pin: string) => Promise<void>
  receiveLibraryFromLan: (url: string, pin: string) => Promise<void>
  importLanBackup: (data: Uint8Array) => Promise<void>
  clearMessage: () => void
}

export const useLibrary = create<LibraryState>((set, get) => {
  const refresh = async (): Promise<void> => {
    const [assets, trash, collections] = await Promise.all([
      listAssets(),
      listDeletedAssets(),
      listCollections()
    ])
    set({ assets, trash, collections })
  }

  const fail = (): void => {
    set({ message: '操作失败，请重试' })
  }

  const runImport = async (files: PickedImage[]): Promise<void> => {
    if (files.length === 0) return

    set({ importing: true, message: null })

    let added = 0
    let duplicate = 0
    let updated = 0
    let failed = 0

    try {
      for (const file of files) {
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
    loading: true,
    importing: false,
    message: null,
    batchProgress: null,
    cloudSession: readCloudSession(),
    cloudSyncing: false,

    load: async () => {
      try {
        await refresh()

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

        set({ loading: false })
      } catch {
        set({ loading: false, message: '图库读取失败，请重启应用再试' })
      }
    },

    refreshLibrary: async () => {
      await refresh()
    },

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

    cloudRegister: async (server, username, password) => {
      if (get().cloudSyncing) return
      set({ message: '正在注册云端账号…' })
      try {
        const session = await registerAccount(server, username, password)
        saveCloudSession(session)
        set({ cloudSession: session, message: `已注册并登录 ${session.user.displayName}` })
        await get().cloudSyncNow()
      } catch (error) {
        set({
          message: error instanceof Error ? error.message : '注册失败，请检查地址与用户名'
        })
      }
    },

    cloudLogout: () => {
      clearCloudSession()
      set({ cloudSession: null, message: '已退出云端账号' })
    },

    cloudSyncNow: async () => {
      const session = get().cloudSession
      if (!session) {
        set({ message: '先登录云端账号' })
        return
      }
      if (get().cloudSyncing) return

      set({ cloudSyncing: true, message: '正在连接云端…' })
      try {
        try {
          const name =
            platform.runtime === 'android'
              ? 'Android 手机'
              : platform.runtime === 'desktop'
                ? 'Windows 桌面端'
                : '浏览器'
          await registerCloudDevice(session, name, platform.runtime)
        } catch {
          // 设备登记失败不影响同步
        }

        const result = await syncCloud(session, (message) => set({ message }))
        saveLastCloudSync(session)
        await refresh()

        const parts: string[] = []
        if (result.downloaded > 0) parts.push(`下载 ${result.downloaded} 张`)
        if (result.added > 0) parts.push(`上传 ${result.added} 张`)
        if (result.updated > 0) parts.push(`更新 ${result.updated} 张资料`)
        if (result.restored > 0) parts.push(`恢复 ${result.restored} 张`)
        if (result.deleted > 0) parts.push(`删除 ${result.deleted} 张`)
        if (result.collections > 0) parts.push(`合集 ${result.collections} 个`)
        if (result.failed > 0) parts.push(`失败 ${result.failed} 张`)

        set({
          cloudSyncing: false,
          message:
            parts.length > 0 ? `云端同步完成：${parts.join('，')}` : '云端已是最新'
        })
      } catch (error) {
        if (error instanceof CloudError && error.status === 401) {
          clearCloudSession()
          set({
            cloudSession: null,
            cloudSyncing: false,
            message: '登录已过期，请重新登录云端账号'
          })
          return
        }
        set({
          cloudSyncing: false,
          message: error instanceof Error ? error.message : '云端同步失败，请重试'
        })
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
        collectionIds: []
      }

      await saveAsset(asset, blob, decoded.thumb)
      await deleteTombstone(hash)
      await refresh()
      set({ message: '已保存为新表情包' })
      return asset.id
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

    createCollection: async (name) => {
      const value = name.trim()
      if (!value) return null
      try {
        const collection: Collection = {
          id: crypto.randomUUID(),
          name: value,
          createdAt: Date.now()
        }
        await saveCollection(collection)
        forgetCollectionDeletion(value)
        await refresh()
        set({ message: `已新建合集「${value}」` })
        return collection.id
      } catch {
        fail()
        return null
      }
    },

    deleteCollection: async (id) => {
      const target = get().collections.find((item) => item.id === id)
      try {
        await deleteCollectionRecord(id)
        if (target) rememberCollectionDeletion(target.name)
        await refresh()
        set({ message: '已删除合集' })
      } catch {
        fail()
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
      const staticTargets = targets.filter((asset) => asset.type === 'static')
      const animatedSkipped = targets.length - staticTargets.length

      if (staticTargets.length === 0) {
        set({ message: '选中的都是动图，暂不支持批量处理' })
        return
      }

      set({ batchProgress: { done: 0, total: staticTargets.length } })

      let converted = 0
      let duplicate = 0
      let failed = 0
      const convertedIds: string[] = []

      try {
        for (let index = 0; index < staticTargets.length; index += 1) {
          const asset = staticTargets[index]
          try {
            const result = await renderBatchImage(asset.id, options)
            const hash = await sha256Hex(new Uint8Array(await result.blob.arrayBuffer()))
            const existing = await findByHash(hash)

            if (existing) {
              duplicate += 1
            } else {
              const decoded = await makeThumbnail(result.blob)
              const suffix =
                options.mode === 'wechat'
                  ? '微信'
                  : String(Math.max(result.width, result.height))
              const now = Date.now()
              const next: Asset = {
                id: crypto.randomUUID(),
                name: `${asset.name}_${suffix}`.slice(0, 80),
                type: 'static',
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
                collectionIds: []
              }
              await saveAsset(next, result.blob, decoded.thumb)
              await deleteTombstone(hash)
              converted += 1
              convertedIds.push(asset.id)
            }
          } catch {
            failed += 1
          }

          set({ batchProgress: { done: index + 1, total: staticTargets.length } })
        }

        if (options.trashOriginal && convertedIds.length > 0) {
          const now = Date.now()
          await updateAssets(convertedIds, (asset) => ({ ...asset, deletedAt: now }))
        }

        await refresh()

        const parts = [`已转换 ${converted} 张`]
        if (duplicate > 0) parts.push(`跳过 ${duplicate} 张重复`)
        if (animatedSkipped > 0) parts.push(`动图 ${animatedSkipped} 张未处理`)
        if (failed > 0) parts.push(`失败 ${failed} 张`)
        if (options.trashOriginal && convertedIds.length > 0) {
          parts.push('原图已移入回收站')
        }

        set({ batchProgress: null, message: parts.join('，') })
      } catch {
        set({ batchProgress: null })
        fail()
      }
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

    importLibrary: async () => {
      try {
        const data = await platform.openLibrary()
        if (!data) return
        set({ message: '正在导入备份…' })
        const result = await restoreBackup(data)
        await refresh()
        const parts = [`新增 ${result.added} 张`]
        if (result.restored > 0) parts.push(`恢复 ${result.restored} 张`)
        parts.push(`跳过 ${result.skipped} 张重复`)
        if (result.failed > 0) parts.push(`失败 ${result.failed} 张`)
        if (result.collections > 0) parts.push(`新建 ${result.collections} 个合集`)
        set({ message: `导入完成：${parts.join('，')}` })
      } catch {
        set({ message: '导入失败，备份可能已损坏' })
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
        }

        const parts: string[] = []
        if (remoteDeletes > 0) parts.push(`按电脑删除 ${remoteDeletes} 张`)
        if (missing.length > 0) parts.push(`新增 ${missing.length} 张`)
        if (updated > 0) parts.push(`更新 ${updated} 张资料`)
        if (deleted > 0) parts.push(`电脑删除 ${deleted} 张`)
        if (restored > 0) parts.push(`电脑恢复 ${restored} 张`)
        if (collections > 0) parts.push(`新建 ${collections} 个合集`)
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
        const meta = await applyMetadataPatch({
          assets: manifest.assets,
          collections: manifest.collections ?? [],
          tombstones: manifest.tombstones ?? []
        })
        await refresh()

        if (
          missing.length === 0 &&
          meta.updated === 0 &&
          meta.collections === 0 &&
          meta.deleted === 0 &&
          meta.restored === 0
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
