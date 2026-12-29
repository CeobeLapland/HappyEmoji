import { createHash } from 'node:crypto'
import { performance } from 'node:perf_hooks'

// 造数 + 压测脚本：模拟多用户注册、流式上传 blob、批量同步元数据、拉清单 / 下载 / Feed。
// 用法示例（完整规模约 300 用户、10200 张 0.5MB 图片 ≈ 5GB）：
//   node scripts/loadtest.mjs --users 300 --assets-per-user 34 --asset-bytes 524288 --concurrency 8 --yes --cleanup
// 小规模本地验证：
//   node scripts/loadtest.mjs --users 5 --assets-per-user 4 --asset-bytes 512 --cleanup

const args = new Map()
for (let i = 2; i < process.argv.length; i += 1) {
  const key = process.argv[i]
  if (!key.startsWith('--')) continue
  const next = process.argv[i + 1]
  if (!next || next.startsWith('--')) args.set(key.slice(2), true)
  else {
    args.set(key.slice(2), next)
    i += 1
  }
}

const base = String(args.get('base') ?? process.env.LOAD_BASE_URL ?? 'http://127.0.0.1:8787').replace(/\/+$/, '')
const users = Math.max(1, Number(args.get('users') ?? 10) || 10)
const assetsPerUser = Math.max(1, Number(args.get('assets-per-user') ?? 5) || 5)
const assetBytes = Math.max(32, Number(args.get('asset-bytes') ?? 1024) || 1024)
const concurrency = Math.min(64, Math.max(1, Number(args.get('concurrency') ?? 8) || 8))
const cleanup = Boolean(args.get('cleanup'))
const confirmed = Boolean(args.get('yes'))
const suffix = Date.now().toString(36)
const password = 'load-test-pass-123'
const adminUser = String(args.get('admin-user') ?? process.env.LOAD_ADMIN_USER ?? '')
const adminPass = String(args.get('admin-pass') ?? process.env.LOAD_ADMIN_PASS ?? '')

const totalAssets = users * assetsPerUser
const estimatedBytes = totalAssets * assetBytes

function formatBytes(bytes) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

if (estimatedBytes > 100 * 1024 * 1024 && !confirmed) {
  console.log(
    `本次压测预计写入 ${formatBytes(estimatedBytes)}（${users} 用户 × ${assetsPerUser} 张 × ${formatBytes(assetBytes)}）。`
  )
  console.log('确认要在该服务器执行请追加 --yes；建议只在测试环境 / 本地执行，并加上 --cleanup 清理测试账号。')
  process.exit(0)
}

const phaseMetrics = new Map()

function record(phase, ms, bytes = 0) {
  const entry = phaseMetrics.get(phase) ?? { count: 0, bytes: 0, durations: [], errors: [] }
  entry.count += 1
  entry.bytes += bytes
  entry.durations.push(ms)
  phaseMetrics.set(phase, entry)
}

function recordError(phase, error) {
  const entry = phaseMetrics.get(phase) ?? { count: 0, bytes: 0, durations: [], errors: [] }
  entry.errors.push(error instanceof Error ? error.message : String(error))
  phaseMetrics.set(phase, entry)
}

function percentile(sorted, value) {
  if (sorted.length === 0) return 0
  const index = Math.min(sorted.length - 1, Math.ceil((value / 100) * sorted.length) - 1)
  return sorted[Math.max(0, index)]
}

function ipFor(index) {
  // 每个模拟用户用独立 X-Forwarded-For，避免本地压测共用 127.0.0.1 触发注册 / 登录限流
  return `10.${(index >> 16) & 255}.${(index >> 8) & 255}.${index & 255}`
}

async function request(pathname, options = {}) {
  const { method = 'GET', token, json, raw, ip, timeoutMs = 120000 } = options
  const headers = {}
  if (ip) headers['X-Forwarded-For'] = ip
  if (token) headers.Authorization = `Bearer ${token}`
  let body
  if (json !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(json)
  } else if (raw !== undefined) {
    headers['Content-Type'] = 'application/octet-stream'
    body = raw
  }
  const started = performance.now()
  const response = await fetch(`${base}${pathname}`, {
    method,
    headers,
    body,
    signal: AbortSignal.timeout(timeoutMs)
  })
  const text = await response.text()
  const ms = performance.now() - started
  let payload = null
  try {
    payload = text ? JSON.parse(text) : null
  } catch {
    payload = text
  }
  if (!response.ok || (payload && payload.ok === false)) {
    const error = new Error(
      `${method} ${pathname} → HTTP ${response.status} ${payload?.code ?? ''} ${payload?.error ?? ''}`.trim()
    )
    error.status = response.status
    throw error
  }
  return { payload, text, ms, status: response.status }
}

