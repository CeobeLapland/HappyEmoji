// 进程内滑动窗口限流：单实例 SQLite 部署够用，不引入 Redis
const buckets = new Map<string, number[]>()

export function allowRequest(key: string, max: number, windowMs: number): boolean {
  const now = Date.now()
  const recent = (buckets.get(key) ?? []).filter((time) => now - time < windowMs)
  if (recent.length >= max) {
    buckets.set(key, recent)
    return false
  }
  recent.push(now)
  buckets.set(key, recent)
  if (buckets.size > 5000) {
    for (const [entryKey, times] of buckets) {
      if (times.every((time) => now - time >= windowMs)) buckets.delete(entryKey)
    }
  }
  return true
}

export function resetLimit(key: string): void {
  buckets.delete(key)
}
