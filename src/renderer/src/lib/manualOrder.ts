import type { Asset } from './types'

// 旧版本手动顺序只存在 localStorage，首次加载时迁移进 Asset.manualOrder
const LEGACY_MANUAL_ORDER_KEY = 'happyemoji:manual-order'
export const MANUAL_ORDER_STEP = 1024

export function readLegacyManualOrder(): string[] {
  try {
    const raw = window.localStorage.getItem(LEGACY_MANUAL_ORDER_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is string => typeof item === 'string')
  } catch {
    return []
  }
}

export function clearLegacyManualOrder(): void {
  try {
    window.localStorage.removeItem(LEGACY_MANUAL_ORDER_KEY)
  } catch {
    // 忽略 localStorage 不可用
  }
}

export function assetManualOrder(asset: Asset): number | null {
  return typeof asset.manualOrder === 'number' && Number.isFinite(asset.manualOrder)
    ? asset.manualOrder
    : null
}

export function sortByManualOrderFallback(assets: Asset[]): Asset[] {
  const fallback = [...assets].sort(
    (a, b) => (b.deletedAt ?? b.createdAt) - (a.deletedAt ?? a.createdAt)
  )
  return fallback.sort((a, b) => {
    const aOrder = assetManualOrder(a)
    const bOrder = assetManualOrder(b)
    if (aOrder !== null && bOrder !== null) return aOrder - bOrder
    if (aOrder !== null) return -1
    if (bOrder !== null) return 1
    return 0
  })
}

export function swapManualOrder(order: string[], sourceId: string, targetId: string): string[] {
  const next = [...order]
  const sourceIndex = next.indexOf(sourceId)
  const targetIndex = next.indexOf(targetId)
  if (sourceIndex === -1 || targetIndex === -1) return next
  ;[next[sourceIndex], next[targetIndex]] = [next[targetIndex], next[sourceIndex]]
  return next
}

export function insertManualOrder(
  order: string[],
  sourceId: string,
  targetId: string,
  side: 'before' | 'after'
): string[] {
  const next = order.filter((id) => id !== sourceId)
  const targetIndex = next.indexOf(targetId)
  if (targetIndex < 0) return order
  next.splice(side === 'before' ? targetIndex : targetIndex + 1, 0, sourceId)
  return next
}

export type ManualOrderAssignment = { id: string; manualOrder: number }

// 按给定顺序把全部资产写成 0, 1024, 2048… 的稀疏序号（只返回真正变化的项）
export function buildManualOrderAssignments(
  assets: Asset[],
  orderedIds: string[]
): ManualOrderAssignment[] {
  const byId = new Map(assets.map((asset) => [asset.id, asset]))
  const seen = new Set<string>()
  const updates: ManualOrderAssignment[] = []
  let index = 0
  for (const id of orderedIds) {
    if (seen.has(id)) continue
    const asset = byId.get(id)
    if (!asset) continue
    seen.add(id)
    const value = index * MANUAL_ORDER_STEP
    index += 1
    if (assetManualOrder(asset) !== value) {
      updates.push({ id, manualOrder: value })
    }
  }
  return updates
}

export function planLegacyManualOrder(
  assets: Asset[],
  legacyIds: string[]
): ManualOrderAssignment[] {
  if (legacyIds.length === 0 || assets.length === 0) return []
  const byId = new Map(assets.map((asset) => [asset.id, asset]))
  const ordered: Asset[] = []
  const seen = new Set<string>()
  for (const id of legacyIds) {
    const asset = byId.get(id)
    if (!asset || seen.has(id)) continue
    seen.add(id)
    ordered.push(asset)
  }
  const rest = sortByManualOrderFallback(assets.filter((asset) => !seen.has(asset.id)))
  const orderedIds = [...ordered.map((asset) => asset.id), ...rest.map((asset) => asset.id)]
  return buildManualOrderAssignments(assets, orderedIds)
}

function ensureAssignedOrders(assets: Asset[]): {
  ordered: Asset[]
  values: Map<string, number>
  updates: Map<string, number>
} {
  const ordered = sortByManualOrderFallback(assets)
  const values = new Map<string, number>()
  const updates = new Map<string, number>()
  let max = -Infinity
  for (const asset of ordered) {
    const current = assetManualOrder(asset)
    if (current === null) continue
    values.set(asset.id, current)
    if (current > max) max = current
  }
  let next = max === -Infinity ? 0 : max + MANUAL_ORDER_STEP
  for (const asset of ordered) {
    if (assetManualOrder(asset) !== null) continue
    values.set(asset.id, next)
    updates.set(asset.id, next)
    next += MANUAL_ORDER_STEP
  }
  return { ordered, values, updates }
}

function assignmentsFromMap(updates: Map<string, number>): ManualOrderAssignment[] {
  return Array.from(updates, ([id, manualOrder]) => ({ id, manualOrder }))
}

export function planManualOrderSwap(
  assets: Asset[],
  sourceId: string,
  targetId: string
): ManualOrderAssignment[] {
  if (sourceId === targetId) return []
  const ensured = ensureAssignedOrders(assets)
  const sourceValue = ensured.values.get(sourceId)
  const targetValue = ensured.values.get(targetId)
  if (sourceValue === undefined || targetValue === undefined) {
    return assignmentsFromMap(ensured.updates)
  }
  const updates = new Map(ensured.updates)
  if (sourceValue !== targetValue) {
    updates.set(sourceId, targetValue)
    updates.set(targetId, sourceValue)
  }
  return assignmentsFromMap(updates)
}

export function planManualOrderMove(
  assets: Asset[],
  sourceId: string,
  targetId: string,
  side: 'before' | 'after'
): ManualOrderAssignment[] {
  if (sourceId === targetId) return []
  const ensured = ensureAssignedOrders(assets)
  const sourceAsset = ensured.ordered.find((asset) => asset.id === sourceId)
  const targetValue = ensured.values.get(targetId)
  if (!sourceAsset || targetValue === undefined) {
    return assignmentsFromMap(ensured.updates)
  }
  const without = ensured.ordered.filter((asset) => asset.id !== sourceId)
  const targetIndex = without.findIndex((asset) => asset.id === targetId)
  if (targetIndex < 0) return assignmentsFromMap(ensured.updates)
  const insertAt = side === 'before' ? targetIndex : targetIndex + 1
  const prev =
    insertAt > 0 ? ensured.values.get(without[insertAt - 1].id) ?? null : null
  const next =
    insertAt < without.length ? ensured.values.get(without[insertAt].id) ?? null : null

  let newOrder: number
  if (prev === null && next === null) {
    newOrder = 0
  } else if (prev === null) {
    newOrder = (next as number) - MANUAL_ORDER_STEP
  } else if (next === null) {
    newOrder = prev + MANUAL_ORDER_STEP
  } else if (next - prev > 0.000001) {
    newOrder = (prev + next) / 2
  } else {
    // 相邻序号间隙耗尽时整体重排一次，仍然保证每个资产只保留数值序号
    const desired = [...without.slice(0, insertAt), sourceAsset, ...without.slice(insertAt)]
    const rebalanced: ManualOrderAssignment[] = []
    desired.forEach((asset, index) => {
      const value = index * MANUAL_ORDER_STEP
      if (assetManualOrder(asset) !== value) {
        rebalanced.push({ id: asset.id, manualOrder: value })
      }
    })
    return rebalanced
  }

  const updates = new Map(ensured.updates)
  updates.set(sourceId, newOrder)
  return assignmentsFromMap(updates)
}
