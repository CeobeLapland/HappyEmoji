import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  renameSync,
  rmSync,
  statfsSync,
  writeFileSync,
  writeSync
} from 'node:fs'
import path from 'node:path'
import type { Readable } from 'node:stream'
import { config } from './config.js'
import { db, getBlob, type UserRow } from './db.js'

export class HttpError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export type LoggerLike = { warn: (obj: object, msg: string) => void }

export type ImageKind = 'png' | 'jpg' | 'gif' | 'webp'

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

// 按文件头识别图片格式，和客户端嗅探规则保持一致（只收 PNG / JPG / GIF / WebP）
export function detectImageKind(header: Buffer): ImageKind | null {
  if (header.length >= 8 && header.subarray(0, 8).equals(PNG_SIGNATURE)) return 'png'
  if (header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
    return 'jpg'
  }
  if (header.length >= 6) {
    const signature = header.subarray(0, 6).toString('ascii')
    if (signature === 'GIF87a' || signature === 'GIF89a') return 'gif'
  }
  if (
    header.length >= 12 &&
    header.subarray(0, 4).toString('ascii') === 'RIFF' &&
    header.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp'
  }
  return null
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${Math.floor(bytes)} B`
}

export type DiskStatus = {
  freeBytes: number
  totalBytes: number
  warning: boolean
  critical: boolean
}

export function diskStatus(): DiskStatus {
  try {
    const stats = statfsSync(config.dataDir)
    const freeBytes = Number(stats.bavail) * Number(stats.bsize)
    const totalBytes = Number(stats.blocks) * Number(stats.bsize)
    return {
      freeBytes,
      totalBytes,
      warning: freeBytes < config.diskWarnFreeBytes,
      critical: freeBytes < config.diskMinFreeBytes
    }
  } catch {
    // 个别平台 / 文件系统不支持 statfs 时不做磁盘判断
    return { freeBytes: 0, totalBytes: 0, warning: false, critical: false }
  }
}

let lastDiskWarnAt = 0

export function assertDiskSpace(log?: LoggerLike): void {
  const status = diskStatus()
  if (status.critical) {
    throw new HttpError(507, 'STORAGE_FULL', '服务器存储空间不足，请稍后再试或联系管理员')
  }
  if (status.warning && log && Date.now() - lastDiskWarnAt > 10 * 60 * 1000) {
    lastDiskWarnAt = Date.now()
    log.warn(
      { freeBytes: status.freeBytes, dataDir: config.dataDir },
      '服务器磁盘余量偏低，请及时清理或扩容'
    )
  }
}

// 用户配额：个人 quota_bytes > 0 时覆盖全局 STORAGE_QUOTA_BYTES
export function quotaLimitForUser(user: Pick<UserRow, 'quota_bytes'> | undefined): number {
  const override = Number(user?.quota_bytes ?? 0)
  return override > 0 ? override : config.storageQuotaBytes
}

export function blobUsageBytes(userId: string, excludeHash?: string): number {
  const row = (
    excludeHash
      ? db
          .prepare(
            'SELECT COALESCE(SUM(size), 0) AS bytes FROM blobs WHERE user_id = ? AND hash != ?'
          )
          .get(userId, excludeHash)
      : db.prepare('SELECT COALESCE(SUM(size), 0) AS bytes FROM blobs WHERE user_id = ?').get(userId)
  ) as { bytes: number }
  return Number(row.bytes)
}

function quotaMessage(usedBytes: number, quotaBytes: number, incomingBytes: number): string {
  return `云端空间不足：已用 ${formatBytes(usedBytes)} / 配额 ${formatBytes(
    quotaBytes
  )}，本次上传 ${formatBytes(incomingBytes)}；请清理不需要的图片或联系管理员提高配额`
}

function writeAll(fd: number, buffer: Buffer): void {
  let offset = 0
  while (offset < buffer.length) {
    offset += writeSync(fd, buffer, offset, buffer.length - offset)
  }
}

export type SaveBlobInput = {
  userId: string
  hash: string
  stream: Readable
  contentLength: number | null
  quotaBytes: number
  log?: LoggerLike
}

// 流式接收 blob：边收边写临时文件 + 增量 SHA-256，校验文件头 / 大小 / 配额 / hash 后再原子改名
export async function saveBlobFromStream(
  input: SaveBlobInput
): Promise<{ size: number; deduped: boolean }> {
  const { userId, hash, stream, contentLength, quotaBytes, log } = input
  if (contentLength !== null && contentLength > config.maxBlobBytes) {
    throw new HttpError(
      413,
      'PAYLOAD_TOO_LARGE',
      `单个文件不能超过 ${formatBytes(config.maxBlobBytes)}`
    )
  }

  const existing = getBlob(userId, hash)
  const existingReady = Boolean(existing && existsSync(existing.path))
  if (!existingReady) {
    assertDiskSpace(log)
    if (contentLength !== null && contentLength > 0) {
      const used = blobUsageBytes(userId, hash)
      if (used + contentLength > quotaBytes) {
        throw new HttpError(413, 'QUOTA_EXCEEDED', quotaMessage(used, quotaBytes, contentLength))
      }
    }
  }

  const dir = path.join(config.blobDir, userId)
  const tempPath = existingReady ? '' : path.join(dir, `.${hash}.${randomUUID()}.tmp`)
  let fd: number | null = null
  let total = 0
  let header = Buffer.alloc(0)
  let tooLarge = false
  let quotaExceeded = false
  const usedBase = existingReady ? 0 : blobUsageBytes(userId, hash)

  try {
    if (!existingReady) {
      mkdirSync(dir, { recursive: true })
      fd = openSync(tempPath, 'wx')
    }
    const digest = createHash('sha256')
    for await (const rawChunk of stream) {
      const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk as Uint8Array)
      total += chunk.length
      if (total > config.maxBlobBytes) tooLarge = true
      if (!existingReady && !quotaExceeded && usedBase + total > quotaBytes) {
        quotaExceeded = true
      }
      if (tooLarge || quotaExceeded) continue
      digest.update(chunk)
      if (header.length < 16) {
        header = Buffer.concat([header, chunk.subarray(0, 16 - header.length)])
      }
      if (fd !== null) writeAll(fd, chunk)
    }

    if (total === 0) throw new HttpError(400, 'EMPTY_BODY', '没有收到文件内容')
    if (tooLarge) {
      throw new HttpError(
        413,
        'PAYLOAD_TOO_LARGE',
        `单个文件不能超过 ${formatBytes(config.maxBlobBytes)}`
      )
    }
    if (quotaExceeded) {
      throw new HttpError(413, 'QUOTA_EXCEEDED', quotaMessage(usedBase, quotaBytes, total))
    }
    if (contentLength !== null && total !== contentLength) {
      throw new HttpError(400, 'LENGTH_MISMATCH', '上传内容长度与 Content-Length 不一致')
    }
    if (!detectImageKind(header)) {
      throw new HttpError(400, 'INVALID_IMAGE', '文件不是支持的图片格式（PNG / JPG / GIF / WebP）')
    }
    if (digest.digest('hex') !== hash) {
      throw new HttpError(400, 'HASH_MISMATCH', '文件 hash 校验失败')
    }

    if (fd !== null) {
      closeSync(fd)
      fd = null
    }
    if (existingReady) return { size: total, deduped: true }

    const filePath = path.join(dir, hash)
    if (existsSync(filePath)) rmSync(tempPath, { force: true })
    else renameSync(tempPath, filePath)

    db.prepare(
      `INSERT INTO blobs (user_id, hash, size, path, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, hash) DO UPDATE SET
         size = excluded.size,
         path = excluded.path`
    ).run(userId, hash, total, filePath, Date.now())

    return { size: total, deduped: false }
  } catch (error) {
    if (fd !== null) {
      try {
        closeSync(fd)
      } catch {
        // 忽略关闭失败
      }
    }
    if (tempPath) rmSync(tempPath, { force: true })
    throw error
  }
}

// 读取小的原始请求体（如 WebP 封面），超过上限继续排空后抛错，保证能正常回响应
export async function readStreamBuffer(stream: Readable, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = []
  let total = 0
  let exceeded = false
  for await (const rawChunk of stream) {
    const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk as Uint8Array)
    total += chunk.length
    if (total > limit) {
      exceeded = true
      chunks.length = 0
      continue
    }
    if (!exceeded) chunks.push(chunk)
  }
  if (exceeded) throw new HttpError(413, 'PAYLOAD_TOO_LARGE', '上传内容过大')
  return Buffer.concat(chunks, total)
}

// 原子写文件：先写同目录临时文件再 rename（避免硬链接备份看到半截内容 / 旧 inode 被改写）
export function atomicWriteFile(filePath: string, data: Buffer | Uint8Array): void {
  const dir = path.dirname(filePath)
  mkdirSync(dir, { recursive: true })
  const tempPath = path.join(dir, `.${path.basename(filePath)}.${randomUUID()}.tmp`)
  try {
    writeFileSync(tempPath, data)
    renameSync(tempPath, filePath)
  } catch (error) {
    rmSync(tempPath, { force: true })
    throw error
  }
}