async function runPool(items, limit, worker) {
  let cursor = 0
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = cursor
      cursor += 1
      if (index >= items.length) return
      await worker(items[index], index)
    }
  })
  await Promise.all(runners)
}

function makePng(index) {
  const buffer = Buffer.alloc(assetBytes)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buffer, 0)
  const label = Buffer.from(`load-${suffix}-${index}`)
  const labelEnd = 8 + Math.min(label.length, Math.max(0, assetBytes - 8))
  label.copy(buffer, 8, 0, labelEnd - 8)
  // 其余字节按索引填充，确保每张图字节不同、hash 不重复
  for (let offset = labelEnd; offset < assetBytes; offset += 1) {
    buffer[offset] = (index + offset * 31) & 0xff
  }
  return buffer
}

async function fetchAdminStats() {
  if (!adminUser || !adminPass) return null
  try {
    const login = await request('/api/auth/login', {
      method: 'POST',
      json: { username: adminUser, password: adminPass },
      ip: '10.255.255.1'
    })
    const stats = await request('/api/admin/stats', { token: login.payload.token, ip: '10.255.255.1' })
    return stats.payload
  } catch (error) {
    console.log(`读取管理统计失败（可忽略）：${error instanceof Error ? error.message : error}`)
    return null
  }
}

function printAdminStats(label, stats) {
  if (!stats) return
  console.log(
    `[${label}] 服务端 RSS ${formatBytes(stats.processRssBytes)} / Heap ${formatBytes(
      stats.processHeapUsedBytes
    )} / 磁盘余量 ${formatBytes(stats.diskFreeBytes)} / 数据库资产 ${stats.assets} / blob ${formatBytes(
      stats.blobBytes
    )} / 用户 ${stats.users}`
  )
}

const startedAll = performance.now()
const accounts = new Array(users)

console.log(
  `压测开始：${base}，${users} 用户 × ${assetsPerUser} 张 × ${formatBytes(assetBytes)} = 约 ${formatBytes(
    estimatedBytes
  )}，并发 ${concurrency}${cleanup ? '，结束后清理账号' : ''}`
)

const statsBefore = await fetchAdminStats()
printAdminStats('压测前', statsBefore)

// 1) 注册用户
await runPool(
  Array.from({ length: users }, (_, index) => index),
  concurrency,
  async (index) => {
    const username = `load_${suffix}_${index}`
    const ip = ipFor(index + 1)
    try {
      const result = await request('/api/auth/register', {
        method: 'POST',
        ip,
        json: { username, password, displayName: `压测用户${index}` }
      })
      accounts[index] = {
        index,
        username,
        token: result.payload.token,
        id: result.payload.user.id,
        ip,
        assets: []
      }
      record('register', result.ms)
    } catch (error) {
      recordError('register', error)
    }
  }
)
const created = accounts.filter(Boolean)
console.log(`注册完成：${created.length}/${users}`)

// 2) 上传 blob（每张图先造一份唯一字节，再流式 PUT）
const assetTasks = []
for (const account of created) {
  for (let assetIndex = 0; assetIndex < assetsPerUser; assetIndex += 1) {
    assetTasks.push({ account, assetIndex, globalIndex: assetTasks.length })
  }
}

let uploadedAssets = 0
let lastProgress = 0
await runPool(assetTasks, concurrency, async (task) => {
  const { account, assetIndex, globalIndex } = task
  const bytes = makePng(globalIndex + account.index * 100003)
  const hash = createHash('sha256').update(bytes).digest('hex')
  const now = Date.now()
  try {
    const upload = await request(`/api/sync/blobs/${hash}`, {
      method: 'PUT',
      token: account.token,
      raw: bytes,
      ip: account.ip
    })
    record('upload-blob', upload.ms, bytes.length)
    account.assets.push({
      id: `load-asset-${globalIndex}`,
      hash,
      name: `压测表情_${assetIndex}.png`,
      type: 'static',
      format: 'png',
      width: 240,
      height: 240,
      bytes: bytes.length,
      createdAt: now,
      updatedAt: now,
      favorite: assetIndex % 7 === 0,
      tags: ['loadtest', `u${account.index % 10}`],
      note: '',
      collectionIds: [`load-col-${account.index}`]
    })
    uploadedAssets += 1
    if (uploadedAssets - lastProgress >= Math.max(50, Math.ceil(totalAssets / 10))) {
      lastProgress = uploadedAssets
      const elapsed = (performance.now() - startedAll) / 1000
      console.log(
        `已上传 ${uploadedAssets}/${assetTasks.length}（${(uploadedAssets / Math.max(elapsed, 0.001)).toFixed(1)} 张/秒）`
      )
    }
  } catch (error) {
    recordError('upload-blob', error)
  }
})

