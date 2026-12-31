import { openDB, type IDBPDatabase } from 'idb'
import { readAiLimits } from './aiSettings'

// AI 工坊本机存储：单独一个小 IndexedDB，避免动主库 happyemoji 的版本迁移。
// - 草稿：meta（小字段）/ blobs（参考图与未保存候选）分开两个 key 存，打字 / 改选项只重写小 JSON
// - 历史生成：history 只存每组的元信息 + 缩略图（data URL），整组原图单独放 history:<id>，
//   浏览列表时不需要把所有大图读进内存
export type AiDraftResultMeta = {
  model: string
  provider: string
  seed: number
  durationMs: number
}

export type AiBatchRow = { label: string; prompt: string }

export type AiBatchDraft = {
  mode: 'edit' | 't2i'
  base: string
  rows: AiBatchRow[]
  autoSave: boolean
  collectionName: string
}

export type AiDraftMeta = {
  v: 1
  updatedAt: number
  mode: 't2i' | 'edit'
  prompt: string
  styleId: string
  count: number
  editCount: number
  sizeChoice: 'auto' | '512' | '768' | '1024'
  seedInput: string
  negative: string
  removeBackground: boolean
  outline: 'none' | 'white' | 'black'
  // 旧草稿字段（正方形边长），只用于兼容读取
  outputSize?: 240 | 512
  outputSpec?: 'original' | 'square512' | 'square240' | 'custom'
  customWidth?: number
  customHeight?: number
  aspectChoice?: string
  transparentBackground?: boolean
  resultMeta: AiDraftResultMeta | null
  savedIds: Record<number, string>
  hasResult: boolean
  saveCollectionId?: string
  namePrefix?: string
  extraTags?: string
  editPlayId?: string
  batch?: AiBatchDraft
  tab?: 'generate' | 'cards' | 'history' | 'batch' | 'kitchen'
}

export type AiDraftBlobs = {
  refs: Array<{ name: string; blob: Blob }>
  rawBlobs: Blob[]
}

export type AiDraft = {
  meta: AiDraftMeta
  blobs: AiDraftBlobs
}

// 历史生成：一组 = 一次生成的整批候选
export type AiHistoryMeta = {
  id: string
  createdAt: number
  mode: 't2i' | 'edit'
  prompt: string
  styleId: string
  negative: string
  meta: AiDraftResultMeta | null
  count: number
  // 每张图一张小缩略图（data URL），与图片顺序一一对应
  thumbs: string[]
  // 已入库的图：索引（对应 thumbs / 原图顺序）-> 图库 asset id；历史页可直接保存并回写这里
  savedIds?: Record<number, string>
}

function historyLimit(): number {
  return readAiLimits().historyLimit
}


const DB_NAME = 'happyemoji-ai-studio'
const STORE = 'draft'
const META_KEY = 'meta'
const BLOBS_KEY = 'blobs'
const HISTORY_KEY = 'history'
const HISTORY_BLOB_PREFIX = 'history:'

let dbPromise: Promise<IDBPDatabase> | null = null

function database(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
      }
    })
  }
  return dbPromise
}

function isBlob(value: unknown): value is Blob {
  return typeof Blob !== 'undefined' && value instanceof Blob
}

export async function readAiDraft(): Promise<AiDraft | null> {
  try {
    const db = await database()
    const [meta, blobs] = await Promise.all([
      db.get(STORE, META_KEY) as Promise<AiDraftMeta | undefined>,
      db.get(STORE, BLOBS_KEY) as Promise<Partial<AiDraftBlobs> | undefined>
    ])
    if (!meta || meta.v !== 1) return null
    const refs = Array.isArray(blobs?.refs)
      ? blobs.refs.filter(
          (item): item is { name: string; blob: Blob } =>
            Boolean(item) && isBlob((item as { blob?: unknown }).blob)
        )
      : []
    const rawBlobs = Array.isArray(blobs?.rawBlobs) ? blobs.rawBlobs.filter(isBlob) : []
    return { meta, blobs: { refs, rawBlobs } }
  } catch {
    return null
  }
}

export async function writeAiDraftMeta(meta: AiDraftMeta): Promise<void> {
  try {
    const db = await database()
    await db.put(STORE, meta, META_KEY)
  } catch {
    // IndexedDB 不可用或配额不足时忽略，草稿只是增强
  }
}

export async function writeAiDraftBlobs(blobs: AiDraftBlobs): Promise<void> {
  try {
    const db = await database()
    await db.put(STORE, blobs, BLOBS_KEY)
  } catch {
    // 同上
  }
}

// 只清草稿，不动历史生成
export async function clearAiDraft(): Promise<void> {
  try {
    const db = await database()
    await db.delete(STORE, META_KEY)
    await db.delete(STORE, BLOBS_KEY)
  } catch {
    // 同上
  }
}

function normalizeHistoryMeta(raw: unknown): AiHistoryMeta | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Partial<AiHistoryMeta>
  if (typeof item.id !== 'string' || !item.id) return null
  return {
    id: item.id,
    createdAt: Number(item.createdAt) || 0,
    mode: item.mode === 'edit' ? 'edit' : 't2i',
    prompt: typeof item.prompt === 'string' ? item.prompt : '',
    styleId: typeof item.styleId === 'string' ? item.styleId : 'auto',
    negative: typeof item.negative === 'string' ? item.negative : '',
    meta: item.meta ?? null,
    count: Number(item.count) || (Array.isArray(item.thumbs) ? item.thumbs.length : 0),
    thumbs: Array.isArray(item.thumbs)
      ? item.thumbs.filter((value): value is string => typeof value === 'string' && value.startsWith('data:image/'))
      : [],
    savedIds: normalizeSavedIds(item.savedIds)
  }
}

