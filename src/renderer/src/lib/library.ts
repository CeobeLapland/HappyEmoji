import { create } from 'zustand'
import type { PickedImage } from '@shared/types'
import {
  findByHash,
  getAsset,
  listAssets,
  listDeletedAssets,
  putAsset,
  saveAsset
} from './db'
import { displayName, makeThumbnail, mimeOf, sha256Hex } from './image'
import type { Asset } from './types'

type ImportOutcome = 'added' | 'duplicate'
type AssetPatch = Partial<Pick<Asset, 'name' | 'note' | 'tags'>>

async function importOne(file: PickedImage): Promise<ImportOutcome> {
  const mime = mimeOf(file.name)
  if (!mime) throw new Error('不支持的格式')

  const hash = await sha256Hex(file.data)
  if (await findByHash(hash)) return 'duplicate'

  const original = new Blob([new Uint8Array(file.data)], { type: mime })
  const decoded = await makeThumbnail(original)

  const asset: Asset = {
    id: crypto.randomUUID(),
    name: displayName(file.name),
    type: mime === 'image/gif' ? 'animated' : 'static',
    format: mime.replace('image/', ''),
    width: decoded.width,
    height: decoded.height,
    bytes: original.size,
    hash,
    createdAt: Date.now(),
    favorite: false,
    tags: [],
    note: ''
  }

  await saveAsset(asset, original, decoded.thumb)
  return 'added'
}

type LibraryState = {
  assets: Asset[]
  trash: Asset[]
  loading: boolean
  importing: boolean
  message: string | null
  load: () => Promise<void>
  importImages: () => Promise<void>
  importFiles: (files: PickedImage[]) => Promise<void>
  toggleFavorite: (id: string) => Promise<void>
  trashAsset: (id: string) => Promise<void>
  restoreAsset: (id: string) => Promise<void>
  updateAsset: (id: string, patch: AssetPatch) => Promise<void>
  addTag: (id: string, tag: string) => Promise<void>
  removeTag: (id: string, tag: string) => Promise<void>
  clearMessage: () => void
}

export const useLibrary = create<LibraryState>((set, get) => {
  const refresh = async (): Promise<void> => {
    const [assets, trash] = await Promise.all([listAssets(), listDeletedAssets()])
    set({ assets, trash })
  }

  const fail = (): void => {
    set({ message: '操作失败，请重试' })
  }

  const runImport = async (files: PickedImage[]): Promise<void> => {
    if (files.length === 0) return

    set({ importing: true, message: null })

    let added = 0
    let duplicate = 0
    let failed = 0

    try {
      for (const file of files) {
        try {
          const outcome = await importOne(file)
          if (outcome === 'added') added += 1
          else duplicate += 1
        } catch {
          failed += 1
        }
      }

      await refresh()
      const parts = [`已入库 ${added} 张`]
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
    loading: true,
    importing: false,
    message: null,

    load: async () => {
      try {
        await refresh()
        set({ loading: false })
      } catch {
        set({ loading: false, message: '图库读取失败，请重启应用再试' })
      }
    },

    importImages: async () => {
      if (get().importing) return

      if (!window.happy?.pickImages) {
        set({ message: '当前环境不支持系统文件选择，请用桌面端打开' })
        return
      }

      try {
        const files = await window.happy.pickImages()
        await runImport(files)
      } catch {
        set({ message: '选择图片失败，请重试' })
      }
    },

    importFiles: async (files) => {
      if (get().importing) return
      await runImport(files)
    },

    toggleFavorite: async (id) => {
      try {
        const asset = await getAsset(id)
        if (!asset) return
        await putAsset({ ...asset, favorite: !asset.favorite })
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
        await putAsset({ ...asset, deletedAt: Date.now() })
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
        const restored = { ...asset }
        delete restored.deletedAt
        await putAsset(restored)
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
        await putAsset({ ...asset, ...patch })
        await refresh()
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
        await putAsset({ ...asset, tags: [...tags, value] })
        await refresh()
      } catch {
        fail()
      }
    },

    removeTag: async (id, tag) => {
      try {
        const asset = await getAsset(id)
        if (!asset) return
        await putAsset({ ...asset, tags: (asset.tags ?? []).filter((item) => item !== tag) })
        await refresh()
      } catch {
        fail()
      }
    },

    clearMessage: () => set({ message: null })
  }
})