// 3) 每个用户一次性提交元数据补丁（含资产 + 合集）
await runPool(created, concurrency, async (account) => {
  if (account.assets.length === 0) return
  try {
    const result = await request('/api/sync/metadata', {
      method: 'POST',
      token: account.token,
      ip: account.ip,
      json: {
        assets: account.assets,
        collections: [
          { id: `load-col-${account.index}`, name: `压测合集${account.index}`, createdAt: Date.now() }
        ],
        tombstones: []
      }
    })
    record('sync-metadata', result.ms)
    account.added = Number(result.payload?.added) || 0
  } catch (error) {
    recordError('sync-metadata', error)
  }
})

// 4) 读链路：清单 / 下载 / 用量 / 社区 Feed 与标签
const probe = created[0]
if (probe) {
  try {
    const manifest = await request('/api/sync/manifest?since=0', { token: probe.token, ip: probe.ip })
    record('sync-manifest', manifest.ms)
    if (probe.assets[0] && Array.isArray(manifest.payload?.assets)) {
      const found = manifest.payload.assets.length
      console.log(`清单校验：用户 ${probe.username} 返回 ${found} 张资产（期望 ${assetsPerUser}）`)
    }
  } catch (error) {
    recordError('sync-manifest', error)
  }
  try {
    const asset = probe.assets[0]
    if (asset) {
      const download = await request(`/api/sync/blobs/${asset.hash}`, {
        token: probe.token,
        ip: probe.ip
      })
      record('download-blob', download.ms, asset.bytes)
    }
  } catch (error) {
    recordError('download-blob', error)
  }
  try {
    const usage = await request('/api/sync/usage', { token: probe.token, ip: probe.ip })
    record('sync-usage', usage.ms)
  } catch (error) {
    recordError('sync-usage', error)
  }
  try {
    const feed = await request('/api/feed?limit=12', { token: probe.token, ip: probe.ip })
    record('feed', feed.ms)
  } catch (error) {
    recordError('feed', error)
  }
  try {
    const popular = await request('/api/feed?sort=popular&limit=12', {
      token: probe.token,
      ip: probe.ip
    })
    record('feed-popular', popular.ms)
  } catch (error) {
    recordError('feed-popular', error)
  }
  try {
    const tags = await request('/api/tags/popular', { token: probe.token, ip: probe.ip })
    record('tags-popular', tags.ms)
  } catch (error) {
    recordError('tags-popular', error)
  }
}

const statsAfter = await fetchAdminStats()
printAdminStats('压测后', statsAfter)

// 5) 可选清理：通过注销账号删除压测数据
if (cleanup && created.length > 0) {
  await runPool(created, concurrency, async (account) => {
    try {
      const result = await request('/api/me', {
        method: 'DELETE',
        token: account.token,
        ip: account.ip,
        json: { password }
      })
      record('cleanup-account', result.ms)
    } catch (error) {
      recordError('cleanup-account', error)
    }
  })
  const statsFinal = await fetchAdminStats()
  printAdminStats('清理后', statsFinal)
}

// 6) 汇总
const totalMs = performance.now() - startedAll
console.log(`\n总耗时 ${(totalMs / 1000).toFixed(2)}s，上传成功 ${uploadedAssets}/${assetTasks.length} 张`)
console.log(
  '阶段               次数   错误   平均ms   p50ms   p95ms   p99ms   最大ms    吞吐'
)
let hasErrors = false
for (const [phase, entry] of phaseMetrics) {
  const sorted = entry.durations.slice().sort((a, b) => a - b)
  const sum = entry.durations.reduce((total, value) => total + value, 0)
  const avg = entry.durations.length ? sum / entry.durations.length : 0
  const errors = entry.errors.length
  if (errors > 0) hasErrors = true
  const throughput =
    phase === 'upload-blob' || phase === 'download-blob'
      ? `${(entry.bytes / 1024 / 1024 / Math.max(totalMs / 1000, 0.001)).toFixed(2)} MB/s`
      : `${(entry.count / Math.max(totalMs / 1000, 0.001)).toFixed(1)} 次/s`
  console.log(
    `${phase.padEnd(18)}${String(entry.count).padStart(5)}${String(errors).padStart(7)}${avg
      .toFixed(1)
      .padStart(9)}${percentile(sorted, 50).toFixed(1).padStart(8)}${percentile(sorted, 95)
      .toFixed(1)
      .padStart(8)}${percentile(sorted, 99).toFixed(1).padStart(8)}${(sorted.at(-1) ?? 0)
      .toFixed(1)
      .padStart(9)}   ${throughput}`
  )
  for (const message of entry.errors.slice(0, 3)) console.log(`  ! ${message}`)
}
if (hasErrors) process.exitCode = 1
