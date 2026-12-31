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

export type RateLimitInfo = {
  used: number
  remaining: number
  // 下一次额度恢复（最早一次请求滑出窗口）的时间戳；没有记录时为当前时间
  resetAt: number
}

// 只读查询，不占用额度：给状态接口显示剩余次数
export function getRateLimitInfo(key: string, max: number, windowMs: number): RateLimitInfo {
  const now = Date.now()
  const recent = (buckets.get(key) ?? []).filter((time) => now - time < windowMs)
  const used = recent.length
  const oldest = used > 0 ? Math.min(...recent) : now
  return {
    used,
    remaining: Math.max(0, max - used),
    resetAt: used > 0 ? oldest + windowMs : now
  }
}

export function resetLimit(key: string): void {
  buckets.delete(key)
}
