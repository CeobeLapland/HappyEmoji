import { createHash, randomUUID } from 'node:crypto'

const base = (process.env.SMOKE_BASE_URL ?? 'http://127.0.0.1:8787').replace(/\/+$/, '')
const suffix = Date.now().toString(36)
const username = `smoke_${suffix}`
const password = 'smoke-pass-123'

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

async function request(path, options = {}, token) {
  const response = await fetch(`${base}${path}`, {
    ...options,
    headers: {
      ...(options.body instanceof Buffer ? { 'Content-Type': 'application/octet-stream' } : {}),
      ...(options.body && !(options.body instanceof Buffer)
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers ?? {})
    }
  })
  const text = await response.text()
  let body = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = text
  }
  return { status: response.status, body }
}

async function main() {
  const registered = await request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username, password, displayName: '冒烟测试' })
  })
  assert(registered.status === 200 && registered.body?.ok, '注册失败')
  const token = registered.body.token

  const image = Buffer.from(`happyemoji-smoke-${suffix}`)
  const hash = createHash('sha256').update(image).digest('hex')

  const uploaded = await request(
    `/api/sync/blobs/${hash}`,
    { method: 'PUT', body: image },
    token
  )
  assert(uploaded.status === 200 && uploaded.body?.ok, '上传失败')

  const collectionId = randomUUID()
  const createdAt = Date.now()
  const asset = {
    id: randomUUID(),
    hash,
    name: 'smoke.png',
    type: 'static',
    format: 'png',
    width: 1,
    height: 1,
    bytes: image.length,
    createdAt,
    updatedAt: createdAt,
    favorite: false,
    tags: ['smoke'],
    note: 'smoke',
    ocrText: '图中文字',
    collectionIds: [collectionId]
  }

  const metadata = await request(
    '/api/sync/metadata',
    {
      method: 'POST',
      body: JSON.stringify({
        assets: [asset],
        collections: [{ id: collectionId, name: '冒烟合集', createdAt }],
        tombstones: []
      })
    },
    token
  )
  assert(metadata.status === 200 && metadata.body?.ok, '提交资料失败')
  assert(metadata.body.added === 1, '资产未新增')
  assert(metadata.body.collections === 1, '合集未新建')

  const manifest = await request('/api/sync/manifest?since=0', {}, token)
  assert(manifest.status === 200 && manifest.body?.ok, '拉取清单失败')
  assert(manifest.body.assets.length === 1, '清单资产数量不正确')
  assert(manifest.body.assets[0].hash === hash, '清单 hash 不正确')
  assert(manifest.body.assets[0].tags[0] === 'smoke', '标签丢失')
  assert(manifest.body.assets[0].ocrText === '图中文字', '识别文字丢失')
  assert(manifest.body.tombstones.length === 0, '不应有墓碑')
  assert(manifest.body.revision > 0, '修订号未推进')

  const conflict = await request(
    '/api/sync/metadata',
    {
      method: 'POST',
      body: JSON.stringify({
        assets: [{ ...asset, name: 'stale.png', tags: ['stale'], updatedAt: createdAt - 1 }],
        collections: [],
        tombstones: []
      })
    },
    token
  )
  assert(conflict.status === 200 && conflict.body?.ok, '冲突写入失败')
  assert(conflict.body.conflicts.length === 1, '未返回冲突')
  assert(conflict.body.conflicts[0].hash === hash, '冲突 hash 不正确')
  assert(conflict.body.conflicts[0].serverAsset?.name === 'smoke.png', '冲突缺少云端资料')
  assert(conflict.body.conflicts[0].clientAsset?.name === 'stale.png', '冲突缺少本地资料')

  const afterConflict = await request('/api/sync/manifest?since=0', {}, token)
  assert(afterConflict.body.assets[0].name === 'smoke.png', '冲突后不应覆盖云端版本')
  assert(afterConflict.body.assets[0].tags[0] === 'smoke', '冲突后标签被覆盖')

  const downloaded = await fetch(`${base}/api/sync/blobs/${hash}`, {
    headers: { Authorization: `Bearer ${token}` }
  })
  assert(downloaded.status === 200, '下载失败')
  const downloadedBytes = Buffer.from(await downloaded.arrayBuffer())
  assert(downloadedBytes.equals(image), '下载内容不一致')

  const deletedAt = Date.now()
  const deleted = await request(
    '/api/sync/metadata',
    {
      method: 'POST',
      body: JSON.stringify({ assets: [], collections: [], tombstones: [{ hash, deletedAt }] })
    },
    token
  )
  assert(deleted.status === 200 && deleted.body?.ok, '删除同步失败')
  assert(deleted.body.deleted === 1, '删除计数不正确')

  const afterDelete = await request('/api/sync/manifest?since=0', {}, token)
  assert(afterDelete.body.assets.length === 0, '删除后资产仍存在')
  assert(afterDelete.body.tombstones.length === 1, '删除后墓碑缺失')
  assert(afterDelete.body.tombstones[0].hash === hash, '墓碑 hash 不正确')

  const restoredAsset = { ...asset, updatedAt: deletedAt + 1 }
  const restored = await request(
    '/api/sync/metadata',
    {
      method: 'POST',
      body: JSON.stringify({ assets: [restoredAsset], collections: [], tombstones: [] })
    },
    token
  )
  assert(restored.status === 200 && restored.body?.ok, '恢复同步失败')
  assert(restored.body.restored === 1, '恢复计数不正确')

  const afterRestore = await request('/api/sync/manifest?since=0', {}, token)
  assert(afterRestore.body.assets.length === 1, '恢复后资产缺失')
  assert(afterRestore.body.tombstones.length === 0, '恢复后墓碑未清理')

  const published = await request(
    '/api/posts',
    {
      method: 'POST',
      body: JSON.stringify({
        title: '冒烟社区合集',
        description: '社区冒烟测试',
        tags: ['smoke', '社区'],
        collectionId
      })
    },
    token
  )
  assert(published.status === 200 && published.body?.ok, '社区发布失败')
  const postId = published.body.post.id

  const feed = await request('/api/feed?limit=10', {}, token)
  assert(feed.status === 200 && feed.body?.ok, '社区 Feed 失败')
  assert(feed.body.items.some((item) => item.id === postId), 'Feed 缺少刚发布的帖子')

  const liked = await request(`/api/posts/${postId}/like`, { method: 'POST' }, token)
  assert(liked.status === 200 && liked.body.liked === true, '社区点赞失败')
  const favorited = await request(`/api/posts/${postId}/favorite`, { method: 'POST' }, token)
  assert(favorited.status === 200 && favorited.body.favorited === true, '社区收藏失败')
  const commented = await request(
    `/api/posts/${postId}/comments`,
    { method: 'POST', body: JSON.stringify({ content: '冒烟评论' }) },
    token
  )
  assert(commented.status === 200 && commented.body?.ok, '社区评论失败')

  const packageResponse = await fetch(`${base}/api/posts/${postId}/package`, {
    headers: { Authorization: `Bearer ${token}` }
  })
  assert(packageResponse.status === 200, '社区导入包下载失败')
  const packageBytes = new Uint8Array(await packageResponse.arrayBuffer())
  assert(packageBytes.length > 0, '社区导入包为空')

  const singlePost = await request(
    '/api/posts',
    {
      method: 'POST',
      body: JSON.stringify({
        title: '冒烟单张',
        description: '单张发布',
        tags: ['单张'],
        assetHashes: [hash]
      })
    },
    token
  )
  assert(singlePost.status === 200 && singlePost.body?.ok, '单张发布失败')
  assert(singlePost.body.post.itemCount === 1, '单张发布图片数不正确')

  const badToken = await request('/api/sync/manifest?since=0', {}, 'bad-token')
  assert(badToken.status === 401, '错误 token 未拒绝')

  const other = await request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username: `other_${suffix}`, password })
  })
  assert(other.status === 200 && other.body?.ok, '第二个账号注册失败')
  const otherDownload = await request(`/api/sync/blobs/${hash}`, {}, other.body.token)
  assert(otherDownload.status === 404, '其他账号不应下载到该文件')

  console.log(
    JSON.stringify(
      {
        ok: true,
        username,
        hash,
        revision: afterRestore.body.revision,
        checks: [
          'register',
          'upload',
          'metadata',
          'manifest',
          'conflict',
          'download',
          'delete',
          'restore',
          'community-publish',
          'community-feed',
          'community-interactions',
          'community-package',
          'community-single',
          'auth'
        ]
      },
      null,
      2
    )
  )
}

main().catch((error) => {
  console.error('SMOKE FAILED:', error.message)
  process.exit(1)
})
