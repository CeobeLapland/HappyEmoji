import { randomUUID } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import {
  db,
  getDeviceById,
  getRevision,
  getUser,
  getUserByUsername,
  transaction,
  unrevokeDevice,
  type DeviceRow
} from '../db.js'
import {
  hashPassword,
  publicUser,
  requireUser,
  signToken,
  verifyPassword
} from '../auth.js'
import {
  accountDeleteSchema,
  deleteUserData,
  deviceSchema,
  getRegistrationPolicy,
  isConfiguredAdmin,
  loginSchema,
  parseZod,
  passwordChangeSchema,
  profileUpdateSchema,
  registerSchema,
  sendError
} from '../helpers.js'
import { allowRequest, resetLimit } from '../rateLimit.js'

export function registerAuthRoutes(app: FastifyInstance): void {
  app.post('/api/auth/register', async (request, reply) => {
    if (!allowRequest(`register:${request.ip}`, 20, 60 * 60 * 1000)) {
      return sendError(reply, 429, 'RATE_LIMITED', '注册太频繁，请稍后再试')
    }
    const body = parseZod(registerSchema, request.body, reply)
    if (!body) return

    const policy = getRegistrationPolicy()
    if (!policy.open) {
      return sendError(reply, 403, 'REGISTRATION_CLOSED', '注册已关闭，请联系管理员')
    }
    if (policy.invite) {
      const inviteCode = (body.inviteCode ?? '').trim()
      if (!inviteCode) {
        return sendError(reply, 403, 'INVITE_REQUIRED', '该服务器需要邀请码才能注册')
      }
      if (inviteCode !== policy.invite) {
        return sendError(reply, 403, 'INVALID_INVITE', '邀请码不正确')
      }
    }

    const username = body.username.toLowerCase()
    if (getUserByUsername(username)) {
      return sendError(reply, 409, 'USERNAME_TAKEN', '用户名已被占用')
    }

    const now = Date.now()
    const userCount = Number(
      (db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number }).count
    )
    if (policy.limit > 0 && userCount >= policy.limit) {
      return sendError(reply, 403, 'REGISTRATION_FULL', '注册人数已达上限，请联系管理员')
    }
    const user = {
      id: randomUUID(),
      username,
      password_hash: await hashPassword(body.password),
      display_name: body.displayName ?? body.username,
      role: userCount === 0 || isConfiguredAdmin(username) ? 'admin' : 'user',
      created_at: now,
      token_version: 0,
      avatar: '',
      bio: '',
      disabled: 0,
      quota_bytes: policy.newUserQuotaBytes,
      official: 0
    }

    transaction(() => {
      db.prepare(
        `INSERT INTO users (
           id, username, password_hash, display_name, role, created_at, token_version, avatar, bio, disabled, quota_bytes
         ) VALUES (?, ?, ?, ?, ?, ?, 0, '', '', 0, ?)`
      ).run(
        user.id,
        user.username,
        user.password_hash,
        user.display_name,
        user.role,
        user.created_at,
        user.quota_bytes
      )
      db.prepare('INSERT INTO user_state (user_id, revision) VALUES (?, 0)').run(user.id)
    })

    return {
      ok: true,
      token: signToken(user.id, 0, body.deviceId),
      user: publicUser(user)
    }
  })

  app.post('/api/auth/login', async (request, reply) => {
    const rawUsername = String(
      (request.body as { username?: unknown } | null)?.username ?? ''
    )
      .trim()
      .toLowerCase()
    if (!allowRequest(`login-ip:${request.ip}`, 30, 10 * 60 * 1000)) {
      return sendError(reply, 429, 'RATE_LIMITED', '登录尝试太频繁，请稍后再试')
    }
    const pairKey = `login-pair:${request.ip}:${rawUsername}`
    if (!allowRequest(pairKey, 10, 10 * 60 * 1000)) {
      return sendError(reply, 429, 'RATE_LIMITED', '尝试太频繁，请稍后再试')
    }

    const body = parseZod(loginSchema, request.body, reply)
    if (!body) return

    const user = getUserByUsername(body.username.trim().toLowerCase())
    if (!user || !(await verifyPassword(body.password, user.password_hash))) {
      return sendError(reply, 401, 'AUTH_BAD_CREDENTIALS', '用户名或密码不正确')
    }
    if (Number(user.disabled) === 1) {
      return sendError(reply, 403, 'ACCOUNT_DISABLED', '账号已被停用，请联系管理员')
    }
    resetLimit(pairKey)

    if (user.role !== 'admin' && isConfiguredAdmin(user.username)) {
      db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(user.id)
      user.role = 'admin'
    }
    unrevokeDevice(user.id, body.deviceId)

    return {
      ok: true,
      token: signToken(user.id, Number(user.token_version ?? 0), body.deviceId),
      user: publicUser(user)
    }
  })

  app.post('/api/auth/refresh', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
    return { ok: true, token: signToken(user.id, Number(user.token_version ?? 0), payload.did) }
  })

  app.post('/api/auth/logout', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    if (payload.did) {
      db.prepare('UPDATE devices SET revoked = 1 WHERE id = ? AND user_id = ?').run(
        payload.did,
        payload.uid
      )
    } else {
      db.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').run(payload.uid)
    }
    return { ok: true }
  })

  app.post('/api/auth/password', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    if (!allowRequest(`password:${payload.uid}`, 10, 10 * 60 * 1000)) {
      return sendError(reply, 429, 'RATE_LIMITED', '操作太频繁，请稍后再试')
    }
    const body = parseZod(passwordChangeSchema, request.body, reply)
    if (!body) return

    const user = getUser(payload.uid)
    if (!user) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
    if (!(await verifyPassword(body.currentPassword, user.password_hash))) {
      return sendError(reply, 400, 'PASSWORD_WRONG', '当前密码不正确')
    }

    const nextVersion = Number(user.token_version ?? 0) + 1
    db.prepare('UPDATE users SET password_hash = ?, token_version = ? WHERE id = ?').run(
      await hashPassword(body.newPassword),
      nextVersion,
      user.id
    )
    return { ok: true, token: signToken(user.id, nextVersion, payload.did) }
  })

  app.get('/api/me', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const user = getUser(payload.uid)
    if (!user) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')

    if (user.role !== 'admin' && isConfiguredAdmin(user.username)) {
      db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(user.id)
      user.role = 'admin'
    }

    return {
      ok: true,
      user: publicUser(user),
      revision: getRevision(payload.uid)
    }
  })

  app.patch('/api/me', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const body = parseZod(profileUpdateSchema, request.body, reply)
    if (!body) return

    const sets: string[] = []
    const params: (string | number)[] = []
    if (body.displayName !== undefined) {
      sets.push('display_name = ?')
      params.push(body.displayName)
    }
    if (body.avatar !== undefined) {
      sets.push('avatar = ?')
      params.push(body.avatar)
    }
    if (body.bio !== undefined) {
      sets.push('bio = ?')
      params.push(body.bio)
    }
    if (sets.length === 0) {
      return sendError(reply, 400, 'INVALID_INPUT', '没有需要修改的资料')
    }
    params.push(payload.uid)
    db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...params)

    const user = getUser(payload.uid)
    if (!user) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
    return { ok: true, user: publicUser(user) }
  })

  app.delete('/api/me', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const body = parseZod(accountDeleteSchema, request.body, reply)
    if (!body) return

    const user = getUser(payload.uid)
    if (!user) return sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
    if (!(await verifyPassword(body.password, user.password_hash))) {
      return sendError(reply, 400, 'PASSWORD_WRONG', '密码不正确，无法注销')
    }
    deleteUserData(user.id)
    return { ok: true }
  })

  app.post('/api/devices', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const body = parseZod(deviceSchema, request.body, reply)
    if (!body) return

    db.prepare(
      `INSERT INTO devices (id, user_id, name, platform, last_seen_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         platform = excluded.platform,
         last_seen_at = excluded.last_seen_at`
    ).run(body.id, payload.uid, body.name, body.platform, Date.now(), Date.now())

    return { ok: true }
  })

  app.get('/api/devices', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const rows = db
      .prepare(
        `SELECT * FROM devices WHERE user_id = ? AND revoked = 0
         ORDER BY COALESCE(last_seen_at, created_at) DESC`
      )
      .all(payload.uid) as DeviceRow[]
    return {
      ok: true,
      items: rows.map((row) => ({
        id: row.id,
        name: row.name,
        platform: row.platform,
        lastSeenAt: row.last_seen_at ? Number(row.last_seen_at) : null,
        createdAt: Number(row.created_at),
        current: Boolean(payload.did) && row.id === payload.did
      }))
    }
  })

  app.delete('/api/devices/:id', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const deviceId = String((request.params as { id?: string }).id ?? '')
    const device = getDeviceById(deviceId)
    if (!device || device.user_id !== payload.uid) {
      return sendError(reply, 404, 'DEVICE_NOT_FOUND', '设备不存在')
    }
    db.prepare('UPDATE devices SET revoked = 1 WHERE id = ?').run(device.id)
    return { ok: true }
  })
}
