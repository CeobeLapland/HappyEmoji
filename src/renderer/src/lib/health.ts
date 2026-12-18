import { getOriginal } from './db'
import { gifDurationMs } from './gif'
import type { Asset } from './types'

export type HealthAction = 'wechat' | 'trim-gif' | 'resize' | 'tag'

export type HealthIssue = {
  id: string
  title: string
  hint: string
  ids: string[]
  action: HealthAction
  actionLabel: string
  maxSide?: number
}

const WECHAT_MAX_BYTES = 500 * 1024
const WECHAT_SIDE = 240
const GIF_RECOMMENDED_MS = 3000
const HUGE_SIDE = 1024

const cache = new Map<string, number | null>()

function cacheKey(asset: Asset): string {
  return `${asset.id}:${asset.hash}`
}

export function cachedGifDuration(asset: Asset): number | null | undefined {
  return cache.get(cacheKey(asset))
}

export async function measureGifDuration(asset: Asset): Promise<number | null> {
  const key = cacheKey(asset)
  if (cache.has(key)) return cache.get(key) ?? null

  try {
    const blob = await getOriginal(asset.id)
    const duration = blob ? await gifDurationMs(blob) : null
    cache.set(key, duration)
    return duration
  } catch {
    cache.set(key, null)
    return null
  }
}

export function collectHealthIssues(
  assets: Asset[],
  gifDurations: Map<string, number | null>
): HealthIssue[] {
  const aspect: string[] = []
  const oversize: string[] = []
  const gifLong: string[] = []
  const tooLarge: string[] = []
  const noTags: string[] = []
  const huge: string[] = []

  for (const asset of assets) {
    const width = Number(asset.width) || 0
    const height = Number(asset.height) || 0
    const maxSide = Math.max(width, height)
    const format = (asset.format || '').toLowerCase()

    if (width > 0 && height > 0 && width !== height) aspect.push(asset.id)
    if (Number(asset.bytes) > WECHAT_MAX_BYTES) oversize.push(asset.id)
    if (format === 'gif') {
      const duration = gifDurations.get(asset.id)
      if (duration !== undefined && duration !== null && duration > GIF_RECOMMENDED_MS) {
        gifLong.push(asset.id)
      }
    }
    if (maxSide > WECHAT_SIDE) tooLarge.push(asset.id)
    if ((asset.tags ?? []).length === 0) noTags.push(asset.id)
    if (maxSide > HUGE_SIDE) huge.push(asset.id)
  }

  return [
    {
      id: 'aspect',
      title: '不是 1:1',
      hint: '微信自定义表情需要正方形，修复会居中裁成 1:1。',
      ids: aspect,
      action: 'wechat',
      actionLabel: '转微信规格'
    },
    {
      id: 'oversize',
      title: '超过 500KB',
      hint: '超过微信自定义表情上限，修复会缩到 240×240 并压缩。',
      ids: oversize,
      action: 'wechat',
      actionLabel: '转微信规格'
    },
    {
      id: 'gif-long',
      title: 'GIF 超过 3 秒',
      hint: '微信动图建议 3 秒内，修复会截到 3 秒并转微信规格。',
      ids: gifLong,
      action: 'trim-gif',
      actionLabel: '裁到 3 秒'
    },
    {
      id: 'too-large',
      title: '尺寸超过 240px',
      hint: '微信表情规格为 240×240，修复会缩到 240。',
      ids: tooLarge,
      action: 'wechat',
      actionLabel: '缩到 240'
    },
    {
      id: 'no-tags',
      title: '没有标签',
      hint: '给这批表情加一个标签，之后更好搜。',
      ids: noTags,
      action: 'tag',
      actionLabel: '批量加标签'
    },
    {
      id: 'huge',
      title: '超大图（>1024px）',
      hint: '占空间且打开慢，修复会把最长边缩到 1024。',
      ids: huge,
      action: 'resize',
      actionLabel: '缩到 1024',
      maxSide: 1024
    }
  ]
}
