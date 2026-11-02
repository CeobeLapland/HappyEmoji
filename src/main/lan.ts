import { BrowserWindow } from 'electron'
import { randomInt, randomUUID } from 'crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'http'
import { execFile } from 'child_process'
import { existsSync } from 'fs'
import { networkInterfaces } from 'os'
import { join } from 'path'
import type { LanInfo, LanUrl } from '../shared/types'

const MAX_BYTES = 512 * 1024 * 1024
const BASE_PORT = 38473
const MAX_PORT_TRIES = 12
const REQUEST_TIMEOUT = 180000
const EXPORT_TIMEOUT = 120000
const MAX_JSON_BYTES = 8 * 1024 * 1024
const MAX_HASHES = 20000

let server: Server | null = null
let listeningPort = 0
let pin = ''
let adbPath: string | null = null
let adbSerial: string | null = null
let usbConnected = false
let usbMessage: string | undefined
let activeUrls: LanUrl[] = []
const pendingExports = new Map<string, (data: Uint8Array | null) => void>()

function generatePin(): string {
  return String(randomInt(100000, 1000000))
}

function currentInfo(): LanInfo | null {
  if (!server || listeningPort === 0) return null
  return {
    running: true,
    port: listeningPort,
    pin,
    urls: activeUrls,
    usbUrl: `http://127.0.0.1:${listeningPort}`,
    usbConnected,
    usbMessage
  }
}

function buildUrls(port: number): LanUrl[] {
  const urls: LanUrl[] = []
  const interfaces = networkInterfaces()

  for (const [name, addresses] of Object.entries(interfaces)) {
    if (!addresses) continue
    const normalized = name.toLowerCase()
    if (
      normalized.includes('vmware') ||
      normalized.includes('virtualbox') ||
      normalized.includes('vethernet') ||
      normalized.includes('radmin') ||
      normalized.includes('tailscale') ||
      normalized.includes('zerotier') ||
      normalized.includes('docker') ||
      normalized.includes('wsl')
    ) {
      continue
    }

    for (const address of addresses) {
      if (address.family !== 'IPv4' || address.internal) continue
      if (address.address.startsWith('169.254.')) continue
      urls.push({
        label: name,
        url: `http://${address.address}:${port}`
      })
    }
  }

  return urls
}

function findAdb(): string | null {
  const explicit = process.env['ADB_PATH']
  if (explicit && existsSync(explicit)) return explicit

  const sdkRoots = [
    process.env['ANDROID_HOME'],
    process.env['ANDROID_SDK_ROOT'],
    process.env['LOCALAPPDATA'] ? join(process.env['LOCALAPPDATA'], 'Android', 'Sdk') : null,
    'C:\\Android\\Sdk',
    'D:\\Android\\Sdk'
  ].filter((value): value is string => Boolean(value))

  for (const root of sdkRoots) {
    const candidate = join(root, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb')
    if (existsSync(candidate)) return candidate
  }

  return null
}

function runAdb(adb: string, args: string[], timeout = 8000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      adb,
      args,
      { timeout, windowsHide: true, encoding: 'utf8' },
      (error, stdout) => {
        if (error) reject(error)
        else resolve(stdout)
      }
    )
  })
}

async function setupUsbForward(port: number): Promise<void> {
  usbConnected = false
  usbMessage = undefined
  adbPath = findAdb()

  if (!adbPath) {
    usbMessage = '没找到 adb；USB 模式需要安装 Android SDK 或把 adb 加到 PATH。'
    return
  }

  try {
    const output = await runAdb(adbPath, ['devices'])
    const serial = output
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.endsWith('\tdevice'))
      ?.split('\t')[0]

    if (!serial) {
      usbMessage = '没有检测到 USB 设备；请打开 USB 调试并授权。'
      return
    }

    adbSerial = serial
    await runAdb(adbPath, ['-s', serial, 'reverse', '--remove', `tcp:${port}`]).catch(
      () => undefined
    )
    await runAdb(adbPath, ['-s', serial, 'reverse', `tcp:${port}`, `tcp:${port}`])
    usbConnected = true
    usbMessage = `USB 已连接：${serial}`
  } catch (error) {
    adbSerial = null
    usbConnected = false
    usbMessage = `USB 映射失败：${error instanceof Error ? error.message : String(error)}`
  }
}

async function clearUsbForward(): Promise<void> {
  if (!adbPath || !adbSerial || listeningPort === 0) return
  try {
    await runAdb(adbPath, ['-s', adbSerial, 'reverse', '--remove', `tcp:${listeningPort}`])
  } catch {
    // 设备断开时移除映射会失败，忽略即可
  }
  adbSerial = null
}

function cors(res: ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type,X-Happy-Pin,X-Happy-File-Name'
  )
}

function sendJson(res: ServerResponse, status: number, value: unknown): void {
  cors(res)
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(value))
}

function notifyBackup(data: Uint8Array, fileName: string): boolean {
  const windows = BrowserWindow.getAllWindows()
  if (windows.length === 0) return false
  for (const window of windows) {
    window.webContents.send('lan:backup', { data, fileName })
  }
  return true
}