function normalizeSavedIds(raw: unknown): Record<number, string> | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const next: Record<number, string> = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const index = Number(key)
    if (Number.isInteger(index) && index >= 0 && typeof value === 'string' && value) {
      next[index] = value
    }
  }
  return Object.keys(next).length > 0 ? next : undefined
}

// 读取历史列表（新的在前）。兼容旧格式（history 里存的是整组含 blobs）：自动迁成 list + 单独原图 key
export async function readAiHistoryList(): Promise<AiHistoryMeta[]> {
  try {
    const db = await database()
    const raw = (await db.get(STORE, HISTORY_KEY)) as unknown
    if (!Array.isArray(raw)) return []
    const legacy = raw.some(
      (item) => Boolean(item) && Array.isArray((item as { blobs?: unknown }).blobs)
    )
    const limit = historyLimit()
    if (!legacy) {
      const list = raw
        .map(normalizeHistoryMeta)
        .filter((item): item is AiHistoryMeta => item !== null)
      return limit > 0 ? list.slice(0, limit) : list
    }
    const metas: AiHistoryMeta[] = []
    for (const item of raw) {
      const old = item as {
        id?: unknown
        createdAt?: unknown
        mode?: unknown
        prompt?: unknown
        styleId?: unknown
        negative?: unknown
        meta?: AiDraftResultMeta | null
        blobs?: unknown
      }
      if (!old || typeof old.id !== 'string') continue
      const blobs = Array.isArray(old.blobs) ? old.blobs.filter(isBlob) : []
      if (blobs.length === 0) continue
      await db.put(STORE, { blobs }, `${HISTORY_BLOB_PREFIX}${old.id}`)
      metas.push({
        id: old.id,
        createdAt: Number(old.createdAt) || 0,
        mode: old.mode === 'edit' ? 'edit' : 't2i',
        prompt: typeof old.prompt === 'string' ? old.prompt : '',
        styleId: typeof old.styleId === 'string' ? old.styleId : 'auto',
        negative: typeof old.negative === 'string' ? old.negative : '',
        meta: old.meta ?? null,
        count: blobs.length,
        thumbs: []
      })
    }
    const kept = limit > 0 ? metas.slice(0, limit) : metas
    await db.put(STORE, kept, HISTORY_KEY)
    return kept
  } catch {
    return []
  }
}

export async function readAiHistoryBlobs(id: string): Promise<Blob[]> {
  try {
    const db = await database()
    const raw = (await db.get(STORE, `${HISTORY_BLOB_PREFIX}${id}`)) as
      | { blobs?: unknown }
      | undefined
    return raw && Array.isArray(raw.blobs) ? raw.blobs.filter(isBlob) : []
  } catch {
    return []
  }
}

// 新增一组历史：原图写 history:<id>，元信息进列表；超过上限自动丢最旧的（连同原图 key）
export async function addAiHistory(meta: AiHistoryMeta, blobs: Blob[]): Promise<AiHistoryMeta[]> {
  try {
    const db = await database()
    await db.put(STORE, { blobs }, `${HISTORY_BLOB_PREFIX}${meta.id}`)
    const current = await readAiHistoryList()
    const merged = [meta, ...current.filter((item) => item.id !== meta.id)]
    const limit = historyLimit()
    const kept = limit > 0 ? merged.slice(0, limit) : merged
    const overflow = limit > 0 ? merged.slice(limit) : []
    for (const stale of overflow) {
      if (stale.id === meta.id) continue
      await db.delete(STORE, `${HISTORY_BLOB_PREFIX}${stale.id}`)
    }
    await db.put(STORE, kept, HISTORY_KEY)
    return kept
  } catch {
    return readAiHistoryList()
  }
}

// 更新一组历史（删掉其中几张后更新计数 / 缩略图，可选同时写回剩余原图）
export async function updateAiHistory(
  id: string,
  patch: { count?: number; thumbs?: string[]; savedIds?: Record<number, string> },
  blobs?: Blob[]
): Promise<AiHistoryMeta[]> {
  try {
    const db = await database()
    if (blobs) await db.put(STORE, { blobs }, `${HISTORY_BLOB_PREFIX}${id}`)
    const current = await readAiHistoryList()
    const next = current.map((item) => {
      if (item.id !== id) return item
      const updated: AiHistoryMeta = { ...item }
      if (patch.count !== undefined) updated.count = patch.count
      if (patch.thumbs !== undefined) updated.thumbs = patch.thumbs
      if (patch.savedIds !== undefined) {
        const normalized = normalizeSavedIds(patch.savedIds)
        if (normalized) updated.savedIds = normalized
        else delete updated.savedIds
      }
      return updated
    })
    await db.put(STORE, next, HISTORY_KEY)
    return next
  } catch {
    return readAiHistoryList()
  }
}

export async function removeAiHistory(id: string): Promise<AiHistoryMeta[]> {
  try {
    const db = await database()
    await db.delete(STORE, `${HISTORY_BLOB_PREFIX}${id}`)
    const current = await readAiHistoryList()
    const next = current.filter((item) => item.id !== id)
    await db.put(STORE, next, HISTORY_KEY)
    return next
  } catch {
    return readAiHistoryList()
  }
}

export async function clearAiHistory(): Promise<void> {
  try {
    const db = await database()
    const current = await readAiHistoryList()
    for (const item of current) {
      await db.delete(STORE, `${HISTORY_BLOB_PREFIX}${item.id}`)
    }
    await db.delete(STORE, HISTORY_KEY)
  } catch {
    // 同上
  }
}
