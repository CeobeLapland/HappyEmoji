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
process.env.AI_RATE_LIMIT = '6'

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
  return { status: response.status, body: payload }
}

function sha256(data) {
  return createHash('sha256').update(data).digest('hex')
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

  const generated = await api('/api/ai/generate', {
    method: 'POST',
    token: state.alice.token,
    json: { prompt: 'speechless cat sticker', count: 2, size: 256, seed: 42 }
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
