import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

try {
  process.loadEnvFile()
} catch {
  // 没有 .env 时使用开发默认值
}

const serverRoot = fileURLToPath(new URL('..', import.meta.url))

function numberFromEnv(key: string, fallback: number): number {
  const value = Number(process.env[key])
  return Number.isFinite(value) && value > 0 ? value : fallback
}

export const config = {
  port: numberFromEnv('PORT', 8787),
  host: process.env.HOST ?? '0.0.0.0',
  dataDir: path.resolve(serverRoot, process.env.DATA_DIR ?? 'data'),
  dbPath: '',
  blobDir: '',
  postBlobDir: '',
  jwtSecret: process.env.JWT_SECRET ?? 'happyemoji-dev-secret-change-me',
  tokenTtlSeconds: numberFromEnv('TOKEN_TTL_SECONDS', 7 * 24 * 60 * 60),
  maxBlobBytes: numberFromEnv('MAX_BLOB_BYTES', 50 * 1024 * 1024),
  maxJsonBytes: 12 * 1024 * 1024,
  storageQuotaBytes: numberFromEnv('STORAGE_QUOTA_BYTES', 512 * 1024 * 1024),
  cdnBaseUrl: (process.env.CDN_BASE_URL ?? '').trim().replace(/\/+$/, ''),
  adminUsernames: (process.env.ADMIN_USERNAMES ?? '')
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean),
  // 网页端静态目录：显式 WEB_DIR > ./web > ../out/renderer（本地开发）
  webDir: ''
}

const webDirCandidates = [
  process.env.WEB_DIR ? path.resolve(serverRoot, process.env.WEB_DIR) : null,
  path.resolve(serverRoot, 'web'),
  path.resolve(serverRoot, '../out/renderer')
].filter((value): value is string => Boolean(value))
config.webDir =
  webDirCandidates.find((dir) => existsSync(path.join(dir, 'index.html'))) ??
  webDirCandidates[0]

config.dbPath = path.join(config.dataDir, 'happyemoji.db')
config.blobDir = path.join(config.dataDir, 'blobs')
config.postBlobDir = path.join(config.dataDir, 'post-blobs')

mkdirSync(config.dataDir, { recursive: true })
mkdirSync(config.blobDir, { recursive: true })
mkdirSync(config.postBlobDir, { recursive: true })
