// 手动排序顺序只存本机 localStorage（不随备份 / 云同步迁移）
const MANUAL_ORDER_KEY = 'happyemoji:manual-order'

export function readManualOrder(): string[] {
  try {
    const raw = window.localStorage.getItem(MANUAL_ORDER_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is string => typeof item === 'string')
  } catch {
    return []
  }
}

export function saveManualOrder(order: string[]): void {
  try {
    window.localStorage.setItem(MANUAL_ORDER_KEY, JSON.stringify(order))
  } catch {
    // localStorage 写满时忽略，仅本次会话生效
  }
}

export function swapManualOrder(order: string[], sourceId: string, targetId: string): string[] {
  const next = [...order]
  const sourceIndex = next.indexOf(sourceId)
  const targetIndex = next.indexOf(targetId)
  if (sourceIndex === -1 || targetIndex === -1) return next
  ;[next[sourceIndex], next[targetIndex]] = [next[targetIndex], next[sourceIndex]]
  return next
}