function requestExportFromRenderer(
  kind: 'manifest' | 'backup' | 'metadata',
  hashes?: string[],
  metadata?: unknown
): Promise<Uint8Array | null> {
  const windows = BrowserWindow.getAllWindows()
  if (windows.length === 0) return Promise.resolve(null)

  const requestId = randomUUID()
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingExports.delete(requestId)
      resolve(null)
    }, EXPORT_TIMEOUT)

    pendingExports.set(requestId, (data) => {
      clearTimeout(timer)
      resolve(data)
    })

    for (const window of windows) {
      window.webContents.send('lan:export-request', { requestId, kind, hashes, metadata })
    }
  })
}

export function completeLanExport(requestId: string, data: Uint8Array | null): boolean {
  const finish = pendingExports.get(requestId)
  if (!finish) return false
  pendingExports.delete(requestId)
  finish(data)
  return true
}

async function serveLibraryExport(res: ServerResponse, hashes: string[]): Promise<void> {
  const data = await requestExportFromRenderer('backup', hashes)
  if (!data || data.length === 0) {
    sendJson(res, 500, { ok: false, error: '电脑端打包失败，请确认桌面窗口开着' })
    return
  }

  const buffer = Buffer.from(data)
  res.writeHead(200, {
    'Content-Type': 'application/zip',
    'Content-Length': String(buffer.length),
    'Content-Disposition': 'attachment; filename="happyemoji-backup.zip"',
    'Cache-Control': 'no-store'
  })
  res.end(buffer)
}

async function serveManifestExport(res: ServerResponse): Promise<void> {
  const data = await requestExportFromRenderer('manifest')
  if (!data || data.length === 0) {
    sendJson(res, 500, { ok: false, error: '电脑端读取清单失败，请确认桌面窗口开着' })
    return
  }

  const buffer = Buffer.from(data)
  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(buffer.length),
    'Cache-Control': 'no-store'
  })
  res.end(buffer)
}

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = []
    let size = 0
    let settled = false

    const finish = (value: unknown): void => {
      if (settled) return
      settled = true
      resolve(value)
    }

    req.on('data', (chunk: Buffer) => {
      if (settled) return
      size += chunk.length
      if (size > MAX_JSON_BYTES) {
        finish(null)
        req.destroy()
        return
      }
      chunks.push(chunk)
    })

    req.on('end', () => {
      if (settled) return
      try {
        finish(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        finish(null)
      }
    })

    req.on('error', () => finish(null))
  })
}

async function handleLibraryRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readJsonBody(req)
  const hashes =
    body && typeof body === 'object' && Array.isArray((body as { hashes?: unknown }).hashes)
      ? ((body as { hashes: unknown[] }).hashes
          .filter((hash): hash is string => typeof hash === 'string' && hash.length > 0)
          .slice(0, MAX_HASHES))
      : []

  if (hashes.length === 0) {
    sendJson(res, 400, { ok: false, error: '没有请求任何图片' })
    return
  }

  await serveLibraryExport(res, hashes)
}

async function handleMetadataRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readJsonBody(req)
  const patch =
    body && typeof body === 'object'
      ? {
          assets: Array.isArray((body as { assets?: unknown }).assets)
            ? (body as { assets: unknown[] }).assets.slice(0, MAX_HASHES)
            : [],
          collections: Array.isArray((body as { collections?: unknown }).collections)
            ? (body as { collections: unknown[] }).collections.slice(0, 5000)
            : [],
          tombstones: Array.isArray((body as { tombstones?: unknown }).tombstones)
            ? (body as { tombstones: unknown[] }).tombstones.slice(0, MAX_HASHES)
            : []
        }
      : null

  if (!patch || (patch.assets.length === 0 && patch.tombstones.length === 0)) {
    sendJson(res, 400, { ok: false, error: '没有需要更新的资料' })
    return
  }

  const data = await requestExportFromRenderer('metadata', undefined, patch)
  if (!data || data.length === 0) {
    sendJson(res, 500, { ok: false, error: '电脑端合并资料失败，请确认桌面窗口开着' })
    return
  }

  const buffer = Buffer.from(data)
  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(buffer.length),
    'Cache-Control': 'no-store'
  })
  res.end(buffer)
}

