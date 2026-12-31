import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const dataDir = mkdtempSync(path.join(tmpdir(), 'happyemoji-test-'))
process.env.DATA_DIR = dataDir
process.env.JWT_SECRET = 'happyemoji-test-secret-0123456789'
process.env.STORAGE_QUOTA_BYTES = '1048576'
process.env.MAX_BLOB_BYTES = '2097152'
process.env.AI_PROVIDER = 'mock'
// 不读取本机 server/.env 里的硅基流动配置，保证测试可重复
process.env.AI_API_KEY = ''
process.env.AI_MODEL = ''
process.env.AI_MODEL_EDIT = ''
process.env.AI_BASE_URL = ''
process.env.AI_RATE_LIMIT = '6'
process.env.AI_CAPTION_RATE_LIMIT = '3'
process.env.ARK_API_KEY = ''
process.env.ARK_MODEL = 'doubao-seedream-5-0-flash-260915'
process.env.ARK_MODEL_OPTIONS = 'doubao-seedream-5-0-flash-260915,doubao-seedream-5-5-261028'
process.env.ARK_MODEL_EDIT = ''
process.env.SCHEDULER_INTERVAL_MS = '200'

const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

// 服务端会校验图片文件头，测试用带 PNG 魔数的假图片字节
function fakePng(tag) {
  return Buffer.concat([PNG_HEADER, Buffer.from(tag)])
}

let app
let base

before(async () => {
  const { buildApp } = await import('../dist/app.js')
  app = await buildApp({ logger: false })
  await app.listen({ port: 0, host: '127.0.0.1' })
  const address = app.server.address()
  base = `http://127.0.0.1:${address.port}`
})

after(async () => {
  await app.close()
  try {
    rmSync(dataDir, { recursive: true, force: true })
  } catch {
    // Windows 上 SQLite 文件仍被进程占用时忽略
  }
})

async function api(pathname, options = {}) {
  const { method = 'GET', token, json, raw, ip = '10.0.0.1', headers = {} } = options
  const finalHeaders = { 'X-Forwarded-For': ip, ...headers }
  let body
  if (token) finalHeaders.Authorization = `Bearer ${token}`
  if (json !== undefined) {
    finalHeaders['Content-Type'] = 'application/json'
    body = JSON.stringify(json)
  } else if (raw !== undefined) {
    finalHeaders['Content-Type'] = 'application/octet-stream'
    body = raw
  }
  const response = await fetch(`${base}${pathname}`, { method, headers: finalHeaders, body })
  const text = await response.text()
  let payload = null
  try {
    payload = text ? JSON.parse(text) : null
  } catch {
    payload = text
  }
  return { status: response.status, body: payload, headers: response.headers }
}

function sha256(data) {
  return createHash('sha256').update(data).digest('hex')
}

async function uploadAssetFor(token, tag, ownerId) {
  const image = fakePng(tag)
  const hash = sha256(image)
  const uploaded = await api(`/api/sync/blobs/${hash}`, {
    method: 'PUT',
    token,
    raw: image
  })
  assert.equal(uploaded.status, 200)
  const now = Date.now()
  const meta = await api('/api/sync/metadata', {
    method: 'POST',
    token,
    json: {
      assets: [
        {
          id: `asset-${tag}-${ownerId}`.slice(0, 80),
          hash,
          name: `${tag}.png`,
          type: 'static',
          format: 'png',
          width: 1,
          height: 1,
          bytes: image.length,
          createdAt: now,
          updatedAt: now,
          favorite: false,
          tags: [],
          note: '',
          collectionIds: []
        }
      ],
      collections: [],
      tombstones: []
    }
  })
  assert.equal(meta.status, 200)
  return hash
}

async function waitFor(check, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await check()) return true
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  return false
}

const state = {}

test('注册、资料修改与角色初始化', async () => {
  const alice = await api('/api/auth/register', {
    method: 'POST',
    json: { username: 'alice', password: 'alice-pass', displayName: '爱丽丝' },
    ip: '10.0.0.1'
  })
  assert.equal(alice.status, 200)
  assert.equal(alice.body.user.role, 'admin')
  state.alice = { token: alice.body.token, id: alice.body.user.id }

  const bob = await api('/api/auth/register', {
    method: 'POST',
    json: { username: 'bob', password: 'bob-pass', displayName: '鲍勃' },
    ip: '10.0.0.2'
  })
  assert.equal(bob.status, 200)
  assert.equal(bob.body.user.role, 'user')
  state.bob = { token: bob.body.token, id: bob.body.user.id }

  const dup = await api('/api/auth/register', {
    method: 'POST',
    json: { username: 'alice', password: 'whatever' },
    ip: '10.0.0.9'
  })
  assert.equal(dup.status, 409)
  assert.equal(dup.body.code, 'USERNAME_TAKEN')

  const updated = await api('/api/me', {
    method: 'PATCH',
    token: state.alice.token,
    json: { displayName: '爱丽丝喵', avatar: '😺', bio: '爱发表情' }
  })
  assert.equal(updated.status, 200)
  assert.equal(updated.body.user.displayName, '爱丽丝喵')
  assert.equal(updated.body.user.avatar, '😺')
  assert.equal(updated.body.user.bio, '爱发表情')

  const me = await api('/api/me', { token: state.alice.token })
  assert.equal(me.body.user.displayName, '爱丽丝喵')

  const customAvatar = `data:image/webp;base64,${Buffer.from('fake-webp-avatar').toString('base64')}`
  const uploadedAvatar = await api('/api/me', {
    method: 'PATCH',
    token: state.alice.token,
    json: { avatar: customAvatar }
  })
  assert.equal(uploadedAvatar.status, 200)
  assert.equal(uploadedAvatar.body.user.avatar, customAvatar)

  const badAvatar = await api('/api/me', {
    method: 'PATCH',
    token: state.alice.token,
    json: { avatar: 'data:text/html;base64,AAAA' }
  })
  assert.equal(badAvatar.status, 400)
  assert.equal(badAvatar.body.code, 'INVALID_INPUT')

  const restoredEmoji = await api('/api/me', {
    method: 'PATCH',
    token: state.alice.token,
    json: { avatar: '😺' }
  })
  assert.equal(restoredEmoji.status, 200)
  assert.equal(restoredEmoji.body.user.avatar, '😺')

  const empty = await api('/api/me', { method: 'PATCH', token: state.alice.token, json: {} })
  assert.equal(empty.status, 400)
  assert.equal(empty.body.code, 'INVALID_INPUT')
})

test('设备管理与下线', async () => {
  const loginA = await api('/api/auth/login', {
    method: 'POST',
    json: { username: 'alice', password: 'alice-pass', deviceId: 'dev-a' },
    ip: '10.0.0.1'
  })
  assert.equal(loginA.status, 200)
  const tokenA = loginA.body.token

  await api('/api/devices', {
    method: 'POST',
    token: tokenA,
    json: { id: 'dev-a', name: '办公电脑', platform: 'desktop' }
  })
  const loginB = await api('/api/auth/login', {
    method: 'POST',
    json: { username: 'alice', password: 'alice-pass', deviceId: 'dev-b' },
    ip: '10.0.0.1'
  })
  const tokenB = loginB.body.token
  await api('/api/devices', {
    method: 'POST',
    token: tokenB,
    json: { id: 'dev-b', name: '安卓手机', platform: 'android' }
  })

  const devices = await api('/api/devices', { token: tokenB })
  assert.equal(devices.status, 200)
  assert.equal(devices.body.items.length, 2)
  const current = devices.body.items.find((item) => item.id === 'dev-b')
  assert.equal(current.current, true)

  const revoked = await api('/api/devices/dev-a', { method: 'DELETE', token: tokenB })
  assert.equal(revoked.status, 200)

  const stale = await api('/api/me', { token: tokenA })
  assert.equal(stale.status, 401)
  assert.equal(stale.body.code, 'DEVICE_REVOKED')

  const stillOk = await api('/api/me', { token: tokenB })
  assert.equal(stillOk.status, 200)

  const relogin = await api('/api/auth/login', {
    method: 'POST',
    json: { username: 'alice', password: 'alice-pass', deviceId: 'dev-a' },
    ip: '10.0.0.1'
  })
  assert.equal(relogin.status, 200)
  const tokenA2 = relogin.body.token
  assert.equal((await api('/api/me', { token: tokenA2 })).status, 200)

  const logoutB = await api('/api/auth/logout', { method: 'POST', token: tokenB })
  assert.equal(logoutB.status, 200)
  assert.equal((await api('/api/me', { token: tokenB })).status, 401)
  assert.equal((await api('/api/me', { token: tokenA2 })).status, 200)

  state.alice.token = tokenA2
  state.alice.deviceId = 'dev-a'
})

test('修改密码后旧 token 失效', async () => {
  const before = state.alice.token
  const wrong = await api('/api/auth/password', {
    method: 'POST',
    token: before,
    json: { currentPassword: 'wrong-pass', newPassword: 'alice-new-pass' }
  })
  assert.equal(wrong.status, 400)
  assert.equal(wrong.body.code, 'PASSWORD_WRONG')

  const changed = await api('/api/auth/password', {
    method: 'POST',
    token: before,
    json: { currentPassword: 'alice-pass', newPassword: 'alice-new-pass' }
  })
  assert.equal(changed.status, 200)
  assert.ok(changed.body.token)
  state.alice.token = changed.body.token
  state.alice.password = 'alice-new-pass'

  const stale = await api('/api/me', { token: before })
  assert.equal(stale.status, 401)
  assert.equal(stale.body.code, 'AUTH_REVOKED')
  assert.equal((await api('/api/me', { token: state.alice.token })).status, 200)
})

test('登录失败限流', async () => {
  let last
  for (let i = 0; i < 11; i += 1) {
    last = await api('/api/auth/login', {
      method: 'POST',
      json: { username: 'nobody', password: 'bad-pass' },
      ip: '10.9.9.9'
    })
  }
  assert.equal(last.status, 429)
  assert.equal(last.body.code, 'RATE_LIMITED')
})

test('上传资产并发布帖子', async () => {
  const bytes = fakePng('fake-png-bytes-alice-1')
  const hash = sha256(bytes)
  state.alice.hash = hash

  const upload = await api(`/api/sync/blobs/${hash}`, {
    method: 'PUT',
    token: state.alice.token,
    raw: bytes
  })
  assert.equal(upload.status, 200)

  const now = Date.now()
  const metadata = await api('/api/sync/metadata', {
    method: 'POST',
    token: state.alice.token,
    json: {
      assets: [
        {
          id: 'asset-1',
          hash,
          name: '测试表情',
          type: 'static',
          format: 'png',
          width: 240,
          height: 240,
          bytes: bytes.length,
          createdAt: now,
          updatedAt: now,
          tags: ['测试']
        }
      ],
      collections: [],
      tombstones: []
    }
  })
  assert.equal(metadata.status, 200)
  assert.equal(metadata.body.added, 1)

  const created = await api('/api/posts', {
    method: 'POST',
    token: state.alice.token,
    json: { title: '爱丽丝的测试帖', description: '通知测试', tags: ['测试'], assetHashes: [hash] }
  })
  assert.equal(created.status, 200)
  state.postId = created.body.post.id
})

test('社区互动产生通知、已读与去重', async () => {
  const like = await api(`/api/posts/${state.postId}/like`, {
    method: 'POST',
    token: state.bob.token
  })
  assert.equal(like.status, 200)
  assert.equal(like.body.liked, true)

  await api(`/api/posts/${state.postId}/favorite`, { method: 'POST', token: state.bob.token })
  const comment = await api(`/api/posts/${state.postId}/comments`, {
    method: 'POST',
    token: state.bob.token,
    json: { content: '好图！' }
  })
  assert.equal(comment.status, 200)
  state.bobCommentId = comment.body.comment.id

  const reply = await api(`/api/posts/${state.postId}/comments`, {
    method: 'POST',
    token: state.alice.token,
    json: { content: '谢谢夸奖', parentId: state.bobCommentId }
  })
  assert.equal(reply.status, 200)

  const imported = await api(`/api/posts/${state.postId}/package`, { token: state.bob.token })
  assert.equal(imported.status, 200)
  const importedAgain = await api(`/api/posts/${state.postId}/package`, { token: state.bob.token })
  assert.equal(importedAgain.status, 200)

  const aliceNotes = await api('/api/notifications', { token: state.alice.token })
  assert.equal(aliceNotes.status, 200)
  const types = aliceNotes.body.items.map((item) => item.type)
  assert.ok(types.includes('like'))
  assert.ok(types.includes('favorite'))
  assert.ok(types.includes('comment'))
  assert.ok(types.includes('import'))
  assert.equal(
    aliceNotes.body.items.filter((item) => item.type === 'import').length,
    1,
    '同一用户重复导入应去重'
  )
  assert.ok(aliceNotes.body.unread >= 4)

  const bobNotes = await api('/api/notifications', { token: state.bob.token })
  const replyNote = bobNotes.body.items.find((item) => item.type === 'reply')
  assert.ok(replyNote)
  assert.equal(replyNote.postId, state.postId)

  const likeNote = aliceNotes.body.items.find((item) => item.type === 'like')
  const readOne = await api('/api/notifications/read', {
    method: 'POST',
    token: state.alice.token,
    json: { ids: [likeNote.id] }
  })
  assert.equal(readOne.body.unread, aliceNotes.body.unread - 1)

  const readAll = await api('/api/notifications/read', {
    method: 'POST',
    token: state.alice.token,
    json: {}
  })
  assert.equal(readAll.body.unread, 0)

  const unread = await api('/api/notifications/unread', { token: state.alice.token })
  assert.equal(unread.body.unread, 0)

  const profile = await api(`/api/users/${state.alice.id}`, { token: state.bob.token })
  assert.equal(profile.status, 200)
  assert.equal(profile.body.user.displayName, '爱丽丝喵')
  assert.equal(profile.body.user.avatar, '😺')
  assert.equal(profile.body.user.bio, '爱发表情')
  assert.ok(profile.body.user.stats.posts >= 1)
  assert.ok(profile.body.posts.some((post) => post.id === state.postId))
})

test('举报处理通知与管理审计日志', async () => {
  const report = await api(`/api/posts/${state.postId}/report`, {
    method: 'POST',
    token: state.bob.token,
    json: { reason: 'ads', detail: '测试举报' }
  })
  assert.equal(report.status, 200)

  const reports = await api('/api/admin/reports?status=open', { token: state.alice.token })
  const target = reports.body.items.find((item) => item.targetId === state.postId)
  assert.ok(target)

  const resolved = await api(`/api/admin/reports/${target.id}/resolve`, {
    method: 'POST',
    token: state.alice.token,
    json: { action: 'dismiss' }
  })
  assert.equal(resolved.status, 200)

  const bobNotes = await api('/api/notifications', { token: state.bob.token })
  const resultNote = bobNotes.body.items.find((item) => item.type === 'report_result')
  assert.ok(resultNote)
  assert.ok(resultNote.text.includes('爱丽丝的测试帖'))

  const logs = await api('/api/admin/logs', { token: state.alice.token })
  assert.equal(logs.status, 200)
  assert.ok(logs.body.items.some((item) => item.action === 'report.resolve'))
})

