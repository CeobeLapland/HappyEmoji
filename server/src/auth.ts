import {
  createHmac,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual
} from 'node:crypto'
import { promisify } from 'node:util'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { config } from './config.js'
import { getDeviceById, getUser, type UserRow } from './db.js'

// 异步 scrypt 走 libuv 线程池，避免注册/登录集中时阻塞事件循环
const scrypt = promisify(scryptCallback) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number
) => Promise<Buffer>

export type TokenPayload = {
  uid: string
  ver: number
  did?: string
  exp: number
}

function base64url(value: Buffer | string): string {
  return Buffer.from(value).toString('base64url')
}

function signature(input: string): string {
  return createHmac('sha256', config.jwtSecret).update(input).digest('base64url')
}

export function signToken(userId: string, tokenVersion = 0, deviceId?: string): string {
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const payload = base64url(
    JSON.stringify({
      uid: userId,
      ver: tokenVersion,
      ...(deviceId ? { did: deviceId } : {}),
      exp: Math.floor(Date.now() / 1000) + config.tokenTtlSeconds
    })
  )
  return `${header}.${payload}.${signature(`${header}.${payload}`)}`
}

export function verifyToken(token: string): TokenPayload | null {
  const parts = token.split('.')
  if (parts.length !== 3) return null

  const expected = signature(`${parts[0]}.${parts[1]}`)
  const actual = parts[2]
  if (expected.length !== actual.length) return null
  if (!timingSafeEqual(Buffer.from(expected), Buffer.from(actual))) return null

  try {
    const raw = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      uid?: string
      ver?: number
      did?: string
      exp?: number
    }
    if (!raw.uid || !raw.exp) return null
    if (raw.exp <= Math.floor(Date.now() / 1000)) return null
    return {
      uid: raw.uid,
      ver: Number.isFinite(raw.ver) ? Number(raw.ver) : 0,
      ...(typeof raw.did === 'string' && raw.did ? { did: raw.did } : {}),
      exp: raw.exp
    }
  } catch {
    return null
  }
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex')
  const hash = (await scrypt(password, salt, 64)).toString('hex')
  return `scrypt:${salt}:${hash}`
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, salt, hash] = stored.split(':')
  if (kind !== 'scrypt' || !salt || !hash) return false
  const expected = Buffer.from(hash, 'hex')
  if (expected.length === 0) return false
  const actual = await scrypt(password, salt, expected.length)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

export type SessionCheck =
  | { ok: true; payload: TokenPayload; user: UserRow }
  | { ok: false; status: number; code: string; error: string }

export function verifySession(token: string): SessionCheck {
  const payload = verifyToken(token)
  if (!payload) {
    return { ok: false, status: 401, code: 'AUTH_INVALID', error: '登录已失效，请重新登录' }
  }

  const user = getUser(payload.uid)
  if (!user) {
    return { ok: false, status: 401, code: 'AUTH_USER_MISSING', error: '账号不存在' }
  }
  if (Number(user.disabled) === 1) {
    return { ok: false, status: 403, code: 'ACCOUNT_DISABLED', error: '账号已被停用，请联系管理员' }
  }
  if (payload.ver !== Number(user.token_version ?? 0)) {
    return { ok: false, status: 401, code: 'AUTH_REVOKED', error: '登录已失效，请重新登录' }
  }
  if (payload.did) {
    const device = getDeviceById(payload.did)
    if (device && device.user_id === payload.uid && Number(device.revoked) === 1) {
      return { ok: false, status: 401, code: 'DEVICE_REVOKED', error: '该设备已被下线，请重新登录' }
    }
  }

  return { ok: true, payload, user }
}

export function requireUser(
  request: FastifyRequest,
  reply: FastifyReply
): TokenPayload | null {
  const header = request.headers.authorization
  if (!header?.startsWith('Bearer ')) {
    reply.code(401).send({ ok: false, code: 'AUTH_REQUIRED', error: '需要登录' })
    return null
  }

  const session = verifySession(header.slice('Bearer '.length))
  if (!session.ok) {
    reply.code(session.status).send({ ok: false, code: session.code, error: session.error })
    return null
  }
  return session.payload
}

export function publicUser(user: UserRow): {
  id: string
  username: string
  displayName: string
  role: string
  avatar: string
  bio: string
  official: boolean
  createdAt: number
} {
  return {
    id: user.id,
    username: user.username,
    displayName: user.display_name,
    role: user.role,
    avatar: user.avatar ?? '',
    bio: user.bio ?? '',
    official: Number(user.official ?? 0) === 1,
    createdAt: Number(user.created_at)
  }
}
