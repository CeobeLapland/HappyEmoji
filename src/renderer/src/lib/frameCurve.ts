export type FrameCurve = 'equal' | 'slow-start' | 'slow-end' | 'slow-ends' | 'slow-middle'

export const FRAME_CURVE_OPTIONS: Array<{
  id: FrameCurve
  label: string
  hint: string
}> = [
  { id: 'equal', label: '匀速', hint: '每帧时长相同' },
  { id: 'slow-start', label: '慢起快收', hint: '开头停留久，结尾加快' },
  { id: 'slow-end', label: '快起慢收', hint: '开头加快，结尾停留久' },
  { id: 'slow-ends', label: '两头慢', hint: '首尾停留久，中段加快' },
  { id: 'slow-middle', label: '中间慢', hint: '中段停留久，首尾加快' }
]

export function frameCurveLabel(curve: FrameCurve): string {
  return FRAME_CURVE_OPTIONS.find((item) => item.id === curve)?.label ?? '匀速'
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

/**
 * 返回每帧的相对停留权重；权重越大，该帧停留越久。
 * strength 为 0 时所有曲线都退化为匀速。
 */
export function curveWeights(
  count: number,
  curve: FrameCurve,
  strength: number
): number[] {
  const total = Math.max(0, Math.round(count))
  if (total === 0) return []
  if (total === 1 || curve === 'equal') return new Array(total).fill(1)

  const amount = clamp01(strength)
  const weights: number[] = []
  for (let index = 0; index < total; index += 1) {
    const t = index / (total - 1)
    if (curve === 'slow-start') {
      weights.push(1 - amount * t)
    } else if (curve === 'slow-end') {
      weights.push(1 - amount * (1 - t))
    } else if (curve === 'slow-ends') {
      weights.push(1 - amount * (1 - 2 * Math.abs(t - 0.5)))
    } else {
      weights.push(1 + amount * (1 - 2 * Math.abs(t - 0.5)))
    }
  }
  return weights
}

/**
 * 按曲线重新分配指定帧的总时长，未指定的帧保持不变。
 * 每帧最低 minDelay 毫秒；总时长很小时实际总时长可能略增。
 */
export function applyFrameCurve(
  delays: number[],
  indices: number[],
  curve: FrameCurve,
  strength: number,
  minDelay = 20
): number[] {
  const result = delays.map((delay) => Math.max(minDelay, Math.round(delay)))
  const targets = Array.from(new Set(indices))
    .filter((index) => index >= 0 && index < delays.length)
    .sort((a, b) => a - b)
  if (targets.length < 2) return result

  const weights = curveWeights(targets.length, curve, strength)
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0)
  const total = targets.reduce((sum, index) => sum + result[index], 0)
  if (weightSum <= 0 || total <= 0) return result

  targets.forEach((index, position) => {
    result[index] = Math.max(
      minDelay,
      Math.round((total * weights[position]) / weightSum)
    )
  })
  return result
}

export function totalDelay(delays: number[]): number {
  return delays.reduce((sum, delay) => sum + Math.max(0, delay), 0)
}
