import type { Collection } from './types'

export type CollectionTree = {
  parentById: Map<string, string | null>
  childrenById: Map<string, string[]>
  roots: string[]
}

// 把合集 parentId 整理成有效树：忽略不存在的父级 / 自引用，并在成环时断开
export function buildCollectionTree(collections: Collection[]): CollectionTree {
  const ids = new Set(collections.map((collection) => collection.id))
  const parentById = new Map<string, string | null>()

  for (const collection of collections) {
    const candidate =
      typeof collection.parentId === 'string' ? collection.parentId.trim() : ''
    parentById.set(
      collection.id,
      candidate && candidate !== collection.id && ids.has(candidate) ? candidate : null
    )
  }

  for (const collection of collections) {
    const seen = new Set<string>([collection.id])
    let current = parentById.get(collection.id) ?? null
    while (current) {
      if (seen.has(current)) {
        parentById.set(collection.id, null)
        break
      }
      seen.add(current)
      current = parentById.get(current) ?? null
    }
  }

  const childrenById = new Map<string, string[]>()
  const roots: string[] = []
  for (const collection of collections) {
    const parentId = parentById.get(collection.id) ?? null
    if (parentId) {
      const list = childrenById.get(parentId)
      if (list) list.push(collection.id)
      else childrenById.set(parentId, [collection.id])
    } else {
      roots.push(collection.id)
    }
  }

  return { parentById, childrenById, roots }
}

// 合集筛选包含自身与全部后代合集（父级点击 = 整棵子树并集）
export function collectionSubtreeIds(collections: Collection[], rootId: string): string[] {
  const tree = buildCollectionTree(collections)
  if (!tree.parentById.has(rootId)) return []
  const result: string[] = []
  const queue = [rootId]
  const seen = new Set<string>()
  while (queue.length > 0) {
    const id = queue.shift()
    if (!id || seen.has(id)) continue
    seen.add(id)
    result.push(id)
    for (const child of tree.childrenById.get(id) ?? []) {
      if (!seen.has(child)) queue.push(child)
    }
  }
  return result
}
