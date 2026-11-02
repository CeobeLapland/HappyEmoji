import {
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual
} from 'node:crypto'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { config } from './config.js'
import { getUser, type UserRow } from './db.js'

type TokenPayload = {
  uid: string
  exp: number
}

function base64url(value: Buffer | string): string {
  return Buffer.from(value).toString('base64url')
}

function signature(input: string): string {
  return createHmac('sha256', config.jwtSecret).update(input).digest('base64url')
}

export function signToken(userId: string): string {
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const payload = base64url(
    JSON.stringify({
      uid: userId,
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
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as TokenPayload
    if (!payload.uid || !payload.exp) return null
    if (payload.exp <= Math.floor(Date.now() / 1000)) return null
    return payload
  } catch {
    return null
  }
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex')
  const hash = scryptSync(password, salt, 64).toString('hex')
  return `scrypt:${salt}:${hash}`
}

export function verifyPassword(password: string, stored: string): boolean {
  const [kind, salt, hash] = stored.split(':')
  if (kind !== 'scrypt' || !salt || !hash) return false
  const expected = Buffer.from(hash, 'hex')
  const actual = scryptSync(password, salt, expected.length)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

export function requireUser(
  request: FastifyRequest,
  reply: FastifyReply
): TokenPayload | null {
  const header = request.headers.authorization
  if (!header?.startsWith('Bearer ')) {
    reply.code(401).send({ ok: false, error: '需要登录' })
    return null
  }

  const payload = verifyToken(header.slice('Bearer '.length))
  if (!payload) {
    reply.code(401).send({ ok: false, error: '登录已失效，请重新登录' })
    return null
  }

  const user = getUser(payload.uid)
  if (!user) {
    reply.code(401).send({ ok: false, error: '账号不存在' })
    return null
  }

  return payload
}

export function publicUser(user: UserRow): {
  id: string
  username: string
  displayName: string
  role: string
} {
  return {
    id: user.id,
    username: user.username,
    displayName: user.display_name,
    role: user.role
  }
}