test('评论点赞、@提及与帖子申诉', async () => {
  const comments = await api(`/api/posts/${state.postId}/comments`, { token: state.bob.token })
  const aliceComment = comments.body.items.find((item) => item.author.id === state.alice.id)
  assert.ok(aliceComment)
  assert.equal(aliceComment.likeCount, 0)

  const likeComment = await api(`/api/comments/${aliceComment.id}/like`, {
    method: 'POST',
    token: state.bob.token
  })
  assert.equal(likeComment.status, 200)
  assert.equal(likeComment.body.liked, true)
  assert.equal(likeComment.body.likeCount, 1)

  const aliceNotes = await api('/api/notifications', { token: state.alice.token })
  assert.ok(aliceNotes.body.items.some((item) => item.type === 'comment_like'))

  const dave = await api('/api/auth/register', {
    method: 'POST',
    json: { username: 'dave', password: 'dave-pass' },
    ip: '10.0.0.4'
  })
  assert.equal(dave.status, 200)
  state.dave = { token: dave.body.token, id: dave.body.user.id }

  const mention = await api(`/api/posts/${state.postId}/comments`, {
    method: 'POST',
    token: state.bob.token,
    json: { content: '@dave 来看看这个表情' }
  })
  assert.equal(mention.status, 200)
  const daveNotes = await api('/api/notifications', { token: state.dave.token })
  const mentionNote = daveNotes.body.items.find((item) => item.type === 'mention')
  assert.ok(mentionNote)
  assert.ok(mentionNote.text.includes('提到了你'))

  const hide = await api(`/api/admin/posts/${state.postId}/status`, {
    method: 'POST',
    token: state.alice.token,
    json: { status: 'hidden' }
  })
  assert.equal(hide.status, 200)

  const appeal = await api(`/api/posts/${state.postId}/appeal`, {
    method: 'POST',
    token: state.alice.token,
    json: { reason: '这是正常表情包，请求恢复' }
  })
  assert.equal(appeal.status, 200)

  const duplicate = await api(`/api/posts/${state.postId}/appeal`, {
    method: 'POST',
    token: state.alice.token,
    json: { reason: '重复申诉' }
  })
  assert.equal(duplicate.status, 409)
  assert.equal(duplicate.body.code, 'APPEAL_PENDING')

  const detail = await api(`/api/posts/${state.postId}`, { token: state.alice.token })
  assert.equal(detail.body.post.appeal?.status, 'open')

  const appeals = await api('/api/admin/appeals?status=open', { token: state.alice.token })
  const target = appeals.body.items.find((item) => item.postId === state.postId)
  assert.ok(target)

  const resolved = await api(`/api/admin/appeals/${target.id}/resolve`, {
    method: 'POST',
    token: state.alice.token,
    json: { action: 'accept' }
  })
  assert.equal(resolved.status, 200)

  const restored = await api(`/api/posts/${state.postId}`, { token: state.bob.token })
  assert.equal(restored.body.post.status, 'published')

  const aliceAfter = await api('/api/notifications', { token: state.alice.token })
  assert.ok(aliceAfter.body.items.some((item) => item.type === 'appeal_result'))
  const logs = await api('/api/admin/logs', { token: state.alice.token })
  assert.ok(logs.body.items.some((item) => item.action === 'appeal.resolve'))
})

test('管理后台用户管理', async () => {
  const list = await api('/api/admin/users?q=bob', { token: state.alice.token })
  assert.equal(list.status, 200)
  const bob = list.body.items.find((item) => item.username === 'bob')
  assert.ok(bob)
  assert.equal(bob.isSelf, false)

  const self = await api(`/api/admin/users/${state.alice.id}/role`, {
    method: 'POST',
    token: state.alice.token,
    json: { role: 'user' }
  })
  assert.equal(self.status, 400)
  assert.equal(self.body.code, 'SELF_ACTION')

  const promote = await api(`/api/admin/users/${bob.id}/role`, {
    method: 'POST',
    token: state.alice.token,
    json: { role: 'admin' }
  })
  assert.equal(promote.status, 200)
  const demote = await api(`/api/admin/users/${bob.id}/role`, {
    method: 'POST',
    token: state.alice.token,
    json: { role: 'user' }
  })
  assert.equal(demote.status, 200)

  const disabled = await api(`/api/admin/users/${bob.id}/status`, {
    method: 'POST',
    token: state.alice.token,
    json: { disabled: true }
  })
  assert.equal(disabled.status, 200)

  const kicked = await api('/api/me', { token: state.bob.token })
  assert.equal(kicked.status, 403)
  assert.equal(kicked.body.code, 'ACCOUNT_DISABLED')

  const deniedLogin = await api('/api/auth/login', {
    method: 'POST',
    json: { username: 'bob', password: 'bob-pass' },
    ip: '10.0.0.2'
  })
  assert.equal(deniedLogin.status, 403)

  await api(`/api/admin/users/${bob.id}/status`, {
    method: 'POST',
    token: state.alice.token,
    json: { disabled: false }
  })
  const reset = await api(`/api/admin/users/${bob.id}/password`, {
    method: 'POST',
    token: state.alice.token,
    json: { newPassword: 'bob-new-pass' }
  })
  assert.equal(reset.status, 200)

  const oldLogin = await api('/api/auth/login', {
    method: 'POST',
    json: { username: 'bob', password: 'bob-pass' },
    ip: '10.0.0.2'
  })
  assert.equal(oldLogin.status, 401)
  const newLogin = await api('/api/auth/login', {
    method: 'POST',
    json: { username: 'bob', password: 'bob-new-pass' },
    ip: '10.0.0.2'
  })
  assert.equal(newLogin.status, 200)
  state.bob.token = newLogin.body.token
  state.bob.password = 'bob-new-pass'

  const logs = await api('/api/admin/logs', { token: state.alice.token })
  const actions = logs.body.items.map((item) => item.action)
  assert.ok(actions.includes('user.disable'))
  assert.ok(actions.includes('user.password'))
})

test('同步用量、历史与孤儿 blob 清理', async () => {
  const bytes = fakePng('fake-png-bytes-alice-2')
  const hash = sha256(bytes)
  const upload = await api(`/api/sync/blobs/${hash}`, {
    method: 'PUT',
    token: state.alice.token,
    raw: bytes
  })
  assert.equal(upload.status, 200)
  const now = Date.now()
  await api('/api/sync/metadata', {
    method: 'POST',
    token: state.alice.token,
    json: {
      assets: [
        {
          id: 'asset-2',
          hash,
          name: '待删除表情',
          type: 'static',
          format: 'png',
          width: 120,
          height: 120,
          bytes: bytes.length,
          createdAt: now,
          updatedAt: now
        }
      ],
      collections: [],
      tombstones: []
    }
  })

  const before = await api('/api/sync/usage', { token: state.alice.token })
  assert.equal(before.body.quotaBytes, 1048576)
  assert.equal(before.body.blobs, 2)
  assert.equal(before.body.assets, 2)

  const log = await api('/api/sync/logs', {
    method: 'POST',
    token: state.alice.token,
    json: { uploaded: 1, downloaded: 2, durationMs: 321, deviceName: '测试设备' }
  })
  assert.equal(log.status, 200)
  const logs = await api('/api/sync/logs?limit=5', { token: state.alice.token })
  assert.equal(logs.body.items[0].uploaded, 1)
  assert.equal(logs.body.items[0].downloaded, 2)
  assert.equal(logs.body.items[0].deviceName, '测试设备')

  const deleted = await api('/api/sync/delete', {
    method: 'POST',
    token: state.alice.token,
    json: { tombstones: [{ hash, deletedAt: now + 10000 }] }
  })
  assert.equal(deleted.status, 200)
  assert.equal(deleted.body.purged, 1)

  const after = await api('/api/sync/usage', { token: state.alice.token })
  assert.equal(after.body.blobs, 1)
  assert.equal(after.body.tombstones, 1)
  assert.equal(after.body.assets, 1)
})

test('注销账号并清理云端数据', async () => {
  const charlie = await api('/api/auth/register', {
    method: 'POST',
    json: { username: 'charlie', password: 'charlie-pass' },
    ip: '10.0.0.3'
  })
  assert.equal(charlie.status, 200)
  const token = charlie.body.token

  const bytes = fakePng('fake-png-bytes-charlie')
  const hash = sha256(bytes)
  await api(`/api/sync/blobs/${hash}`, { method: 'PUT', token, raw: bytes })
  const now = Date.now()
  await api('/api/sync/metadata', {
    method: 'POST',
    token,
    json: {
      assets: [
        {
          id: 'asset-c',
          hash,
          name: '注销测试',
          type: 'static',
          format: 'png',
          width: 100,
          height: 100,
          bytes: bytes.length,
          createdAt: now,
          updatedAt: now
        }
      ],
      collections: [],
      tombstones: []
    }
  })
  const post = await api('/api/posts', {
    method: 'POST',
    token,
    json: { title: '查理的帖子', assetHashes: [hash] }
  })
  assert.equal(post.status, 200)
  const postId = post.body.post.id

  const wrong = await api('/api/me', {
    method: 'DELETE',
    token,
    json: { password: 'wrong-pass' }
  })
  assert.equal(wrong.status, 400)
  assert.equal(wrong.body.code, 'PASSWORD_WRONG')

  const removed = await api('/api/me', {
    method: 'DELETE',
    token,
    json: { password: 'charlie-pass' }
  })
  assert.equal(removed.status, 200)

  assert.equal((await api('/api/me', { token })).status, 401)
  const relogin = await api('/api/auth/login', {
    method: 'POST',
    json: { username: 'charlie', password: 'charlie-pass' },
    ip: '10.0.0.3'
  })
  assert.equal(relogin.status, 401)

  const gone = await api(`/api/posts/${postId}`, { token: state.alice.token })
  assert.equal(gone.status, 404)
})

test('SSE 实时事件：通知与跨设备同步', async () => {
  const abort = new AbortController()
  const response = await fetch(`${base}/api/events`, {
    headers: { Authorization: `Bearer ${state.alice.token}`, 'X-Forwarded-For': '10.0.0.1' },
    signal: abort.signal
  })
  assert.equal(response.status, 200)
  assert.ok(String(response.headers.get('content-type')).includes('text/event-stream'))

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const waitFor = async (eventName, timeoutMs = 5000) => {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const index = buffer.indexOf('\n\n')
      if (index !== -1) {
        const frame = buffer.slice(0, index)
        buffer = buffer.slice(index + 2)
        const event = /event:\s*(\S+)/.exec(frame)?.[1]
        const dataLine = /data:\s*(.*)/.exec(frame)?.[1]
        if (event === eventName) return dataLine ? JSON.parse(dataLine) : null
        continue
      }
      const result = await Promise.race([
        reader.read(),
        new Promise((resolve) => setTimeout(() => resolve({ timeout: true }), 150))
      ])
      if (result.timeout) continue
      if (result.done) break
      buffer += decoder.decode(result.value, { stream: true })
    }
    throw new Error(`等待 SSE 事件 ${eventName} 超时`)
  }

  const ready = await waitFor('ready')
  assert.equal(ready.userId, state.alice.id)

  await api(`/api/posts/${state.postId}/comments`, {
    method: 'POST',
    token: state.dave.token,
    json: { content: 'SSE 测试评论' }
  })
  const note = await waitFor('notification')
  assert.equal(note.type, 'comment')
  assert.ok(note.unread >= 1)

  // 另一台设备（dev-c）触发同步，dev-a 的连接应收到 sync 事件
  const loginC = await api('/api/auth/login', {
    method: 'POST',
    json: { username: 'alice', password: state.alice.password, deviceId: 'dev-c' },
    ip: '10.0.0.1'
  })
  assert.equal(loginC.status, 200)
  await api('/api/sync/metadata', {
    method: 'POST',
    token: loginC.body.token,
    json: { assets: [], collections: [], tombstones: [] }
  })
  const syncEvent = await waitFor('sync')
  assert.equal(typeof syncEvent.revision, 'number')

  abort.abort()
})

test('API 文档与健康检查', async () => {
  const health = await api('/api/health')
  assert.equal(health.body.ok, true)

  const spec = await api('/api/openapi.json')
  assert.equal(spec.status, 200)
  assert.equal(spec.body.openapi, '3.0.3')
  assert.ok(spec.body.paths['/api/notifications'])
  assert.ok(spec.body.paths['/api/admin/users'])
  assert.ok(spec.body.paths['/api/sync/usage'])
  assert.ok(spec.body.paths['/api/devices/{id}'])

  const docs = await api('/docs')
  assert.equal(docs.status, 200)
  assert.ok(String(docs.body).includes('HappyEmoji API Docs'))
})

