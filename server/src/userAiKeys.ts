import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { config } from './config.js'
import { db } from './db.js'

// 用户自带 API Key：每个用户可给「火山方舟」「硅基流动」各存一份，使用时优先于服务端 .env 的 Key。
// 只保存 AES-256-GCM 密文（密钥从 JWT_SECRET 派生；改了 JWT_SECRET 旧 Key 会解不开、按未设置处理），
// 接口只回尾号提示，不回明文。
export const USER_AI_KEY_PROVIDERS = ['siliconflow', 'ark'] as const

export type UserAiKeyProvider = (typeof USER_AI_KEY_PROVIDERS)[number]

export type UserAiKeyInfo = {
  provider: string
  hint: string
  updatedAt: number
}

function cipherKey(): Buffer {
  return createHash('sha256').update(`happyemoji-ai-key:${config.jwtSecret}`).digest()
}

function encryptKey(plain: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', cipherKey(), iv)
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return [iv.toString('base64'), tag.toString('base64'), encrypted.toString('base64')].join('.')
}

function decryptKey(payload: string): string | null {
  try {
    const [iv, tag, data] = payload.split('.')
    if (!iv || !tag || !data) return null
    const decipher = createDecipheriv('aes-256-gcm', cipherKey(), Buffer.from(iv, 'base64'))
    decipher.setAuthTag(Buffer.from(tag, 'base64'))
    return Buffer.concat([
      decipher.update(Buffer.from(data, 'base64')),
      decipher.final()
    ]).toString('utf8')
  } catch {
    return null
  }
}

function keyHint(apiKey: string): string {
  return apiKey.length <= 4 ? '••••' : `••••${apiKey.slice(-4)}`
}

export function isUserAiKeyProvider(value: string): value is UserAiKeyProvider {
  return (USER_AI_KEY_PROVIDERS as readonly string[]).includes(value)
}

export function listUserAiKeys(userId: string): UserAiKeyInfo[] {
  const rows = db
    .prepare('SELECT provider, key_hint, updated_at FROM user_ai_keys WHERE user_id = ? ORDER BY provider')
    .all(userId) as Array<{ provider: string; key_hint: string; updated_at: number }>
  return rows.map((row) => ({
    provider: row.provider,
    hint: row.key_hint || '••••',
    updatedAt: Number(row.updated_at) || 0
  }))
}

// 该用户有自带 Key 的 provider 集合（不解密，只判断有无）
export function userAiKeyProviderSet(userId: string): Set<string> {
  const rows = db
    .prepare('SELECT provider FROM user_ai_keys WHERE user_id = ?')
    .all(userId) as Array<{ provider: string }>
  return new Set(rows.map((row) => row.provider))
}

export function getUserAiKey(userId: string, provider: string): string | null {
  const row = db
    .prepare('SELECT key_cipher FROM user_ai_keys WHERE user_id = ? AND provider = ?')
    .get(userId, provider) as { key_cipher: string } | undefined
  if (!row) return null
  const key = decryptKey(row.key_cipher)
  return key && key.trim() ? key : null
}

export function saveUserAiKey(userId: string, provider: string, apiKey: string): UserAiKeyInfo {
  const now = Date.now()
  const hint = keyHint(apiKey)
  const cipher = encryptKey(apiKey)
  db.prepare(
    `INSERT INTO user_ai_keys (user_id, provider, key_cipher, key_hint, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id, provider) DO UPDATE SET
       key_cipher = excluded.key_cipher,
       key_hint = excluded.key_hint,
       updated_at = excluded.updated_at`
  ).run(userId, provider, cipher, hint, now, now)
  return { provider, hint, updatedAt: now }
}

export function deleteUserAiKey(userId: string, provider: string): boolean {
  const result = db
    .prepare('DELETE FROM user_ai_keys WHERE user_id = ? AND provider = ?')
    .run(userId, provider)
  return Number(result.changes) > 0
}