function handleRequest(req: IncomingMessage, res: ServerResponse): void {
  cors(res)

  if (req.method === 'OPTIONS') {
    res.writeHead(204)
    res.end()
    return
  }

  const url = new URL(req.url ?? '/', 'http://localhost')
  if (req.method === 'GET' && url.pathname === '/api/ping') {
    sendJson(res, 200, { ok: true, app: 'HappyEmoji' })
    return
  }

  if (req.method === 'GET' && url.pathname === '/api/manifest') {
    const exportPin = req.headers['x-happy-pin']
    if (typeof exportPin !== 'string' || exportPin !== pin) {
      sendJson(res, 401, { ok: false, error: 'PIN 不正确' })
      return
    }

    void serveManifestExport(res).catch(() => {
      if (!res.headersSent) sendJson(res, 500, { ok: false, error: '读取清单失败' })
      else res.destroy()
    })
    return
  }

  if (req.method === 'POST' && url.pathname === '/api/library') {
    const exportPin = req.headers['x-happy-pin']
    if (typeof exportPin !== 'string' || exportPin !== pin) {
      sendJson(res, 401, { ok: false, error: 'PIN 不正确' })
      req.resume()
      return
    }

    void handleLibraryRequest(req, res).catch(() => {
      if (!res.headersSent) sendJson(res, 500, { ok: false, error: '打包失败' })
      else res.destroy()
    })
    return
  }

  if (req.method === 'POST' && url.pathname === '/api/metadata') {
    const metadataPin = req.headers['x-happy-pin']
    if (typeof metadataPin !== 'string' || metadataPin !== pin) {
      sendJson(res, 401, { ok: false, error: 'PIN 不正确' })
      req.resume()
      return
    }

    void handleMetadataRequest(req, res).catch(() => {
      if (!res.headersSent) sendJson(res, 500, { ok: false, error: '合并资料失败' })
      else res.destroy()
    })
    return
  }

  if (req.method !== 'POST' || url.pathname !== '/api/backup') {
    sendJson(res, 404, { ok: false, error: '未知接口' })
    return
  }

  const headerPin = req.headers['x-happy-pin']
  if (typeof headerPin !== 'string' || headerPin !== pin) {
    sendJson(res, 401, { ok: false, error: 'PIN 不正确' })
    req.resume()
    return
  }

  const declared = Number(req.headers['content-length'] ?? 0)
  if (declared > MAX_BYTES) {
    sendJson(res, 413, { ok: false, error: '备份文件超过 512MB' })
    req.resume()
    return
  }

  const chunks: Buffer[] = []
  let received = 0
  let aborted = false

  req.on('data', (chunk: Buffer) => {
    if (aborted) return
    received += chunk.length
    if (received > MAX_BYTES) {
      aborted = true
      sendJson(res, 413, { ok: false, error: '备份文件超过 512MB' })
      req.destroy()
      return
    }
    chunks.push(chunk)
  })

  req.on('end', () => {
    if (aborted) return
    if (received === 0) {
      sendJson(res, 400, { ok: false, error: '没有收到数据' })
      return
    }

    const rawName = req.headers['x-happy-file-name']
    let fileName = '手机备份.zip'
    if (typeof rawName === 'string' && rawName.length > 0) {
      try {
        fileName = decodeURIComponent(rawName)
      } catch {
        fileName = rawName
      }
    }

    const data = new Uint8Array(Buffer.concat(chunks))
    const delivered = notifyBackup(data, fileName)
    sendJson(res, delivered ? 200 : 503, {
      ok: delivered,
      bytes: data.length,
      error: delivered ? undefined : '电脑窗口不可用'
    })
  })

  req.on('error', () => {
    if (!aborted) sendJson(res, 500, { ok: false, error: '接收失败' })
  })
}

function listenOnAvailablePort(pinValue: string): Promise<{ server: Server; port: number }> {
  return new Promise((resolve, reject) => {
    let port = BASE_PORT
    let attempts = 0

    const attempt = (): void => {
      const candidate = createServer(handleRequest)
      candidate.requestTimeout = REQUEST_TIMEOUT
      candidate.once('error', (error: NodeJS.ErrnoException) => {
        candidate.close()
        if (error.code === 'EADDRINUSE' && attempts < MAX_PORT_TRIES) {
          attempts += 1
          port += 1
          attempt()
          return
        }
        reject(error)
      })
      candidate.listen(port, '0.0.0.0', () => {
        resolve({ server: candidate, port })
      })
    }

    pin = pinValue
    attempt()
  })
}

export async function startLanServer(): Promise<LanInfo> {
  if (server) {
    return currentInfo() as LanInfo
  }

  const value = generatePin()
  const started = await listenOnAvailablePort(value)
  server = started.server
  listeningPort = started.port
  activeUrls = buildUrls(listeningPort)
  await setupUsbForward(listeningPort)

  return {
    running: true,
    port: listeningPort,
    pin,
    urls: activeUrls,
    usbUrl: `http://127.0.0.1:${listeningPort}`,
    usbConnected,
    usbMessage
  }
}

export async function stopLanServer(): Promise<void> {
  for (const finish of pendingExports.values()) finish(null)
  pendingExports.clear()
  await clearUsbForward()
  if (server) {
    await new Promise<void>((resolve) => {
      server?.close(() => resolve())
      setTimeout(resolve, 1500)
    })
  }
  server = null
  listeningPort = 0
  activeUrls = []
  pin = ''
  usbConnected = false
  usbMessage = undefined
  adbPath = null
}

export function getLanInfo(): LanInfo | null {
  return currentInfo()
}

export async function shutdownLanServer(): Promise<void> {
  await stopLanServer()
}