test('AI 表情工坊接口（Mock Provider）', async () => {
  const anonymous = await api('/api/ai/generate', {
    method: 'POST',
    json: { prompt: '一只摸鱼的猫' }
  })
  assert.equal(anonymous.status, 401)

  const status = await api('/api/ai/status', { token: state.alice.token })
  assert.equal(status.status, 200)
  assert.equal(status.body.provider, 'mock')
  assert.equal(status.body.capabilities.generate, true)
  assert.equal(status.body.capabilities.edit, true)
  assert.equal(status.body.limits.rateLimitPerHour, 6)
  assert.equal(status.body.online, null)
  // 能力特征与剩余额度（mock 默认：2 张参考图、尺寸/负面词可用、改图不慢；尚未用过）
  assert.deepEqual(status.body.features, {
    maxRefImages: 2,
    supportsSize: true,
    supportsNegative: true,
    editSlow: false,
    supportsAspect: false,
    supportsTransparent: false
  })
  assert.equal(status.body.usage.used, 0)
  assert.equal(status.body.usage.remaining, 6)
  assert.ok(status.body.usage.resetAt > 0)

  // 可选服务商列表：常用云端在前，mock 为默认；测试环境未配 ARK Key，所以 ark 未配置
  assert.deepEqual(
    status.body.providers.map((item) => item.id),
    ['siliconflow', 'ark', 'comfyui', 'openai', 'mock']
  )
  const mockOption = status.body.providers.find((item) => item.id === 'mock')
  assert.equal(mockOption.configured, true)
  assert.equal(mockOption.default, true)
  const arkOption = status.body.providers.find((item) => item.id === 'ark')
  assert.equal(arkOption.label, '火山方舟')
  assert.equal(arkOption.configured, false)
  assert.equal(status.body.requestedProvider, undefined)
  assert.equal(status.body.notice, undefined)
  // mock 没有可选模型列表
  assert.deepEqual(status.body.models, [])

  const explicitStatus = await api('/api/ai/status?provider=mock', { token: state.alice.token })
  assert.equal(explicitStatus.status, 200)
  assert.equal(explicitStatus.body.provider, 'mock')
  assert.equal(explicitStatus.body.requestedProvider, 'mock')
  assert.equal(explicitStatus.body.notice, undefined)

  // 传了当前服务商不支持的模型：状态接口回退默认模型并提示
  const modelFallbackStatus = await api('/api/ai/status?provider=mock&model=nope', {
    token: state.alice.token
  })
  assert.equal(modelFallbackStatus.status, 200)
  assert.equal(modelFallbackStatus.body.model, 'mock-sticker-v1')
  assert.ok(modelFallbackStatus.body.notice.includes('模型'))

  const unavailableStatus = await api('/api/ai/status?provider=ark', { token: state.alice.token })
  assert.equal(unavailableStatus.status, 200)
  assert.equal(unavailableStatus.body.provider, 'mock')
  assert.equal(unavailableStatus.body.requestedProvider, 'ark')
  assert.ok(unavailableStatus.body.notice.includes('火山方舟'))

  const unknownStatus = await api('/api/ai/status?provider=whatever', { token: state.alice.token })
  assert.equal(unknownStatus.body.provider, 'mock')
  assert.ok(unknownStatus.body.notice.includes('未知'))

  const invalid = await api('/api/ai/generate', {
    method: 'POST',
    token: state.alice.token,
    json: { prompt: '   ' }
  })
  assert.equal(invalid.status, 400)
  assert.equal(invalid.body.code, 'INVALID_INPUT')

  const tooMany = await api('/api/ai/generate', {
    method: 'POST',
    token: state.alice.token,
    json: { prompt: '测试', count: 5 }
  })
  assert.equal(tooMany.status, 400)

  // 未知 / 未配置的服务商：不消耗额度
  const unknownProvider = await api('/api/ai/generate', {
    method: 'POST',
    token: state.alice.token,
    json: { prompt: '测试', provider: 'whatever' }
  })
  assert.equal(unknownProvider.status, 400)
  assert.equal(unknownProvider.body.code, 'AI_PROVIDER_UNKNOWN')

  const unconfiguredProvider = await api('/api/ai/generate', {
    method: 'POST',
    token: state.alice.token,
    json: { prompt: '测试', provider: 'ark' }
  })
  assert.equal(unconfiguredProvider.status, 503)
  assert.equal(unconfiguredProvider.body.code, 'AI_PROVIDER_NOT_CONFIGURED')

  // 不支持模型选择的 provider 传 model → 400（也不消耗额度）
  const unsupportedModel = await api('/api/ai/generate', {
    method: 'POST',
    token: state.alice.token,
    json: { prompt: '测试', provider: 'mock', model: 'whatever' }
  })
  assert.equal(unsupportedModel.status, 400)
  assert.equal(unsupportedModel.body.code, 'AI_MODEL_UNSUPPORTED')

  // 显式指定已配置的 mock 可以生成
  const generated = await api('/api/ai/generate', {
    method: 'POST',
    token: state.alice.token,
    json: {
      prompt: 'speechless cat sticker',
      count: 2,
      size: 256,
      seed: 42,
      provider: 'mock',
      aspect: '3:4',
      transparent: true
    }
  })
  assert.equal(generated.status, 200)
  assert.equal(generated.body.provider, 'mock')
  assert.equal(generated.body.seed, 42)
  assert.equal(generated.body.images.length, 2)
  const firstBuffer = Buffer.from(generated.body.images[0].split(',')[1], 'base64')
  assert.ok(generated.body.images[0].startsWith('data:image/png;base64,'))
  assert.deepEqual([...firstBuffer.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  assert.notEqual(generated.body.images[0], generated.body.images[1])

  // 限流：每小时 6 次，前面已用 1 次，再成功 5 次后第 7 次被拒
  for (let index = 0; index < 5; index += 1) {
    const ok = await api('/api/ai/generate', {
      method: 'POST',
      token: state.alice.token,
      json: { prompt: 'ok', count: 1, size: 256 }
    })
    assert.equal(ok.status, 200)
  }
  const limited = await api('/api/ai/generate', {
    method: 'POST',
    token: state.alice.token,
    json: { prompt: 'ok', count: 1, size: 256 }
  })
  assert.equal(limited.status, 429)
  assert.equal(limited.body.code, 'RATE_LIMITED')
  assert.ok(Number(limited.headers.get('retry-after')) >= 1)
  assert.ok(limited.body.error.includes('分钟'))

  // 额度用完后状态接口同步反映
  const exhausted = await api('/api/ai/status', { token: state.alice.token })
  assert.equal(exhausted.body.usage.used, 6)
  assert.equal(exhausted.body.usage.remaining, 0)

  // 参考图改图（用 bob 的配额，避免和 alice 的限流桶冲突）
  const tinyPng = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString('base64')}`
  const anonymousEdit = await api('/api/ai/edit', {
    method: 'POST',
    json: { prompt: '改成震惊', images: [tinyPng] }
  })
  assert.equal(anonymousEdit.status, 401)

  const noImage = await api('/api/ai/edit', {
    method: 'POST',
    token: state.bob.token,
    json: { prompt: '改成震惊', images: [] }
  })
  assert.equal(noImage.status, 400)
  assert.equal(noImage.body.code, 'INVALID_INPUT')

  const badImage = await api('/api/ai/edit', {
    method: 'POST',
    token: state.bob.token,
    json: { prompt: '改成震惊', images: ['data:text/html;base64,AAAA'] }
  })
  assert.equal(badImage.status, 400)

  const editUnconfigured = await api('/api/ai/edit', {
    method: 'POST',
    token: state.bob.token,
    json: { prompt: '改成震惊', images: [tinyPng], provider: 'ark' }
  })
  assert.equal(editUnconfigured.status, 503)
  assert.equal(editUnconfigured.body.code, 'AI_PROVIDER_NOT_CONFIGURED')

  const edited = await api('/api/ai/edit', {
    method: 'POST',
    token: state.bob.token,
    json: {
      prompt: 'Change facial expression to shocked',
      images: [tinyPng],
      count: 1,
      size: 256,
      seed: 9
    }
  })
  assert.equal(edited.status, 200)
  assert.equal(edited.body.provider, 'mock')
  assert.equal(edited.body.seed, 9)
  assert.equal(edited.body.images.length, 1)
  assert.ok(edited.body.images[0].startsWith('data:image/png;base64,'))

  const spec = await api('/api/openapi.json')
  assert.ok(spec.body.paths['/api/ai/generate'])
  assert.ok(spec.body.paths['/api/ai/status'])
  assert.ok(spec.body.paths['/api/ai/edit'])
  assert.ok(spec.body.paths['/api/ai/keys'])
})

test('AI 配文接口：状态暴露配文能力、Mock 结构化返回、独立限流与参数校验', async () => {
  const tinyPng = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString('base64')}`

  const anonymous = await api('/api/ai/caption', {
    method: 'POST',
    json: { image: tinyPng }
  })
  assert.equal(anonymous.status, 401)

  const status = await api('/api/ai/status', { token: state.alice.token })
  assert.equal(status.status, 200)
  assert.equal(status.body.capabilities.caption, true)
  assert.equal(status.body.caption.available, true)
  assert.equal(status.body.caption.provider, 'mock')
  assert.equal(status.body.caption.label, '演示模式（Mock）')
  assert.equal(status.body.caption.model, 'mock-caption-v1')
  assert.equal(status.body.caption.keySource, 'none')
  assert.equal(status.body.caption.usage.used, 0)
  assert.equal(status.body.caption.usage.remaining, 3)

  const badImage = await api('/api/ai/caption', {
    method: 'POST',
    token: state.alice.token,
    json: { image: 'data:text/html;base64,AAAA' }
  })
  assert.equal(badImage.status, 400)
  assert.equal(badImage.body.code, 'INVALID_INPUT')

  const tooLongHint = await api('/api/ai/caption', {
    method: 'POST',
    token: state.alice.token,
    json: { image: tinyPng, hint: 'x'.repeat(201) }
  })
  assert.equal(tooLongHint.status, 400)

  // 不支持配文 / 未知 / 未配置的服务商：不消耗配文额度
  const unsupported = await api('/api/ai/caption', {
    method: 'POST',
    token: state.alice.token,
    json: { image: tinyPng, provider: 'comfyui' }
  })
  assert.equal(unsupported.status, 501)
  assert.equal(unsupported.body.code, 'AI_CAPTION_UNSUPPORTED')

  const unknown = await api('/api/ai/caption', {
    method: 'POST',
    token: state.alice.token,
    json: { image: tinyPng, provider: 'whatever' }
  })
  assert.equal(unknown.status, 400)
  assert.equal(unknown.body.code, 'AI_PROVIDER_UNKNOWN')

  const unconfigured = await api('/api/ai/caption', {
    method: 'POST',
    token: state.alice.token,
    json: { image: tinyPng, provider: 'ark' }
  })
  assert.equal(unconfigured.status, 503)
  assert.equal(unconfigured.body.code, 'AI_PROVIDER_NOT_CONFIGURED')

  const captured = await api('/api/ai/caption', {
    method: 'POST',
    token: state.alice.token,
    json: { image: tinyPng, hint: '给老板用' }
  })
  assert.equal(captured.status, 200)
  assert.equal(captured.body.ok, true)
  assert.equal(captured.body.provider, 'mock')
  assert.equal(captured.body.label, '演示模式（Mock）')
  assert.equal(captured.body.model, 'mock-caption-v1')
  assert.ok(captured.body.title.length > 0)
  assert.ok(captured.body.description.length > 0)
  assert.equal(typeof captured.body.meme, 'string')
  assert.equal(captured.body.captions.length, 3)
  assert.ok(captured.body.captions.every((item) => item.tone && item.text))
  assert.ok(captured.body.tags.length >= 3)
  assert.ok(captured.body.durationMs >= 0)

  // 配文额度独立于生图额度：alice 的生图额度已用完，但配文还能继续用
  const second = await api('/api/ai/caption', {
    method: 'POST',
    token: state.alice.token,
    json: { image: tinyPng }
  })
  assert.equal(second.status, 200)
  const afterTwo = await api('/api/ai/status', { token: state.alice.token })
  assert.equal(afterTwo.body.caption.usage.used, 2)
  assert.equal(afterTwo.body.caption.usage.remaining, 1)
  assert.equal(afterTwo.body.usage.remaining, 0)

  const third = await api('/api/ai/caption', {
    method: 'POST',
    token: state.alice.token,
    json: { image: tinyPng, provider: 'mock' }
  })
  assert.equal(third.status, 200)

  const limited = await api('/api/ai/caption', {
    method: 'POST',
    token: state.alice.token,
    json: { image: tinyPng }
  })
  assert.equal(limited.status, 429)
  assert.equal(limited.body.code, 'RATE_LIMITED')
  assert.ok(Number(limited.headers.get('retry-after')) >= 1)
  assert.ok(limited.body.error.includes('配文'))

  const spec = await api('/api/openapi.json')
  assert.ok(spec.body.paths['/api/ai/caption'])
})

test('AI 用户自带 Key：加密保存、只回尾号、按用户隔离并影响可用状态', async () => {
  const anonymous = await api('/api/ai/keys')
  assert.equal(anonymous.status, 401)

  const empty = await api('/api/ai/keys', { token: state.alice.token })
  assert.equal(empty.status, 200)
  assert.deepEqual(empty.body.supported, ['siliconflow', 'ark'])
  assert.deepEqual(empty.body.keys, [])

  // 不支持的服务商 / 不合法 Key
  const badProvider = await api('/api/ai/keys/comfyui', {
    method: 'PUT',
    token: state.alice.token,
    json: { apiKey: 'sk-test-12345678' }
  })
  assert.equal(badProvider.status, 400)
  assert.equal(badProvider.body.code, 'AI_PROVIDER_UNSUPPORTED')
  const badKey = await api('/api/ai/keys/ark', {
    method: 'PUT',
    token: state.alice.token,
    json: { apiKey: 'short' }
  })
  assert.equal(badKey.status, 400)
  const spaceKey = await api('/api/ai/keys/ark', {
    method: 'PUT',
    token: state.alice.token,
    json: { apiKey: 'ark key with spaces' }
  })
  assert.equal(spaceKey.status, 400)

  // 保存：响应与列表只回尾号，不出现明文
  const plain = 'ark-user-key-abcd1234'
  const saved = await api('/api/ai/keys/ark', {
    method: 'PUT',
    token: state.alice.token,
    json: { apiKey: plain }
  })
  assert.equal(saved.status, 200)
  assert.equal(saved.body.key.provider, 'ark')
  assert.equal(saved.body.key.hint, '••••1234')
  assert.equal(JSON.stringify(saved.body).includes(plain), false)

  const listed = await api('/api/ai/keys', { token: state.alice.token })
  assert.equal(listed.body.keys.length, 1)
  assert.equal(listed.body.keys[0].hint, '••••1234')
  assert.equal(JSON.stringify(listed.body).includes(plain), false)

  // 数据库里存的也是密文，不是明文
  const { DatabaseSync } = await import('node:sqlite')
  const checkDb = new DatabaseSync(path.join(dataDir, 'happyemoji.db'), { readOnly: true })
  try {
    const row = checkDb
      .prepare('SELECT key_cipher, key_hint FROM user_ai_keys WHERE provider = ?')
      .get('ark')
    assert.ok(row)
    assert.equal(String(row.key_cipher).includes(plain), false)
    assert.equal(row.key_hint, '••••1234')
  } finally {
    checkDb.close()
  }

  // 状态：alice 的 ark 变为可用且使用自有 Key；bob 仍未配置、回退默认
  const aliceStatus = await api('/api/ai/status?provider=ark', { token: state.alice.token })
  assert.equal(aliceStatus.status, 200)
  assert.equal(aliceStatus.body.provider, 'ark')
  assert.equal(aliceStatus.body.model, 'doubao-seedream-5-0-flash-260915')
  assert.equal(aliceStatus.body.keySource, 'user')
  assert.equal(aliceStatus.body.providers.find((item) => item.id === 'ark').configured, true)

  const bobStatus = await api('/api/ai/status?provider=ark', { token: state.bob.token })
  assert.equal(bobStatus.body.provider, 'mock')
  assert.equal(bobStatus.body.providers.find((item) => item.id === 'ark').configured, false)

  // 覆盖更新（尾号变化）
  const updated = await api('/api/ai/keys/ark', {
    method: 'PUT',
    token: state.alice.token,
    json: { apiKey: 'ark-user-key-9876' }
  })
  assert.equal(updated.status, 200)
  assert.equal(updated.body.key.hint, '••••9876')
  const listedAgain = await api('/api/ai/keys', { token: state.alice.token })
  assert.equal(listedAgain.body.keys.length, 1)
  assert.equal(listedAgain.body.keys[0].hint, '••••9876')

  // 删除后恢复：ark 回到未配置、status 回退 mock、keySource 为 none
  const removed = await api('/api/ai/keys/ark', {
    method: 'DELETE',
    token: state.alice.token
  })
  assert.equal(removed.status, 200)
  assert.equal(removed.body.removed, true)
  const after = await api('/api/ai/status?provider=ark', { token: state.alice.token })
  assert.equal(after.body.provider, 'mock')
  assert.equal(after.body.keySource, 'none')
  assert.equal(after.body.providers.find((item) => item.id === 'ark').configured, false)
})

test('AI 角色卡云同步：按 updatedAt 合并、墓碑删除、参数校验与按用户隔离', async () => {
  const anonymous = await api('/api/ai/cards/sync', { method: 'POST', json: { cards: [] } })
  assert.equal(anonymous.status, 401)

  const imageA = 'data:image/webp;base64,AAAA'
  const imageB = 'data:image/webp;base64,BBBB'
  const now = Date.now()

  // 首次推送两张卡
  const first = await api('/api/ai/cards/sync', {
    method: 'POST',
    token: state.alice.token,
    json: {
      cards: [
        {
          id: 'card-cat',
          name: '橘猫',
          image: imageA,
          prompt: '橘猫',
          seed: '42',
          createdAt: now,
          updatedAt: now
        },
        {
          id: 'card-dog',
          name: '柴犬',
          image: imageB,
          prompt: '',
          seed: '',
          createdAt: now - 1000,
          updatedAt: now - 1000
        }
      ]
    }
  })
  assert.equal(first.status, 200)
  assert.equal(first.body.cards.length, 2)
  assert.equal(first.body.cards[0].id, 'card-cat')
  assert.equal(first.body.cards[0].name, '橘猫')
  assert.equal(first.body.cards[0].updatedAt, now)
  assert.deepEqual(first.body.tombstones, [])

  // 另一台设备（空本地）只拉取：服务端返回云端全量
  const pullOnly = await api('/api/ai/cards/sync', {
    method: 'POST',
    token: state.alice.token,
    json: {}
  })
  assert.equal(pullOnly.status, 200)
  assert.equal(pullOnly.body.cards.length, 2)

  // bob 看不到 alice 的角色卡
  const bob = await api('/api/ai/cards/sync', { method: 'POST', token: state.bob.token, json: {} })
  assert.equal(bob.status, 200)
  assert.deepEqual(bob.body.cards, [])

  // LWW：旧时间戳的改名不覆盖云端
  const stale = await api('/api/ai/cards/sync', {
    method: 'POST',
    token: state.alice.token,
    json: {
      cards: [
        { id: 'card-cat', name: '旧名字', image: imageA, createdAt: now, updatedAt: now - 50 }
      ]
    }
  })
  assert.equal(stale.status, 200)
  assert.equal(stale.body.cards.find((item) => item.id === 'card-cat').name, '橘猫')

  // 新时间戳的改名覆盖
  const fresh = await api('/api/ai/cards/sync', {
    method: 'POST',
    token: state.alice.token,
    json: {
      cards: [
        {
          id: 'card-cat',
          name: '大橘',
          image: imageA,
          prompt: '大橘',
          seed: '7',
          createdAt: now,
          updatedAt: now + 100
        }
      ]
    }
  })
  assert.equal(fresh.status, 200)
  const freshCat = fresh.body.cards.find((item) => item.id === 'card-cat')
  assert.equal(freshCat.name, '大橘')
  assert.equal(freshCat.updatedAt, now + 100)

  // 墓碑：删除 card-dog（deletedAt 晚于它的 updatedAt）
  const removed = await api('/api/ai/cards/sync', {
    method: 'POST',
    token: state.alice.token,
    json: { tombstones: [{ id: 'card-dog', deletedAt: now + 200 }] }
  })
  assert.equal(removed.status, 200)
  assert.deepEqual(removed.body.cards.map((item) => item.id), ['card-cat'])
  assert.deepEqual(removed.body.tombstones, [{ id: 'card-dog', deletedAt: now + 200 }])

  // 带着旧卡片再推：不会复活
  const resurrect = await api('/api/ai/cards/sync', {
    method: 'POST',
    token: state.alice.token,
    json: {
      cards: [
        { id: 'card-dog', name: '柴犬', image: imageB, createdAt: now - 1000, updatedAt: now - 1000 }
      ]
    }
  })
  assert.deepEqual(resurrect.body.cards.map((item) => item.id), ['card-cat'])

  // 删除之后又用更新的时间戳重新创建：可以复活
  const revive = await api('/api/ai/cards/sync', {
    method: 'POST',
    token: state.alice.token,
    json: {
      cards: [
        { id: 'card-dog', name: '柴犬二代', image: imageB, createdAt: now, updatedAt: now + 300 }
      ]
    }
  })
  assert.equal(
    revive.body.cards.some((item) => item.id === 'card-dog' && item.name === '柴犬二代'),
    true
  )

  // 校验：非法图片 / 非法 ID / 超长名称
  const badImage = await api('/api/ai/cards/sync', {
    method: 'POST',
    token: state.alice.token,
    json: { cards: [{ id: 'card-x', name: 'x', image: 'data:text/html;base64,AAAA' }] }
  })
  assert.equal(badImage.status, 400)
  const badId = await api('/api/ai/cards/sync', {
    method: 'POST',
    token: state.alice.token,
    json: { cards: [{ id: 'bad id!', name: 'x', image: imageA }] }
  })
  assert.equal(badId.status, 400)
  const tooLongName = await api('/api/ai/cards/sync', {
    method: 'POST',
    token: state.alice.token,
    json: { cards: [{ id: 'card-y', name: 'x'.repeat(41), image: imageA }] }
  })
  assert.equal(tooLongName.status, 400)

  // GET 列表同样按用户隔离
  const list = await api('/api/ai/cards', { token: state.alice.token })
  assert.equal(list.status, 200)
  assert.equal(list.body.cards.length, 2)
  // card-dog 已用更新的时间戳复活，墓碑随之清除
  assert.equal(list.body.tombstones.length, 0)
  const listBob = await api('/api/ai/cards', { token: state.bob.token })
  assert.equal(listBob.body.cards.length, 0)

  const spec = await api('/api/openapi.json')
  assert.ok(spec.body.paths['/api/ai/cards/sync'])
  assert.ok(spec.body.paths['/api/ai/cards'])
})

test('blob 上传校验：文件头、hash、去重、大小上限与用户配额', async () => {
  const nonImage = Buffer.from('not an image at all')
  const rejectedImage = await api(`/api/sync/blobs/${sha256(nonImage)}`, {
    method: 'PUT',
    token: state.bob.token,
    raw: nonImage
  })
  assert.equal(rejectedImage.status, 400)
  assert.equal(rejectedImage.body.code, 'INVALID_IMAGE')

  const png = fakePng('mismatch-check')
  const mismatch = await api(`/api/sync/blobs/${sha256(Buffer.from('other-content'))}`, {
    method: 'PUT',
    token: state.bob.token,
    raw: png
  })
  assert.equal(mismatch.status, 400)
  assert.equal(mismatch.body.code, 'HASH_MISMATCH')

  const emptyUsage = await api('/api/sync/usage', { token: state.bob.token })
  assert.equal(emptyUsage.body.blobs, 0)
  assert.equal(emptyUsage.body.blobBytes, 0)
  assert.equal(emptyUsage.body.quotaBytes, 1048576)

  // 管理员给 bob 单独下调配额
  const setQuota = await api(`/api/admin/users/${state.bob.id}/quota`, {
    method: 'POST',
    token: state.alice.token,
    json: { quotaBytes: 64 }
  })
  assert.equal(setQuota.status, 200)
  assert.equal(setQuota.body.quotaBytes, 64)

  const tooBigForQuota = fakePng('x'.repeat(80))
  const quotaRejected = await api(`/api/sync/blobs/${sha256(tooBigForQuota)}`, {
    method: 'PUT',
    token: state.bob.token,
    raw: tooBigForQuota
  })
  assert.equal(quotaRejected.status, 413)
  assert.equal(quotaRejected.body.code, 'QUOTA_EXCEEDED')

  const small = fakePng('a')
  const smallHash = sha256(small)
  const uploaded = await api(`/api/sync/blobs/${smallHash}`, {
    method: 'PUT',
    token: state.bob.token,
    raw: small
  })
  assert.equal(uploaded.status, 200)
  assert.equal(uploaded.body.size, small.length)
  assert.equal(uploaded.body.deduped, false)

  const reuploaded = await api(`/api/sync/blobs/${smallHash}`, {
    method: 'PUT',
    token: state.bob.token,
    raw: small
  })
  assert.equal(reuploaded.status, 200)
  assert.equal(reuploaded.body.deduped, true)

  const usage = await api('/api/sync/usage', { token: state.bob.token })
  assert.equal(usage.body.blobs, 1)
  assert.equal(usage.body.blobBytes, small.length)
  assert.equal(usage.body.quotaBytes, 64)

  const users = await api('/api/admin/users?q=bob', { token: state.alice.token })
  const bobRow = users.body.items.find((item) => item.id === state.bob.id)
  assert.ok(bobRow)
  assert.equal(bobRow.quotaBytes, 64)
  assert.equal(bobRow.usedBytes, small.length)
  assert.equal(users.body.total, 1)

  const resetQuota = await api(`/api/admin/users/${state.bob.id}/quota`, {
    method: 'POST',
    token: state.alice.token,
    json: { quotaBytes: 0 }
  })
  assert.equal(resetQuota.status, 200)
  const usageAfterReset = await api('/api/sync/usage', { token: state.bob.token })
  assert.equal(usageAfterReset.body.quotaBytes, 1048576)

  // 超过 MAX_BLOB_BYTES 时直接拒绝，不依赖配额
  const oversized = Buffer.alloc(2 * 1024 * 1024 + 1)
  PNG_HEADER.copy(oversized)
  const tooLarge = await api(`/api/sync/blobs/${sha256(oversized)}`, {
    method: 'PUT',
    token: state.bob.token,
    raw: oversized
  })
  assert.equal(tooLarge.status, 413)
  assert.equal(tooLarge.body.code, 'PAYLOAD_TOO_LARGE')
})

test('注册治理：关闭注册、邀请码、人数上限、新用户默认配额与管理员设置', async () => {
  const denied = await api('/api/admin/settings', { token: state.bob.token })
  assert.equal(denied.status, 403)
  assert.equal(denied.body.code, 'ADMIN_REQUIRED')

  const initial = await api('/api/admin/settings', { token: state.alice.token })
  assert.equal(initial.status, 200)
  assert.equal(initial.body.postReview, false)
  assert.equal(initial.body.registrationOpen, true)
  assert.equal(initial.body.registrationInvite, '')
  assert.equal(initial.body.registrationLimit, 0)
  assert.equal(initial.body.newUserQuotaBytes, 0)
  assert.equal(typeof initial.body.defaultQuotaBytes, 'number')

  const emptyUpdate = await api('/api/admin/settings', {
    method: 'POST',
    token: state.alice.token,
    json: {}
  })
  assert.equal(emptyUpdate.status, 400)
  assert.equal(emptyUpdate.body.code, 'INVALID_INPUT')

  await api('/api/admin/settings', {
    method: 'POST',
    token: state.alice.token,
    json: { registrationOpen: false }
  })
  const closed = await api('/api/auth/register', {
    method: 'POST',
    json: { username: 'reg_closed', password: 'reg-pass-123' },
    ip: '10.11.0.1'
  })
  assert.equal(closed.status, 403)
  assert.equal(closed.body.code, 'REGISTRATION_CLOSED')

  const openedWithInvite = await api('/api/admin/settings', {
    method: 'POST',
    token: state.alice.token,
    json: { registrationOpen: true, registrationInvite: 'open-sesame', newUserQuotaBytes: 4096 }
  })
  assert.equal(openedWithInvite.status, 200)
  assert.equal(openedWithInvite.body.registrationOpen, true)
  assert.equal(openedWithInvite.body.registrationInvite, 'open-sesame')
  assert.equal(openedWithInvite.body.newUserQuotaBytes, 4096)

  const noInvite = await api('/api/auth/register', {
    method: 'POST',
    json: { username: 'reg_no_invite', password: 'reg-pass-123' },
    ip: '10.11.0.2'
  })
  assert.equal(noInvite.status, 403)
  assert.equal(noInvite.body.code, 'INVITE_REQUIRED')

  const wrongInvite = await api('/api/auth/register', {
    method: 'POST',
    json: { username: 'reg_wrong_invite', password: 'reg-pass-123', inviteCode: 'nope' },
    ip: '10.11.0.3'
  })
  assert.equal(wrongInvite.status, 403)
  assert.equal(wrongInvite.body.code, 'INVALID_INVITE')

  const invited = await api('/api/auth/register', {
    method: 'POST',
    json: {
      username: 'invited_user',
      password: 'invited-pass-123',
      displayName: '受邀用户',
      inviteCode: 'open-sesame'
    },
    ip: '10.11.0.4'
  })
  assert.equal(invited.status, 200)
  state.invited = { token: invited.body.token, id: invited.body.user.id }
  const invitedUsage = await api('/api/sync/usage', { token: state.invited.token })
  assert.equal(invitedUsage.body.quotaBytes, 4096)

  const limited = await api('/api/admin/settings', {
    method: 'POST',
    token: state.alice.token,
    json: { registrationLimit: 1 }
  })
  assert.equal(limited.status, 200)
  const full = await api('/api/auth/register', {
    method: 'POST',
    json: {
      username: 'reg_over_limit',
      password: 'reg-pass-123',
      inviteCode: 'open-sesame'
    },
    ip: '10.11.0.5'
  })
  assert.equal(full.status, 403)
  assert.equal(full.body.code, 'REGISTRATION_FULL')

  const restored = await api('/api/admin/settings', {
    method: 'POST',
    token: state.alice.token,
    json: { registrationInvite: '', registrationLimit: 0, newUserQuotaBytes: 0 }
  })
  assert.equal(restored.body.registrationInvite, '')
  assert.equal(restored.body.registrationLimit, 0)
  assert.equal(restored.body.newUserQuotaBytes, 0)

  const logs = await api('/api/admin/logs', { token: state.alice.token })
  assert.ok(logs.body.items.some((item) => item.action === 'settings.update'))
  assert.ok(logs.body.items.some((item) => item.action === 'user.quota'))
})

test('Feed 热门排序、标签统计与管理统计扩展字段', async () => {
  const latest = await api('/api/feed?limit=5', { token: state.bob.token })
  assert.equal(latest.status, 200)
  assert.ok(latest.body.items.length >= 1)
  const first = latest.body.items.find((item) => item.id === state.postId)
  assert.ok(first)
  assert.equal(first.itemCount, 1)
  assert.ok(first.coverItemId)

  const popular = await api('/api/feed?sort=popular&limit=5', { token: state.bob.token })
  assert.equal(popular.status, 200)
  assert.ok(popular.body.items.some((item) => item.id === state.postId))
  assert.equal(popular.body.nextOffset, null)

  const tags = await api('/api/tags/popular?limit=10', { token: state.bob.token })
  assert.equal(tags.status, 200)
  const testTag = tags.body.items.find((item) => item.tag === '测试')
  assert.ok(testTag)
  assert.ok(testTag.count >= 1)

  const stats = await api('/api/admin/stats', { token: state.alice.token })
  assert.equal(stats.status, 200)
  assert.equal(typeof stats.body.diskFreeBytes, 'number')
  assert.equal(typeof stats.body.diskTotalBytes, 'number')
  assert.equal(typeof stats.body.storageWarning, 'boolean')
  assert.ok(stats.body.processRssBytes > 0)
  assert.ok(stats.body.uptimeSeconds >= 0)
})

test('管理端批量操作与标签筛选', async () => {
  const created = await api('/api/posts', {
    method: 'POST',
    token: state.alice.token,
    json: {
      title: '批量管理测试帖',
      tags: ['批量标签'],
      assetHashes: [state.alice.hash]
    }
  })
  assert.equal(created.status, 200)
  const postId = created.body.post.id

  const tagged = await api(`/api/admin/posts?tag=${encodeURIComponent('批量标签')}`, {
    token: state.alice.token
  })
  assert.equal(tagged.status, 200)
  assert.ok(tagged.body.items.some((item) => item.id === postId))
  const missing = await api(`/api/admin/posts?tag=${encodeURIComponent('不存在的标签')}`, {
    token: state.alice.token
  })
  assert.ok(!missing.body.items.some((item) => item.id === postId))

  const denied = await api('/api/admin/posts/batch', {
    method: 'POST',
    token: state.bob.token,
    json: { ids: [postId], action: 'hidden' }
  })
  assert.equal(denied.status, 403)
  assert.equal(denied.body.code, 'ADMIN_REQUIRED')

  const empty = await api('/api/admin/posts/batch', {
    method: 'POST',
    token: state.alice.token,
    json: { ids: [], action: 'hidden' }
  })
  assert.equal(empty.status, 400)
  assert.equal(empty.body.code, 'INVALID_INPUT')

  const hidden = await api('/api/admin/posts/batch', {
    method: 'POST',
    token: state.alice.token,
    json: { ids: [postId, postId, 'missing-post-id'], action: 'hidden' }
  })
  assert.equal(hidden.status, 200)
  assert.equal(hidden.body.updated, 1)
  const hiddenDetail = await api(`/api/posts/${postId}`, { token: state.alice.token })
  assert.equal(hiddenDetail.body.post.status, 'hidden')

  const published = await api('/api/admin/posts/batch', {
    method: 'POST',
    token: state.alice.token,
    json: { ids: [postId], action: 'published' }
  })
  assert.equal(published.status, 200)
  assert.equal(published.body.updated, 1)
  const publishedDetail = await api(`/api/posts/${postId}`, { token: state.alice.token })
  assert.equal(publishedDetail.body.post.status, 'published')

  const deleted = await api('/api/admin/posts/batch', {
    method: 'POST',
    token: state.alice.token,
    json: { ids: [postId], action: 'delete' }
  })
  assert.equal(deleted.status, 200)
  assert.equal(deleted.body.deleted, 1)
  const gone = await api(`/api/posts/${postId}`, { token: state.alice.token })
  assert.equal(gone.status, 404)

  const logs = await api('/api/admin/logs', { token: state.alice.token })
  assert.ok(logs.body.items.some((item) => item.action === 'post.batch_delete'))
})

test('用户搜索、关注粉丝与用户主页分页', async () => {
  const created = await api('/api/posts', {
    method: 'POST',
    token: state.alice.token,
    json: {
      title: '关注测试帖子',
      tags: ['关注测试'],
      assetHashes: [state.alice.hash]
    }
  })
  assert.equal(created.status, 200)
  const postId = created.body.post.id

  const searched = await api('/api/users/search?q=ali', { token: state.bob.token })
  assert.equal(searched.status, 200)
  const aliceResult = searched.body.items.find((item) => item.id === state.alice.id)
  assert.ok(aliceResult)
  assert.equal(aliceResult.following, false)
  assert.equal(typeof aliceResult.followersCount, 'number')
  assert.ok(aliceResult.postsCount >= 2)
  const selfSearch = await api('/api/users/search?q=ali', { token: state.alice.token })
  assert.equal(selfSearch.body.items.find((item) => item.id === state.alice.id).isSelf, true)

  const selfFollow = await api(`/api/users/${state.alice.id}/follow`, {
    method: 'POST',
    token: state.alice.token
  })
  assert.equal(selfFollow.status, 400)
  assert.equal(selfFollow.body.code, 'CANNOT_FOLLOW_SELF')

  const follow = await api(`/api/users/${state.alice.id}/follow`, {
    method: 'POST',
    token: state.bob.token
  })
  assert.equal(follow.status, 200)
  assert.equal(follow.body.following, true)
  assert.ok(follow.body.followersCount >= 1)

  const aliceNotes = await api('/api/notifications?limit=10', { token: state.alice.token })
  const followNote = aliceNotes.body.items.find(
    (item) => item.type === 'follow' && item.actor.id === state.bob.id
  )
  assert.ok(followNote)
  assert.ok(followNote.text.includes('关注了你'))
  assert.ok(aliceNotes.body.unreadByGroup.follows >= 1)
  assert.ok(aliceNotes.body.unreadByGroup.all >= 1)
  const onlyFollow = await api('/api/notifications?group=follows&unread=1&limit=10', {
    token: state.alice.token
  })
  assert.ok(onlyFollow.body.items.length >= 1)
  assert.ok(onlyFollow.body.items.every((item) => item.type === 'follow' && item.read === false))
  const onlyComments = await api('/api/notifications?group=comments&limit=10', {
    token: state.alice.token
  })
  assert.ok(onlyComments.body.items.every((item) => item.type !== 'follow'))
  const invalidGroup = await api('/api/notifications?group=bad', { token: state.alice.token })
  assert.equal(invalidGroup.status, 400)

  const followingFeed = await api('/api/feed?scope=following&limit=10', {
    token: state.bob.token
  })
  assert.equal(followingFeed.status, 200)
  assert.ok(followingFeed.body.items.some((item) => item.author.id === state.alice.id))
  const strangerFollowingFeed = await api('/api/feed?scope=following&limit=10', {
    token: state.invited.token
  })
  assert.equal(strangerFollowingFeed.status, 200)
  assert.equal(
    strangerFollowingFeed.body.items.some((item) => item.author.id === state.alice.id),
    false
  )

  const profile = await api(`/api/users/${state.alice.id}?limit=1`, {
    token: state.bob.token
  })
  assert.equal(profile.status, 200)
  assert.equal(profile.body.user.following, true)
  assert.ok(profile.body.user.followersCount >= 1)
  assert.equal(profile.body.posts.length, 1)
  assert.ok(profile.body.nextBefore > 0)
  const profileNext = await api(
    `/api/users/${state.alice.id}?limit=1&before=${profile.body.nextBefore}`,
    { token: state.bob.token }
  )
  assert.equal(profileNext.body.posts.length, 1)
  assert.notEqual(profileNext.body.posts[0].id, profile.body.posts[0].id)

  const followers = await api(`/api/users/${state.alice.id}/connections?type=followers`, {
    token: state.bob.token
  })
  assert.equal(followers.status, 200)
  const bobInFollowers = followers.body.items.find((item) => item.id === state.bob.id)
  assert.ok(bobInFollowers)
  assert.equal(bobInFollowers.isSelf, true)
  const invalidConnections = await api(`/api/users/${state.alice.id}/connections?type=bad`, {
    token: state.bob.token
  })
  assert.equal(invalidConnections.status, 400)

  const authorFeed = await api('/api/feed?q=alice&limit=10', { token: state.bob.token })
  assert.equal(authorFeed.status, 200)
  assert.ok(authorFeed.body.items.some((item) => item.author.id === state.alice.id))

  const unfollow = await api(`/api/users/${state.alice.id}/follow`, {
    method: 'POST',
    token: state.bob.token
  })
  assert.equal(unfollow.body.following, false)
  assert.ok(unfollow.body.followersCount < follow.body.followersCount)
  const aliceNotesAfter = await api('/api/notifications?limit=10', { token: state.alice.token })
  assert.ok(
    !aliceNotesAfter.body.items.some(
      (item) => item.type === 'follow' && item.actor.id === state.bob.id
    )
  )
  const markGroup = await api('/api/notifications/read', {
    method: 'POST',
    token: state.alice.token,
    json: { group: 'comments' }
  })
  assert.equal(markGroup.status, 200)
  assert.equal(typeof markGroup.body.unreadByGroup.comments, 'number')
  assert.equal(markGroup.body.unreadByGroup.comments, 0)
  const followingFeedAfter = await api('/api/feed?scope=following&limit=10', {
    token: state.bob.token
  })
  assert.equal(
    followingFeedAfter.body.items.some((item) => item.author.id === state.alice.id),
    false
  )

  await api('/api/admin/posts/batch', {
    method: 'POST',
    token: state.alice.token,
    json: { ids: [postId], action: 'delete' }
  })
})

test('通知免打扰、分类静音与关注新帖提醒', async () => {
  const defaults = {
    muted: { comments: false, likes: false, follows: false, system: false },
    dnd: { enabled: false, start: '22:00', end: '08:00' }
  }
  const createdIds = []

  // 无效时间格式被拒绝
  const invalidPrefs = await api('/api/notifications/prefs', {
    method: 'POST',
    token: state.alice.token,
    json: { muted: defaults.muted, dnd: { enabled: true, start: '25:00', end: '08:00' } }
  })
  assert.equal(invalidPrefs.status, 400)
  assert.equal(invalidPrefs.body.code, 'INVALID_INPUT')

  // 收件人（alice）静音 likes 后，bob 的点赞不再生成通知
  const mutedSave = await api('/api/notifications/prefs', {
    method: 'POST',
    token: state.alice.token,
    json: { muted: { ...defaults.muted, likes: true }, dnd: defaults.dnd }
  })
  assert.equal(mutedSave.status, 200)
  assert.equal(mutedSave.body.prefs.muted.likes, true)
  const fetchedPrefs = await api('/api/notifications/prefs', { token: state.alice.token })
  assert.equal(fetchedPrefs.body.prefs.muted.likes, true)

  const likePost = await api('/api/posts', {
    method: 'POST',
    token: state.alice.token,
    json: { title: '静音测试帖', tags: ['静音'], assetHashes: [state.alice.hash] }
  })
  assert.equal(likePost.status, 200)
  createdIds.push(likePost.body.post.id)
  await api(`/api/posts/${likePost.body.post.id}/like`, {
    method: 'POST',
    token: state.bob.token
  })
  const aliceLikes = await api('/api/notifications?group=likes&limit=50', {
    token: state.alice.token
  })
  assert.equal(
    aliceLikes.body.items.some(
      (item) => item.type === 'like' && item.postId === likePost.body.post.id
    ),
    false
  )
  await api('/api/notifications/prefs', {
    method: 'POST',
    token: state.alice.token,
    json: defaults
  })

  // bob 关注 alice（默认开启新帖提醒）
  const follow = await api(`/api/users/${state.alice.id}/follow`, {
    method: 'POST',
    token: state.bob.token
  })
  assert.equal(follow.status, 200)
  assert.equal(follow.body.following, true)
  assert.equal(follow.body.notifyPosts, true)

  const newPost = await api('/api/posts', {
    method: 'POST',
    token: state.alice.token,
    json: {
      title: '关注新帖提醒测试',
      description: '提醒预览',
      tags: ['提醒'],
      assetHashes: [state.alice.hash]
    }
  })
  assert.equal(newPost.status, 200)
  createdIds.push(newPost.body.post.id)
  const bobNotes = await api('/api/notifications?group=follows&limit=30', {
    token: state.bob.token
  })
  const followPostNote = bobNotes.body.items.find(
    (item) => item.type === 'follow_post' && item.postId === newPost.body.post.id
  )
  assert.ok(followPostNote)
  assert.ok(followPostNote.text.includes('关注新帖提醒测试'))
  assert.ok(bobNotes.body.unreadByGroup.follows >= 1)

  // 关闭某个作者的新帖提醒后，不再收到该作者的新帖通知
  const patchPrefs = await api(`/api/users/${state.alice.id}/follow`, {
    method: 'PATCH',
    token: state.bob.token,
    json: { notifyPosts: false }
  })
  assert.equal(patchPrefs.status, 200)
  assert.equal(patchPrefs.body.notifyPosts, false)
  const mutedPost = await api('/api/posts', {
    method: 'POST',
    token: state.alice.token,
    json: { title: '关闭新帖提醒测试', assetHashes: [state.alice.hash] }
  })
  assert.equal(mutedPost.status, 200)
  createdIds.push(mutedPost.body.post.id)
  const bobNotesAfterPatch = await api('/api/notifications?group=follows&limit=30', {
    token: state.bob.token
  })
  assert.equal(
    bobNotesAfterPatch.body.items.some(
      (item) => item.type === 'follow_post' && item.postId === mutedPost.body.post.id
    ),
    false
  )

  // 重新打开提醒并设置免打扰时段：通知仍写入库（仅不发实时推送）
  const now = new Date()
  const pad = (value) => String(value).padStart(2, '0')
  const fmtClock = (date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`
  const dndStart = fmtClock(new Date(now.getTime() - 60 * 60 * 1000))
  const dndEnd = fmtClock(new Date(now.getTime() + 60 * 60 * 1000))
  await api(`/api/users/${state.alice.id}/follow`, {
    method: 'PATCH',
    token: state.bob.token,
    json: { notifyPosts: true }
  })
  const dndSave = await api('/api/notifications/prefs', {
    method: 'POST',
    token: state.bob.token,
    json: { muted: defaults.muted, dnd: { enabled: true, start: dndStart, end: dndEnd } }
  })
  assert.equal(dndSave.status, 200)
  assert.equal(dndSave.body.prefs.dnd.enabled, true)
  const dndPost = await api('/api/posts', {
    method: 'POST',
    token: state.alice.token,
    json: { title: '免打扰时段测试', assetHashes: [state.alice.hash] }
  })
  assert.equal(dndPost.status, 200)
  createdIds.push(dndPost.body.post.id)
  const bobNotesDnd = await api('/api/notifications?group=follows&limit=30', {
    token: state.bob.token
  })
  assert.ok(
    bobNotesDnd.body.items.some(
      (item) => item.type === 'follow_post' && item.postId === dndPost.body.post.id
    )
  )

  // 关注分类静音：不再生成 follow_post
  await api('/api/notifications/prefs', {
    method: 'POST',
    token: state.bob.token,
    json: { muted: { ...defaults.muted, follows: true }, dnd: defaults.dnd }
  })
  const mutedFollowsPost = await api('/api/posts', {
    method: 'POST',
    token: state.alice.token,
    json: { title: '关注静音测试', assetHashes: [state.alice.hash] }
  })
  assert.equal(mutedFollowsPost.status, 200)
  createdIds.push(mutedFollowsPost.body.post.id)
  const bobNotesMutedFollows = await api('/api/notifications?group=follows&limit=30', {
    token: state.bob.token
  })
  assert.equal(
    bobNotesMutedFollows.body.items.some(
      (item) => item.type === 'follow_post' && item.postId === mutedFollowsPost.body.post.id
    ),
    false
  )

  // 清理：恢复偏好、取消关注、删除测试帖
  await api('/api/notifications/prefs', {
    method: 'POST',
    token: state.bob.token,
    json: defaults
  })
  await api(`/api/users/${state.alice.id}/follow`, { method: 'POST', token: state.bob.token })
  for (const id of createdIds) {
    await api(`/api/posts/${id}`, { method: 'DELETE', token: state.alice.token })
  }
})

test('帖子草稿、关注分组与作者时间筛选', async () => {
  const groupCreate = await api('/api/follow-groups', {
    method: 'POST',
    token: state.bob.token,
    json: { name: '好友' }
  })
  assert.equal(groupCreate.status, 200)
  const groupId = groupCreate.body.group.id
  const duplicate = await api('/api/follow-groups', {
    method: 'POST',
    token: state.bob.token,
    json: { name: '好友' }
  })
  assert.equal(duplicate.status, 409)
  assert.equal(duplicate.body.code, 'GROUP_EXISTS')

  const follow = await api(`/api/users/${state.alice.id}/follow`, {
    method: 'POST',
    token: state.bob.token,
    json: { groupId, notifyPosts: true }
  })
  assert.equal(follow.status, 200)
  assert.equal(follow.body.following, true)
  assert.equal(follow.body.groupId, groupId)
  const profile = await api(`/api/users/${state.alice.id}`, { token: state.bob.token })
  assert.equal(profile.body.user.groupId, groupId)
  assert.equal(profile.body.user.notifyPosts, true)
  const groups = await api('/api/follow-groups', { token: state.bob.token })
  assert.ok(groups.body.items.some((item) => item.id === groupId && item.count === 1))

  // 未关注时不能修改关注设置
  const notFollowing = await api(`/api/users/${state.invited.id}/follow`, {
    method: 'PATCH',
    token: state.bob.token,
    json: { notifyPosts: false }
  })
  assert.equal(notFollowing.status, 400)
  assert.equal(notFollowing.body.code, 'NOT_FOLLOWING')

  // 草稿：仅作者可见，不进入 Feed 与管理列表
  const draft = await api('/api/posts', {
    method: 'POST',
    token: state.alice.token,
    json: {
      title: '草稿测试帖',
      tags: ['草稿'],
      assetHashes: [state.alice.hash],
      draft: true
    }
  })
  assert.equal(draft.status, 200)
  assert.equal(draft.body.post.status, 'draft')
  const draftId = draft.body.post.id
  const hiddenFromBob = await api(`/api/posts/${draftId}`, { token: state.bob.token })
  assert.equal(hiddenFromBob.status, 404)
  const adminList = await api('/api/admin/posts?limit=30', { token: state.alice.token })
  assert.equal(adminList.body.items.some((item) => item.id === draftId), false)
  const myPosts = await api('/api/my/posts', { token: state.alice.token })
  assert.ok(myPosts.body.items.some((item) => item.id === draftId && item.status === 'draft'))
  const draftFeed = await api('/api/feed?limit=30', { token: state.alice.token })
  assert.equal(draftFeed.body.items.some((item) => item.id === draftId), false)

  const published = await api(`/api/posts/${draftId}/publish`, {
    method: 'POST',
    token: state.alice.token
  })
  assert.equal(published.status, 200)
  assert.equal(published.body.status, 'published')
  const publishedAgain = await api(`/api/posts/${draftId}/publish`, {
    method: 'POST',
    token: state.alice.token
  })
  assert.equal(publishedAgain.status, 400)
  assert.equal(publishedAgain.body.code, 'NOT_DRAFT')

  // 关注分组筛选
  const groupedFeed = await api(`/api/feed?scope=following&group=${groupId}&limit=30`, {
    token: state.bob.token
  })
  assert.equal(groupedFeed.status, 200)
  assert.ok(groupedFeed.body.items.some((item) => item.id === draftId))
  const emptyGroupFeed = await api('/api/feed?scope=following&group=missing-group&limit=30', {
    token: state.bob.token
  })
  assert.equal(emptyGroupFeed.body.items.length, 0)

  // 作者 / 时间筛选（同时验证管理端）
  const byAuthor = await api('/api/feed?author=alice&limit=30', { token: state.bob.token })
  assert.equal(byAuthor.status, 200)
  assert.ok(byAuthor.body.items.length >= 1)
  assert.ok(byAuthor.body.items.every((item) => item.author.id === state.alice.id))
  const byUnknownAuthor = await api('/api/feed?author=nobody-xyz', { token: state.bob.token })
  assert.equal(byUnknownAuthor.body.items.length, 0)
  const futureFeed = await api(`/api/feed?from=${Date.now() + 60000}`, {
    token: state.bob.token
  })
  assert.equal(futureFeed.body.items.length, 0)
  const pastFeed = await api(`/api/feed?to=${Date.now() - 60000}`, { token: state.bob.token })
  assert.equal(pastFeed.body.items.length, 0)
  const recentFeed = await api(
    `/api/feed?author=alice&from=${Date.now() - 10 * 60 * 1000}&to=${Date.now() + 60000}&limit=30`,
    { token: state.bob.token }
  )
  assert.ok(recentFeed.body.items.some((item) => item.id === draftId))
  const adminFiltered = await api(
    `/api/admin/posts?author=alice&from=${Date.now() - 10 * 60 * 1000}&limit=30`,
    { token: state.alice.token }
  )
  assert.ok(adminFiltered.body.items.some((item) => item.id === draftId))
  assert.ok(adminFiltered.body.items.every((item) => item.author.id === state.alice.id))

  // 批量接口上限提高到 1000：201 个不存在的 id 不再触发 400
  const manyIds = Array.from({ length: 201 }, (_, index) => `missing-${index}`)
  const manyResult = await api('/api/admin/posts/batch', {
    method: 'POST',
    token: state.alice.token,
    json: { ids: manyIds, action: 'hidden' }
  })
  assert.equal(manyResult.status, 200)
  assert.equal(manyResult.body.updated, 0)
  assert.equal(manyResult.body.notFound, 201)

  // 删除分组后关注回到未分组
  const removedGroup = await api(`/api/follow-groups/${groupId}`, {
    method: 'DELETE',
    token: state.bob.token
  })
  assert.equal(removedGroup.status, 200)
  const profileAfter = await api(`/api/users/${state.alice.id}`, { token: state.bob.token })
  assert.equal(profileAfter.body.user.groupId, null)

  // 清理
  await api(`/api/users/${state.alice.id}/follow`, { method: 'POST', token: state.bob.token })
  await api(`/api/posts/${draftId}`, { method: 'DELETE', token: state.alice.token })
})

test('官方账号、置顶、系列聚合与 FTS5 全文搜索', async () => {
  const bobHash = await uploadAssetFor(state.bob.token, 'official', state.bob.id)
  const createdIds = []

  // 官方账号切换与展示
  const officialOn = await api(`/api/admin/users/${state.bob.id}/official`, {
    method: 'POST',
    token: state.alice.token,
    json: { official: true }
  })
  assert.equal(officialOn.status, 200)
  assert.equal(officialOn.body.official, true)
  const adminUsers = await api('/api/admin/users?q=bob', { token: state.alice.token })
  assert.equal(adminUsers.body.items.find((item) => item.id === state.bob.id).official, true)
  const bobProfile = await api(`/api/users/${state.bob.id}`, { token: state.alice.token })
  assert.equal(bobProfile.body.user.official, true)
  const searchUsers = await api('/api/users/search?q=bob', { token: state.alice.token })
  assert.equal(searchUsers.body.items.find((item) => item.id === state.bob.id).official, true)

  const officialPost = await api('/api/posts', {
    method: 'POST',
    token: state.bob.token,
    json: {
      title: '官方预设测试帖',
      description: '官方账号发布的预设',
      tags: ['官方预设'],
      series: '测试系列',
      assetHashes: [bobHash]
    }
  })
  assert.equal(officialPost.status, 200)
  assert.equal(officialPost.body.post.status, 'published')
  assert.equal(officialPost.body.post.author.official, true)
  assert.equal(officialPost.body.post.series, '测试系列')
  const officialPostId = officialPost.body.post.id
  createdIds.push(officialPostId)

  const pinPost = await api('/api/posts', {
    method: 'POST',
    token: state.alice.token,
    json: {
      title: '置顶预设测试帖',
      tags: ['置顶测试'],
      series: '测试系列',
      assetHashes: [state.alice.hash]
    }
  })
  assert.equal(pinPost.status, 200)
  const pinPostId = pinPost.body.post.id
  createdIds.push(pinPostId)
  const pinned = await api(`/api/admin/posts/${pinPostId}/pin`, {
    method: 'POST',
    token: state.alice.token,
    json: { pinned: true }
  })
  assert.equal(pinned.status, 200)
  assert.equal(pinned.body.pinned, true)
  const deniedPin = await api(`/api/admin/posts/${pinPostId}/pin`, {
    method: 'POST',
    token: state.bob.token,
    json: { pinned: true }
  })
  assert.equal(deniedPin.status, 403)

  // 官方预设专区：置顶在前，包含官方账号帖子
  const officialFeed = await api('/api/feed?scope=official&limit=30', {
    token: state.bob.token
  })
  assert.equal(officialFeed.status, 200)
  const officialIds = officialFeed.body.items.map((item) => item.id)
  assert.ok(officialIds.includes(pinPostId))
  assert.ok(officialIds.includes(officialPostId))
  assert.ok(officialIds.indexOf(pinPostId) < officialIds.indexOf(officialPostId))
  assert.equal(officialFeed.body.items.find((item) => item.id === pinPostId).pinned, true)

  // 系列筛选与发现聚合
  const seriesFeed = await api(`/api/feed?series=${encodeURIComponent('测试系列')}&limit=30`, {
    token: state.bob.token
  })
  assert.equal(seriesFeed.status, 200)
  assert.ok(seriesFeed.body.items.length >= 2)
  assert.ok(seriesFeed.body.items.every((item) => item.series === '测试系列'))
  const discover = await api('/api/discover?limit=10', { token: state.bob.token })
  assert.equal(discover.status, 200)
  assert.ok(discover.body.tags.some((item) => item.tag === '官方预设'))
  const seriesAgg = discover.body.series.find((item) => item.series === '测试系列')
  assert.ok(seriesAgg)
  assert.ok(seriesAgg.count >= 2)
  const bobAgg = discover.body.authors.find((item) => item.id === state.bob.id)
  assert.ok(bobAgg)
  assert.equal(bobAgg.official, true)
  assert.ok(bobAgg.postsCount >= 1)

  // FTS5 全文搜索：>=3 字符命中标题/描述/标签/系列，修改标题后索引同步更新，短词回退 LIKE
  const ftsPost = await api('/api/posts', {
    method: 'POST',
    token: state.bob.token,
    json: {
      title: '初版标题猫猫',
      description: '用于全文索引测试的唯一描述',
      tags: ['索引标签'],
      series: '索引系列',
      assetHashes: [bobHash]
    }
  })
  assert.equal(ftsPost.status, 200)
  const ftsId = ftsPost.body.post.id
  createdIds.push(ftsId)
  const foundByTitle = await api(`/api/feed?q=${encodeURIComponent('初版标题猫')}&limit=20`, {
    token: state.alice.token
  })
  assert.ok(foundByTitle.body.items.some((item) => item.id === ftsId))
  const foundByDescription = await api(`/api/feed?q=${encodeURIComponent('唯一描述')}&limit=20`, {
    token: state.alice.token
  })
  assert.ok(foundByDescription.body.items.some((item) => item.id === ftsId))
  const foundBySeries = await api(`/api/feed?q=${encodeURIComponent('索引系列')}&limit=20`, {
    token: state.alice.token
  })
  assert.ok(foundBySeries.body.items.some((item) => item.id === ftsId))

  const patched = await api(`/api/posts/${ftsId}`, {
    method: 'PATCH',
    token: state.bob.token,
    json: {
      title: '更新标题狗狗',
      description: '用于全文索引测试的唯一描述',
      tags: ['索引标签'],
      series: '索引系列'
    }
  })
  assert.equal(patched.status, 200)
  const afterPatch = await api(`/api/feed?q=${encodeURIComponent('更新标题狗')}&limit=20`, {
    token: state.alice.token
  })
  assert.ok(afterPatch.body.items.some((item) => item.id === ftsId))
  const oldTitleGone = await api(`/api/feed?q=${encodeURIComponent('初版标题猫')}&limit=20`, {
    token: state.alice.token
  })
  assert.equal(oldTitleGone.body.items.some((item) => item.id === ftsId), false)
  const shortQuery = await api(`/api/feed?q=${encodeURIComponent('狗')}&limit=20`, {
    token: state.alice.token
  })
  assert.ok(shortQuery.body.items.some((item) => item.id === ftsId))

  // 管理统计含定时 / 官方统计字段
  const stats = await api('/api/admin/stats', { token: state.alice.token })
  assert.equal(typeof stats.body.scheduledPosts, 'number')
  assert.equal(typeof stats.body.officialUsers, 'number')
  assert.ok(stats.body.officialUsers >= 1)

  // 清理
  await api(`/api/admin/posts/${pinPostId}/pin`, {
    method: 'POST',
    token: state.alice.token,
    json: { pinned: false }
  })
  await api(`/api/admin/users/${state.bob.id}/official`, {
    method: 'POST',
    token: state.alice.token,
    json: { official: false }
  })
  for (const id of createdIds) {
    await api(`/api/posts/${id}`, { method: 'DELETE', token: state.alice.token })
  }
})

test('定时发布：创建、取消、立即发布与到点自动公开', async () => {
  const createdIds = []
  const draft = await api('/api/posts', {
    method: 'POST',
    token: state.alice.token,
    json: {
      title: '定时发布草稿测试',
      tags: ['定时'],
      assetHashes: [state.alice.hash],
      draft: true
    }
  })
  assert.equal(draft.status, 200)
  const scheduledId = draft.body.post.id
  createdIds.push(scheduledId)
  assert.equal(draft.body.post.status, 'draft')

  const pastSchedule = await api(`/api/posts/${scheduledId}/schedule`, {
    method: 'POST',
    token: state.alice.token,
    json: { scheduledAt: Date.now() - 60000 }
  })
  assert.equal(pastSchedule.status, 400)
  assert.equal(pastSchedule.body.code, 'INVALID_INPUT')

  const futureTime = Date.now() + 900
  const scheduled = await api(`/api/posts/${scheduledId}/schedule`, {
    method: 'POST',
    token: state.alice.token,
    json: { scheduledAt: futureTime }
  })
  assert.equal(scheduled.status, 200)
  assert.equal(scheduled.body.status, 'scheduled')
  assert.equal(scheduled.body.scheduledAt, futureTime)

  const scheduledDetail = await api(`/api/posts/${scheduledId}`, { token: state.alice.token })
  assert.equal(scheduledDetail.body.post.status, 'scheduled')
  assert.equal(scheduledDetail.body.post.scheduledAt, futureTime)
  const scheduledOther = await api(`/api/posts/${scheduledId}`, { token: state.bob.token })
  assert.equal(scheduledOther.status, 404)
  const adminDefaultList = await api('/api/admin/posts?limit=30', { token: state.alice.token })
  assert.equal(adminDefaultList.body.items.some((item) => item.id === scheduledId), false)
  const feedBefore = await api('/api/feed?limit=30', { token: state.alice.token })
  assert.equal(feedBefore.body.items.some((item) => item.id === scheduledId), false)
  const myBefore = await api('/api/my/posts', { token: state.alice.token })
  assert.ok(
    myBefore.body.items.some(
      (item) =>
        item.id === scheduledId && item.status === 'scheduled' && item.scheduledAt === futureTime
    )
  )

  // 到点后由调度器自动发布并通知作者
  const duePublished = await waitFor(async () => {
    const detail = await api(`/api/posts/${scheduledId}`, { token: state.alice.token })
    return detail.body?.post?.status === 'published'
  })
  assert.equal(duePublished, true, '定时帖子到点后未自动发布')
  const afterDue = await api(`/api/posts/${scheduledId}`, { token: state.alice.token })
  assert.equal(afterDue.body.post.scheduledAt, null)
  const afterFeed = await api('/api/feed?limit=30', { token: state.alice.token })
  assert.ok(afterFeed.body.items.some((item) => item.id === scheduledId))
  const authorNotes = await api('/api/notifications?group=system&limit=30', {
    token: state.alice.token
  })
  assert.ok(
    authorNotes.body.items.some(
      (item) => item.type === 'system' && item.text.includes('定时发布草稿测试')
    )
  )

  // 直接创建定时帖子 + 取消定时回到草稿 + 立即发布
  const direct = await api('/api/posts', {
    method: 'POST',
    token: state.alice.token,
    json: {
      title: '直接定时发布测试',
      tags: ['定时'],
      assetHashes: [state.alice.hash],
      scheduledAt: Date.now() + 10 * 60 * 1000
    }
  })
  assert.equal(direct.status, 200)
  assert.equal(direct.body.post.status, 'scheduled')
  const directId = direct.body.post.id
  createdIds.push(directId)
  const pastCreate = await api('/api/posts', {
    method: 'POST',
    token: state.alice.token,
    json: {
      title: '过去时间定时应失败',
      assetHashes: [state.alice.hash],
      scheduledAt: Date.now() - 1000
    }
  })
  assert.equal(pastCreate.status, 400)

  const cancelled = await api(`/api/posts/${directId}/schedule`, {
    method: 'POST',
    token: state.alice.token,
    json: { scheduledAt: null }
  })
  assert.equal(cancelled.status, 200)
  assert.equal(cancelled.body.status, 'draft')
  const cancelledDetail = await api(`/api/posts/${directId}`, { token: state.alice.token })
  assert.equal(cancelledDetail.body.post.status, 'draft')
  assert.equal(cancelledDetail.body.post.scheduledAt, null)

  const rescheduled = await api(`/api/posts/${directId}/schedule`, {
    method: 'POST',
    token: state.alice.token,
    json: { scheduledAt: Date.now() + 10 * 60 * 1000 }
  })
  assert.equal(rescheduled.body.status, 'scheduled')
  const forbidden = await api(`/api/posts/${directId}/publish`, {
    method: 'POST',
    token: state.bob.token
  })
  assert.ok(forbidden.status === 403 || forbidden.status === 404)
  const immediate = await api(`/api/posts/${directId}/publish`, {
    method: 'POST',
    token: state.alice.token
  })
  assert.equal(immediate.status, 200)
  assert.equal(immediate.body.status, 'published')
  assert.equal(immediate.body.post.scheduledAt, null)

  // 清理
  for (const id of createdIds) {
    await api(`/api/posts/${id}`, { method: 'DELETE', token: state.alice.token })
  }
})

test('分享页 SEO、二维码与预设包元数据', async () => {
  const created = await api('/api/posts', {
    method: 'POST',
    token: state.alice.token,
    json: {
      title: '分享 SEO 测试帖',
      description: '用于测试公开分享页的 SEO 与二维码',
      tags: ['分享测试'],
      series: '分享系列',
      assetHashes: [state.alice.hash]
    }
  })
  assert.equal(created.status, 200)
  const postId = created.body.post.id

  const detail = await api(`/api/posts/${postId}`, { token: state.alice.token })
  const itemId = detail.body.post.items[0].id

  const share = await fetch(`${base}/share/${postId}`)
  assert.equal(share.status, 200)
  assert.ok(String(share.headers.get('content-type')).includes('text/html'))
  const html = await share.text()
  assert.ok(html.includes('type="application/ld+json"'))
  assert.ok(html.includes('"@type":"SocialMediaPosting"'))
  assert.ok(html.includes('分享 SEO 测试帖'))
  assert.ok(html.includes('name="robots" content="index,follow"'))
  assert.ok(html.includes('property="og:image"'))
  assert.ok(html.includes('name="twitter:card"'))
  assert.ok(html.includes(`/share/${postId}/qr.svg`))
  assert.ok(html.includes('复制分享文案'))
  assert.ok(html.includes('复制链接'))

  const qr = await fetch(`${base}/share/${postId}/qr.svg`)
  assert.equal(qr.status, 200)
  assert.ok(String(qr.headers.get('content-type')).includes('image/svg+xml'))
  const qrText = await qr.text()
  assert.ok(qrText.includes('<svg'))

  const robots = await fetch(`${base}/robots.txt`)
  assert.equal(robots.status, 200)
  const robotsText = await robots.text()
  assert.ok(robotsText.includes('Sitemap:'))
  assert.ok(robotsText.includes('Allow: /share/'))

  const sitemap = await fetch(`${base}/sitemap.xml`)
  assert.equal(sitemap.status, 200)
  const sitemapText = await sitemap.text()
  assert.ok(sitemapText.includes(`/share/${postId}`))
  assert.ok(sitemapText.includes('<lastmod>'))

  const versionedImage = await fetch(`${base}/share/${postId}/image/${itemId}?v=123`)
  assert.equal(versionedImage.status, 200)
  assert.ok(String(versionedImage.headers.get('cache-control')).includes('immutable'))
  const plainImage = await fetch(`${base}/share/${postId}/image/${itemId}`)
  assert.ok(String(plainImage.headers.get('cache-control')).includes('max-age=3600'))

  const beforeVersion = html.match(/\/share\/[^"']*\/image\/[^"']*\?v=(\d+)/)?.[1]
  assert.ok(beforeVersion)
  const edited = await api(`/api/posts/${postId}`, {
    method: 'PATCH',
    token: state.alice.token,
    json: {
      title: '分享 SEO 测试帖（已编辑）',
      description: '编辑后 updated_at 变化，分享页与图片版本随之刷新',
      tags: ['分享测试'],
      series: '分享系列'
    }
  })
  assert.equal(edited.status, 200)
  const shareAfterEdit = await (await fetch(`${base}/share/${postId}`)).text()
  const afterVersion = shareAfterEdit.match(/\/share\/[^"']*\/image\/[^"']*\?v=(\d+)/)?.[1]
  assert.ok(afterVersion)
  assert.notEqual(afterVersion, beforeVersion)

  // 预设包 manifest 带来源帖子元数据与分享链接
  const pkgResponse = await fetch(`${base}/api/posts/${postId}/package`, {
    headers: { Authorization: `Bearer ${state.bob.token}` }
  })
  assert.equal(pkgResponse.status, 200)
  const pkgBytes = new Uint8Array(await pkgResponse.arrayBuffer())
  const { unzipSync, strFromU8 } = await import('fflate')
  const files = unzipSync(pkgBytes)
  const manifest = JSON.parse(strFromU8(files['manifest.json']))
  assert.equal(manifest.app, 'HappyEmoji')
  assert.equal(manifest.post.id, postId)
  assert.equal(manifest.post.title, '分享 SEO 测试帖（已编辑）')
  assert.equal(manifest.post.series, '分享系列')
  assert.equal(manifest.post.author.id, state.alice.id)
  assert.ok(manifest.post.shareUrl.includes(`/share/${postId}`))
  assert.ok(manifest.assets.length >= 1)

  // 隐藏后分享页与二维码均失效
  await api(`/api/admin/posts/${postId}/status`, {
    method: 'POST',
    token: state.alice.token,
    json: { status: 'hidden' }
  })
  const hiddenShare = await fetch(`${base}/share/${postId}`)
  assert.equal(hiddenShare.status, 404)
  const hiddenQr = await fetch(`${base}/share/${postId}/qr.svg`)
  assert.equal(hiddenQr.status, 404)

  await api(`/api/posts/${postId}`, { method: 'DELETE', token: state.alice.token })
})

test('合集父子层级与手动顺序：同步清单与元数据更新', async () => {
  const registered = await api('/api/auth/register', {
    method: 'POST',
    json: { username: 'tree_user', password: 'tree-pass-123' },
    ip: '10.12.0.1'
  })
  assert.equal(registered.status, 200)
  const token = registered.body.token
  const now = Date.now()
  const created = await api('/api/sync/metadata', {
    method: 'POST',
    token,
    json: {
      assets: [],
      collections: [
        { id: 'tree-root', name: '猫猫', createdAt: now, parentId: null },
        { id: 'tree-child', name: '震惊', createdAt: now + 1, parentId: 'tree-root' }
      ],
      tombstones: []
    }
  })
  assert.equal(created.status, 200)
  assert.equal(created.body.collections, 2)
  const manifest = await api('/api/sync/manifest?since=0', { token })
  assert.equal(manifest.status, 200)
  assert.equal(manifest.body.collections.length, 2)
  const root = manifest.body.collections.find((item) => item.id === 'tree-root')
  const child = manifest.body.collections.find((item) => item.id === 'tree-child')
  assert.equal(root.parentId, null)
  assert.equal(child.parentId, 'tree-root')

  // 把子合集移到顶层并改名；重复提交相同内容不重复计变更
  const moved = await api('/api/sync/metadata', {
    method: 'POST',
    token,
    json: {
      assets: [],
      collections: [{ id: 'tree-child', name: '震惊合集', createdAt: now + 1, parentId: null }],
      tombstones: []
    }
  })
  assert.equal(moved.status, 200)
  assert.equal(moved.body.collections, 1)
  const after = await api('/api/sync/manifest?since=0', { token })
  const movedChild = after.body.collections.find((item) => item.id === 'tree-child')
  assert.equal(movedChild.name, '震惊合集')
  assert.equal(movedChild.parentId, null)
  const same = await api('/api/sync/metadata', {
    method: 'POST',
    token,
    json: {
      assets: [],
      collections: [{ id: 'tree-child', name: '震惊合集', createdAt: now + 1, parentId: null }],
      tombstones: []
    }
  })
  assert.equal(same.status, 200)
  assert.equal(same.body.collections, 0)

  // 资产手动顺序：随元数据同步、进入清单，并能被后续更新覆盖
  const orderHash = await uploadAssetFor(token, 'order', 'tree-owner')
  const beforeOrder = await api('/api/sync/manifest?since=0', { token })
  const orderAsset = beforeOrder.body.assets.find((item) => item.hash === orderHash)
  assert.ok(orderAsset)
  assert.equal(orderAsset.manualOrder, undefined)
  const setOrder = await api('/api/sync/metadata', {
    method: 'POST',
    token,
    json: {
      assets: [{ ...orderAsset, manualOrder: 2048, updatedAt: orderAsset.updatedAt + 1000 }],
      collections: [],
      tombstones: []
    }
  })
  assert.equal(setOrder.status, 200)
  assert.equal(setOrder.body.updated, 1)
  const afterOrder = await api('/api/sync/manifest?since=0', { token })
  assert.equal(
    afterOrder.body.assets.find((item) => item.hash === orderHash).manualOrder,
    2048
  )
  const moveOrder = await api('/api/sync/metadata', {
    method: 'POST',
    token,
    json: {
      assets: [
        {
          ...orderAsset,
          manualOrder: 512,
          updatedAt: orderAsset.updatedAt + 2000
        }
      ],
      collections: [],
      tombstones: []
    }
  })
  assert.equal(moveOrder.status, 200)
  assert.equal(moveOrder.body.updated, 1)
  const finalOrder = await api('/api/sync/manifest?since=0', { token })
  assert.equal(
    finalOrder.body.assets.find((item) => item.hash === orderHash).manualOrder,
    512
  )
})

test('梗百科：新建、搜索、筛选、关联帖子与修订历史', async () => {
  const postCreated = await api('/api/posts', {
    method: 'POST',
    token: state.alice.token,
    json: {
      title: '猫猫震惊关联测试帖',
      description: '用于梗百科关联测试',
      tags: ['关联测试', '猫'],
      assetHashes: [state.alice.hash]
    }
  })
  assert.equal(postCreated.status, 200)
  const postId = postCreated.body.post.id

  const anonymous = await api('/api/wiki/entries')
  assert.equal(anonymous.status, 401)

  const created = await api('/api/wiki/entries', {
    method: 'POST',
    token: state.bob.token,
    json: {
      name: '猫猫震惊',
      aliases: ['震惊猫', '猫猫呆住', '猫猫震惊'],
      definition: '表示非常震惊，震惊到一时说不出话',
      origin: '来自猫猫表情包',
      usageText: '看到离谱消息时发猫猫震惊',
      category: '猫猫梗',
      tags: ['猫', '震惊', '震惊'],
      postIds: [postId]
    }
  })
  assert.equal(created.status, 200)
  const entry = created.body.entry
  assert.equal(entry.name, '猫猫震惊')
  assert.deepEqual(entry.aliases, ['震惊猫', '猫猫呆住'])
  assert.deepEqual(entry.tags, ['猫', '震惊'])
  assert.equal(entry.postCount, 1)
  assert.equal(entry.relatedPosts[0].id, postId)
  assert.equal(entry.revisionCount, 1)
  assert.equal(entry.locked, false)
  assert.equal(entry.createdBy.id, state.bob.id)
  const entryId = entry.id

  const duplicate = await api('/api/wiki/entries', {
    method: 'POST',
    token: state.bob.token,
    json: { name: '猫猫震惊', definition: '重复词条应失败' }
  })
  assert.equal(duplicate.status, 409)
  assert.equal(duplicate.body.code, 'WIKI_NAME_EXISTS')

  const invalidRef = await api('/api/wiki/entries', {
    method: 'POST',
    token: state.bob.token,
    json: { name: '无效关联词条', definition: '关联帖子不存在', postIds: ['missing-post-id'] }
  })
  assert.equal(invalidRef.status, 400)
  assert.equal(invalidRef.body.code, 'INVALID_POST_REFS')

  const invalidInput = await api('/api/wiki/entries', {
    method: 'POST',
    token: state.alice.token,
    json: { name: '缺少释义', definition: '' }
  })
  assert.equal(invalidInput.status, 400)
  assert.equal(invalidInput.body.code, 'INVALID_INPUT')

  const second = await api('/api/wiki/entries', {
    method: 'POST',
    token: state.alice.token,
    json: {
      name: '打工人叹气',
      aliases: ['打工叹气'],
      definition: '表示上班很累，但还要继续搬砖',
      origin: '职场日常',
      category: '职场梗',
      tags: ['打工', '叹气']
    }
  })
  assert.equal(second.status, 200)
  const secondId = second.body.entry.id

  // FTS5 全文搜索：>=3 字符命中释义 / 用法 / 别名，短词回退 LIKE
  const byDefinition = await api(`/api/wiki/entries?q=${encodeURIComponent('说不出话')}`, {
    token: state.bob.token
  })
  assert.ok(byDefinition.body.items.some((item) => item.id === entryId))
  assert.equal(byDefinition.body.items.some((item) => item.id === secondId), false)
  const byUsage = await api(`/api/wiki/entries?q=${encodeURIComponent('离谱消息')}`, {
    token: state.bob.token
  })
  assert.ok(byUsage.body.items.some((item) => item.id === entryId))
  const byAlias = await api(`/api/wiki/entries?q=${encodeURIComponent('猫猫呆住')}`, {
    token: state.bob.token
  })
  assert.ok(byAlias.body.items.some((item) => item.id === entryId))
  const shortQuery = await api(`/api/wiki/entries?q=${encodeURIComponent('猫')}`, {
    token: state.bob.token
  })
  assert.ok(shortQuery.body.items.some((item) => item.id === entryId))
  assert.equal(shortQuery.body.items.some((item) => item.id === secondId), false)

  // 分类 / 标签 / 关联帖子筛选与分页
  const byCategory = await api(`/api/wiki/entries?category=${encodeURIComponent('猫猫梗')}`, {
    token: state.bob.token
  })
  assert.deepEqual(
    byCategory.body.items.map((item) => item.id),
    [entryId]
  )
  const byTag = await api(`/api/wiki/entries?tag=${encodeURIComponent('震惊')}`, {
    token: state.bob.token
  })
  assert.ok(byTag.body.items.some((item) => item.id === entryId))
  const byPost = await api(`/api/wiki/entries?postId=${postId}`, { token: state.bob.token })
  assert.ok(byPost.body.items.some((item) => item.id === entryId))
  const page = await api('/api/wiki/entries?limit=1&sort=created', { token: state.bob.token })
  assert.equal(page.body.items.length, 1)
  assert.equal(page.body.total, 2)
  assert.equal(page.body.nextOffset, 1)
  assert.ok(page.body.categories.some((item) => item.category === '猫猫梗'))
  assert.ok(page.body.tags.some((item) => item.tag === '猫'))
  const page2 = await api('/api/wiki/entries?limit=1&offset=1&sort=created', {
    token: state.bob.token
  })
  assert.equal(page2.body.items.length, 1)
  assert.notEqual(page2.body.items[0].id, page.body.items[0].id)

  const detail = await api(`/api/wiki/entries/${entryId}`, { token: state.bob.token })
  assert.equal(detail.status, 200)
  assert.equal(detail.body.entry.definition, '表示非常震惊，震惊到一时说不出话')
  assert.equal(detail.body.entry.relatedPosts[0].title, '猫猫震惊关联测试帖')
  assert.equal(detail.body.entry.relatedPosts[0].coverItemId !== null, true)

  const revisions = await api(`/api/wiki/entries/${entryId}/revisions`, {
    token: state.bob.token
  })
  assert.equal(revisions.status, 200)
  assert.equal(revisions.body.items.length, 1)
  assert.equal(revisions.body.items[0].summary, '创建词条')
  assert.equal(revisions.body.items[0].editor.name, '鲍勃')
  assert.deepEqual(revisions.body.items[0].snapshot.postIds, [postId])

  const renameConflict = await api(`/api/wiki/entries/${entryId}`, {
    method: 'PATCH',
    token: state.bob.token,
    json: { name: '打工人叹气' }
  })
  assert.equal(renameConflict.status, 409)

  const edited = await api(`/api/wiki/entries/${entryId}`, {
    method: 'PATCH',
    token: state.bob.token,
    json: {
      definition: '更新后的释义：表示震惊到说不出话',
      tags: ['猫', '震惊', '无语'],
      postIds: [],
      summary: '补充释义并移除关联'
    }
  })
  assert.equal(edited.status, 200)
  assert.equal(edited.body.entry.definition, '更新后的释义：表示震惊到说不出话')
  assert.deepEqual(edited.body.entry.tags, ['猫', '震惊', '无语'])
  assert.equal(edited.body.entry.postCount, 0)
  assert.equal(edited.body.entry.relatedPosts.length, 0)
  assert.equal(edited.body.entry.revisionCount, 2)

  const revisionsAfter = await api(`/api/wiki/entries/${entryId}/revisions`, {
    token: state.bob.token
  })
  assert.equal(revisionsAfter.body.items.length, 2)
  assert.equal(revisionsAfter.body.items[0].summary, '补充释义并移除关联')
  assert.equal(revisionsAfter.body.items[1].summary, '创建词条')

  const newSearch = await api(`/api/wiki/entries?q=${encodeURIComponent('说不出话')}`, {
    token: state.bob.token
  })
  assert.ok(newSearch.body.items.some((item) => item.id === entryId))
  const oldSearch = await api(`/api/wiki/entries?q=${encodeURIComponent('非常震惊')}`, {
    token: state.bob.token
  })
  assert.equal(oldSearch.body.items.some((item) => item.id === entryId), false)

  await api(`/api/posts/${postId}`, { method: 'DELETE', token: state.alice.token })
  // 清理词条（管理员）
  assert.equal(
    (
      await api(`/api/wiki/entries/${entryId}`, {
        method: 'DELETE',
        token: state.alice.token
      })
    ).status,
    200
  )
  assert.equal(
    (
      await api(`/api/wiki/entries/${secondId}`, {
        method: 'DELETE',
        token: state.alice.token
      })
    ).status,
    200
  )
})

test('梗百科：锁定、隐藏、回滚、删除权限与频率限制', async () => {
  const postCreated = await api('/api/posts', {
    method: 'POST',
    token: state.alice.token,
    json: {
      title: '梗百科权限测试帖',
      tags: ['权限测试'],
      assetHashes: [state.alice.hash]
    }
  })
  assert.equal(postCreated.status, 200)
  const postId = postCreated.body.post.id

  const created = await api('/api/wiki/entries', {
    method: 'POST',
    token: state.alice.token,
    json: {
      name: '百科权限测试',
      definition: '初始版本内容',
      origin: '初始出处',
      usageText: '初始用法',
      category: '测试分类',
      tags: ['测试'],
      postIds: [postId]
    }
  })
  assert.equal(created.status, 200)
  const entryId = created.body.entry.id

  // 修订历史与回滚
  const second = await api(`/api/wiki/entries/${entryId}`, {
    method: 'PATCH',
    token: state.alice.token,
    json: { definition: '第二版内容', summary: '第二版' }
  })
  assert.equal(second.status, 200)
  const third = await api(`/api/wiki/entries/${entryId}`, {
    method: 'PATCH',
    token: state.alice.token,
    json: { definition: '第三版内容', origin: '第三版出处', summary: '第三版' }
  })
  assert.equal(third.status, 200)
  assert.equal(third.body.entry.revisionCount, 3)

  const revisionList = await api(`/api/wiki/entries/${entryId}/revisions`, {
    token: state.bob.token
  })
  assert.equal(revisionList.status, 200)
  assert.equal(revisionList.body.items.length, 3)
  assert.equal(revisionList.body.items[0].summary, '第三版')
  assert.equal(revisionList.body.items[1].summary, '第二版')
  assert.equal(revisionList.body.items[2].summary, '创建词条')
  const firstRevisionId = revisionList.body.items[2].id

  const bobRevert = await api(`/api/wiki/entries/${entryId}/revert`, {
    method: 'POST',
    token: state.bob.token,
    json: { revisionId: firstRevisionId }
  })
  assert.equal(bobRevert.status, 403)
  assert.equal(bobRevert.body.code, 'WIKI_MANAGER_REQUIRED')

  const reverted = await api(`/api/wiki/entries/${entryId}/revert`, {
    method: 'POST',
    token: state.alice.token,
    json: { revisionId: firstRevisionId }
  })
  assert.equal(reverted.status, 200)
  assert.equal(reverted.body.entry.definition, '初始版本内容')
  assert.equal(reverted.body.entry.origin, '初始出处')
  assert.equal(reverted.body.entry.usageText, '初始用法')
  assert.equal(reverted.body.entry.revisionCount, 4)
  assert.equal(reverted.body.entry.relatedPosts[0].id, postId)

  const revisionsAfterRevert = await api(`/api/wiki/entries/${entryId}/revisions`, {
    token: state.alice.token
  })
  assert.equal(revisionsAfterRevert.body.items.length, 4)
  assert.equal(revisionsAfterRevert.body.items[0].summary, '回滚到历史版本')
  assert.equal(revisionsAfterRevert.body.items[0].snapshot.definition, '初始版本内容')
  assert.deepEqual(revisionsAfterRevert.body.items[0].snapshot.postIds, [postId])

  // 锁定权限：普通用户不可锁定 / 不可编辑锁定词条；官方账号与管理员可管理
  const bobLock = await api(`/api/wiki/entries/${entryId}/lock`, {
    method: 'POST',
    token: state.bob.token,
    json: { locked: true }
  })
  assert.equal(bobLock.status, 403)
  const locked = await api(`/api/wiki/entries/${entryId}/lock`, {
    method: 'POST',
    token: state.alice.token,
    json: { locked: true }
  })
  assert.equal(locked.status, 200)
  assert.equal(locked.body.locked, true)
  const bobEditLocked = await api(`/api/wiki/entries/${entryId}`, {
    method: 'PATCH',
    token: state.bob.token,
    json: { definition: '锁定期间普通用户编辑' }
  })
  assert.equal(bobEditLocked.status, 403)
  assert.equal(bobEditLocked.body.code, 'WIKI_LOCKED')
  const adminEditLocked = await api(`/api/wiki/entries/${entryId}`, {
    method: 'PATCH',
    token: state.alice.token,
    json: { definition: '管理员在锁定期间编辑', summary: '锁定期间修正' }
  })
  assert.equal(adminEditLocked.status, 200)
  assert.equal(adminEditLocked.body.entry.definition, '管理员在锁定期间编辑')

  const officialOn = await api(`/api/admin/users/${state.bob.id}/official`, {
    method: 'POST',
    token: state.alice.token,
    json: { official: true }
  })
  assert.equal(officialOn.status, 200)
  const bobMeOfficial = await api('/api/me', { token: state.bob.token })
  assert.equal(bobMeOfficial.body.user.official, true)
  const bobUnlock = await api(`/api/wiki/entries/${entryId}/lock`, {
    method: 'POST',
    token: state.bob.token,
    json: { locked: false }
  })
  assert.equal(bobUnlock.status, 200)
  const bobEditUnlocked = await api(`/api/wiki/entries/${entryId}`, {
    method: 'PATCH',
    token: state.bob.token,
    json: { definition: '解除锁定后的普通编辑' }
  })
  assert.equal(bobEditUnlocked.status, 200)
  const officialOff = await api(`/api/admin/users/${state.bob.id}/official`, {
    method: 'POST',
    token: state.alice.token,
    json: { official: false }
  })
  assert.equal(officialOff.status, 200)

  // 隐藏词条：普通用户列表不可见、详情 404；管理员可通过 includeHidden 查看并恢复
  const bobHide = await api(`/api/wiki/entries/${entryId}/visibility`, {
    method: 'POST',
    token: state.bob.token,
    json: { hidden: true }
  })
  assert.equal(bobHide.status, 403)
  const hidden = await api(`/api/wiki/entries/${entryId}/visibility`, {
    method: 'POST',
    token: state.alice.token,
    json: { hidden: true }
  })
  assert.equal(hidden.status, 200)
  assert.equal(hidden.body.hidden, true)
  const bobHiddenList = await api('/api/wiki/entries?limit=50', { token: state.bob.token })
  assert.equal(bobHiddenList.body.items.some((item) => item.id === entryId), false)
  const bobHiddenDetail = await api(`/api/wiki/entries/${entryId}`, { token: state.bob.token })
  assert.equal(bobHiddenDetail.status, 404)
  const adminHiddenList = await api('/api/wiki/entries?limit=50&includeHidden=1', {
    token: state.alice.token
  })
  const hiddenItem = adminHiddenList.body.items.find((item) => item.id === entryId)
  assert.ok(hiddenItem)
  assert.equal(hiddenItem.hidden, true)
  const adminHiddenDetail = await api(`/api/wiki/entries/${entryId}`, {
    token: state.alice.token
  })
  assert.equal(adminHiddenDetail.status, 200)
  assert.equal(adminHiddenDetail.body.entry.hidden, true)
  const unhidden = await api(`/api/wiki/entries/${entryId}/visibility`, {
    method: 'POST',
    token: state.alice.token,
    json: { hidden: false }
  })
  assert.equal(unhidden.status, 200)
  const bobVisibleDetail = await api(`/api/wiki/entries/${entryId}`, { token: state.bob.token })
  assert.equal(bobVisibleDetail.status, 200)

  // 删除权限与审计日志
  const bobDelete = await api(`/api/wiki/entries/${entryId}`, {
    method: 'DELETE',
    token: state.bob.token
  })
  assert.equal(bobDelete.status, 403)
  const deleted = await api(`/api/wiki/entries/${entryId}`, {
    method: 'DELETE',
    token: state.alice.token
  })
  assert.equal(deleted.status, 200)
  const afterDelete = await api(`/api/wiki/entries/${entryId}`, { token: state.alice.token })
  assert.equal(afterDelete.status, 404)
  const deletedSearch = await api(`/api/wiki/entries?q=${encodeURIComponent('第三版内容')}`, {
    token: state.alice.token
  })
  assert.equal(deletedSearch.body.items.some((item) => item.id === entryId), false)

  const logs = await api('/api/admin/logs?limit=100', { token: state.alice.token })
  const actions = logs.body.items
  assert.ok(
    actions.some(
      (item) =>
        item.action === 'wiki.revert' &&
        item.targetId === entryId &&
        item.admin?.id === state.alice.id
    )
  )
  assert.ok(actions.some((item) => item.action === 'wiki.lock' && item.targetId === entryId))
  assert.ok(actions.some((item) => item.action === 'wiki.unlock' && item.targetId === entryId))
  assert.ok(actions.some((item) => item.action === 'wiki.hide' && item.targetId === entryId))
  assert.ok(actions.some((item) => item.action === 'wiki.unhide' && item.targetId === entryId))
  assert.ok(actions.some((item) => item.action === 'wiki.delete' && item.targetId === entryId))

  // 新建频率限制：每人每小时最多 5 个
  const limitedIds = []
  for (let index = 0; index < 5; index += 1) {
    const result = await api('/api/wiki/entries', {
      method: 'POST',
      token: state.invited.token,
      json: { name: `限额词条${index + 1}`, definition: `用于测试新建频率限制 ${index + 1}` }
    })
    assert.equal(result.status, 200)
    limitedIds.push(result.body.entry.id)
  }
  const sixth = await api('/api/wiki/entries', {
    method: 'POST',
    token: state.invited.token,
    json: { name: '限额词条第6个', definition: '超过每小时新建限制' }
  })
  assert.equal(sixth.status, 429)
  assert.equal(sixth.body.code, 'RATE_LIMITED')

  // 编辑频率限制：每人每 10 分钟最多 20 次
  const editTargetId = limitedIds[0]
  for (let index = 0; index < 20; index += 1) {
    const edited = await api(`/api/wiki/entries/${editTargetId}`, {
      method: 'PATCH',
      token: state.invited.token,
      json: { definition: `编辑限流版本 ${index + 1}`, summary: `第 ${index + 1} 次编辑` }
    })
    assert.equal(edited.status, 200)
  }
  const editLimited = await api(`/api/wiki/entries/${editTargetId}`, {
    method: 'PATCH',
    token: state.invited.token,
    json: { definition: '超过编辑频率限制' }
  })
  assert.equal(editLimited.status, 429)
  assert.equal(editLimited.body.code, 'RATE_LIMITED')

  for (const id of limitedIds) {
    await api(`/api/wiki/entries/${id}`, { method: 'DELETE', token: state.alice.token })
  }
  await api(`/api/posts/${postId}`, { method: 'DELETE', token: state.alice.token })
})
