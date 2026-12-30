import type {
  LanAssetMeta,
  LanCollectionMeta,
  LanMetadataPatch,
  LanTombstone
} from '@shared/types'

export type CloudUser = {
  id: string
  username: string
  displayName: string
  role: string
  avatar: string
  bio: string
  official?: boolean
}

export type CloudSession = {
  server: string
  token: string
  user: CloudUser
}

export type CloudManifest = {
  version: number
  exportedAt: number
  revision: number
  assets: LanAssetMeta[]
  collections: LanCollectionMeta[]
  tombstones: LanTombstone[]
  hashes: string[]
}

export type CloudConflict = {
  hash: string
  serverUpdatedAt: number
  clientUpdatedAt: number
  serverAsset: LanAssetMeta
  clientAsset: LanAssetMeta
}

export type CloudMetadataResult = {
  updated: number
  added: number
  restored: number
  deleted: number
  collections: number
  missingHashes: string[]
  conflicts: CloudConflict[]
  revision: number
}

export class CloudError extends Error {
  status: number

  constructor(message: string, status = 0) {
    super(message)
    this.name = 'CloudError'
    this.status = status
  }
}

const SERVER_KEY = 'happyemoji:cloud-server'
const SESSION_KEY = 'happyemoji:cloud-session'
const DEVICE_KEY = 'happyemoji:cloud-device-id'
const COLLECTION_DELETIONS_KEY = 'happyemoji:cloud-collection-deletions'
const AUTO_SYNC_KEY = 'happyemoji:cloud-auto-sync'

const DEFAULT_SERVER = 'http://127.0.0.1:8787'

// 网页端同源部署时默认连当前站点；Electron / Capacitor / vite 开发端口仍用本机 8787
function defaultServer(): string {
  try {
    if (typeof window === 'undefined') return DEFAULT_SERVER
    const { protocol, port, origin } = window.location
    if (protocol !== 'http:' && protocol !== 'https:') return DEFAULT_SERVER
    const native = Boolean(
      (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor
        ?.isNativePlatform?.()
    )
    if (native || window.happy) return DEFAULT_SERVER
    if (port === '5173' || port === '5174' || port === '4173') return DEFAULT_SERVER
    return origin
  } catch {
    return DEFAULT_SERVER
  }
}

type CollectionDeletion = {
  name: string
  deletedAt: number
}

export function normalizeServer(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) throw new CloudError('先填服务器地址')
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`
  return withProtocol.replace(/\/+$/, '')
}

export function readCloudServer(): string {
  return window.localStorage.getItem(SERVER_KEY) || defaultServer()
}

export function saveCloudServer(value: string): void {
  window.localStorage.setItem(SERVER_KEY, normalizeServer(value))
}

export function readCloudSession(): CloudSession | null {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<CloudSession>
    if (!parsed.server || !parsed.token || !parsed.user?.username) return null
    return {
      server: parsed.server,
      token: parsed.token,
      user: {
        id: String(parsed.user.id ?? ''),
        username: String(parsed.user.username),
        displayName: String(parsed.user.displayName ?? parsed.user.username),
        role: String(parsed.user.role ?? 'user'),
        avatar: String(parsed.user.avatar ?? ''),
        bio: String(parsed.user.bio ?? ''),
        official: Boolean(parsed.user.official)
      }
    }
  } catch {
    return null
  }
}

export function saveCloudSession(session: CloudSession): void {
  window.localStorage.setItem(SESSION_KEY, JSON.stringify(session))
}

export function clearCloudSession(): void {
  window.localStorage.removeItem(SESSION_KEY)
}

export function readCloudAutoSync(): boolean {
  return window.localStorage.getItem(AUTO_SYNC_KEY) !== '0'
}

export function saveCloudAutoSync(value: boolean): void {
  window.localStorage.setItem(AUTO_SYNC_KEY, value ? '1' : '0')
}

function lastSyncKey(session: CloudSession): string {
  return `happyemoji:cloud-last-sync:${encodeURIComponent(session.server)}:${encodeURIComponent(
    session.user.username
  )}`
}

function lastRevKey(session: CloudSession): string {
  return `happyemoji:cloud-last-rev:${encodeURIComponent(session.server)}:${encodeURIComponent(
    session.user.username
  )}`
}

export function readLastCloudSync(session: CloudSession): number {
  const value = Number(window.localStorage.getItem(lastSyncKey(session)))
  return Number.isFinite(value) && value > 0 ? value : 0
}

export function saveLastCloudSync(session: CloudSession): void {
  window.localStorage.setItem(lastSyncKey(session), String(Date.now()))
}

export function readLastCloudRev(session: CloudSession): number {
  const value = Number(window.localStorage.getItem(lastRevKey(session)))
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

export function saveLastCloudRev(session: CloudSession, revision: number): void {
  if (!Number.isFinite(revision) || revision <= 0) return
  window.localStorage.setItem(lastRevKey(session), String(Math.floor(revision)))
}

export function resetCloudSyncState(session: CloudSession): void {
  window.localStorage.removeItem(lastSyncKey(session))
  window.localStorage.removeItem(lastRevKey(session))
}

export function readCollectionDeletions(): CollectionDeletion[] {
  try {
    const raw = window.localStorage.getItem(COLLECTION_DELETIONS_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (item): item is CollectionDeletion =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as CollectionDeletion).name === 'string' &&
          Number((item as CollectionDeletion).deletedAt) > 0
      )
      .map((item) => ({ name: item.name, deletedAt: Number(item.deletedAt) }))
  } catch {
    return []
  }
}

export function rememberCollectionDeletion(name: string): void {
  const value = name.trim()
  if (!value) return
  const list = readCollectionDeletions().filter((item) => item.name !== value)
  list.push({ name: value, deletedAt: Date.now() })
  window.localStorage.setItem(COLLECTION_DELETIONS_KEY, JSON.stringify(list.slice(-500)))
}

export function forgetCollectionDeletion(name: string): void {
  const value = name.trim()
  if (!value) return
  const list = readCollectionDeletions().filter((item) => item.name !== value)
  window.localStorage.setItem(COLLECTION_DELETIONS_KEY, JSON.stringify(list))
}

export function clearCollectionDeletions(): void {
  window.localStorage.removeItem(COLLECTION_DELETIONS_KEY)
}

export function cloudDeviceId(): string {
  let id = window.localStorage.getItem(DEVICE_KEY)
  if (!id) {
    id = crypto.randomUUID()
    window.localStorage.setItem(DEVICE_KEY, id)
  }
  return id
}

type RequestOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  token?: string
  body?: BodyInit
  contentType?: string
}

export async function requestJson<T>(
  server: string,
  path: string,
  options: RequestOptions = {}
): Promise<T> {
  const headers: Record<string, string> = {}
  if (options.token) headers.Authorization = `Bearer ${options.token}`
  if (options.contentType) headers['Content-Type'] = options.contentType

  let response: Response
  try {
    response = await fetch(`${server}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body
    })
  } catch {
    throw new CloudError('连不上服务器，请确认后端已启动、地址和网络正确')
  }

  const text = await response.text()
  let data: unknown = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = null
  }

  const payload = data as { ok?: boolean; error?: string } | null
  if (!response.ok || !payload || payload.ok === false) {
    throw new CloudError(
      payload?.error ?? `请求失败（HTTP ${response.status}）`,
      response.status
    )
  }
  return data as T
}

type AuthPayload = {
  ok: true
  token: string
  user: CloudUser
}

function authSession(server: string, payload: AuthPayload): CloudSession {
  return {
    server: normalizeServer(server),
    token: payload.token,
    user: payload.user
  }
}

export async function registerAccount(
  server: string,
  username: string,
  password: string,
  inviteCode?: string
): Promise<CloudSession> {
  const body: Record<string, string> = {
    username: username.trim(),
    password,
    deviceId: cloudDeviceId()
  }
  const invite = inviteCode?.trim()
  if (invite) body.inviteCode = invite
  const payload = await requestJson<AuthPayload>(
    normalizeServer(server),
    '/api/auth/register',
    {
      method: 'POST',
      contentType: 'application/json',
      body: JSON.stringify(body)
    }
  )
  return authSession(server, payload)
}

export async function loginAccount(
  server: string,
  username: string,
  password: string
): Promise<CloudSession> {
  const payload = await requestJson<AuthPayload>(
    normalizeServer(server),
    '/api/auth/login',
    {
      method: 'POST',
      contentType: 'application/json',
      body: JSON.stringify({ username: username.trim(), password, deviceId: cloudDeviceId() })
    }
  )
  return authSession(server, payload)
}

function tokenExpiry(token: string): number {
  const segment = token.split('.')[1]
  if (!segment) return 0
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
  try {
    const payload = JSON.parse(atob(padded)) as { exp?: number }
    return Number(payload.exp) * 1000 || 0
  } catch {
    return 0
  }
}

export function cloudTokenNeedsRefresh(token: string, windowMs = 48 * 60 * 60 * 1000): boolean {
  const expiresAt = tokenExpiry(token)
  return expiresAt > 0 && expiresAt - Date.now() < windowMs
}

export async function refreshCloudToken(session: CloudSession): Promise<CloudSession> {
  const payload = await requestJson<{ ok: true; token: string }>(
    session.server,
    '/api/auth/refresh',
    { method: 'POST', token: session.token }
  )
  return { ...session, token: payload.token }
}

type ManifestPayload = {
  ok: true
  version: number
  exportedAt: number
  revision: number
  assets: LanAssetMeta[]
  collections: LanCollectionMeta[]
  tombstones: LanTombstone[]
  hashes?: string[]
}

export async function fetchCloudManifest(
  server: string,
  token: string,
  since = 0
): Promise<CloudManifest> {
  const payload = await requestJson<ManifestPayload>(
    server,
    `/api/sync/manifest?since=${Math.max(0, Math.floor(since))}`,
    { token }
  )
  return {
    version: Number(payload.version) || 1,
    exportedAt: Number(payload.exportedAt) || Date.now(),
    revision: Number(payload.revision) || 0,
    assets: Array.isArray(payload.assets) ? payload.assets : [],
    collections: Array.isArray(payload.collections) ? payload.collections : [],
    tombstones: Array.isArray(payload.tombstones) ? payload.tombstones : [],
    hashes: Array.isArray(payload.hashes)
      ? payload.hashes.filter((hash): hash is string => typeof hash === 'string')
      : []
  }
}

export async function uploadCloudBlob(
  server: string,
  token: string,
  hash: string,
  data: Uint8Array
): Promise<void> {
  const bytes = new Uint8Array(data.byteLength)
  bytes.set(data)
  await requestJson<{ ok: true }>(server, `/api/sync/blobs/${hash}`, {
    method: 'PUT',
    token,
    contentType: 'application/octet-stream',
    body: new Blob([bytes], { type: 'application/octet-stream' })
  })
}

export async function downloadCloudBlob(
  server: string,
  token: string,
  hash: string
): Promise<Uint8Array<ArrayBuffer>> {
  let response: Response
  try {
    response = await fetch(`${server}/api/sync/blobs/${hash}`, {
      headers: { Authorization: `Bearer ${token}` }
    })
  } catch {
    throw new CloudError('下载图片失败，请检查网络')
  }

  if (!response.ok) {
    let message = `下载图片失败（HTTP ${response.status}）`
    try {
      const payload = (await response.json()) as { error?: string }
      if (payload?.error) message = payload.error
    } catch {
      // 保持默认错误
    }
    throw new CloudError(message, response.status)
  }

  return new Uint8Array(await response.arrayBuffer())
}

type MetadataPayload = CloudMetadataResult & { ok: true }

export async function postCloudMetadata(
  server: string,
  token: string,
  patch: LanMetadataPatch
): Promise<CloudMetadataResult> {
  const payload = await requestJson<MetadataPayload>(server, '/api/sync/metadata', {
    method: 'POST',
    token,
    contentType: 'application/json',
    body: JSON.stringify(patch)
  })
  return {
    updated: Number(payload.updated) || 0,
    added: Number(payload.added) || 0,
    restored: Number(payload.restored) || 0,
    deleted: Number(payload.deleted) || 0,
    collections: Number(payload.collections) || 0,
    missingHashes: Array.isArray(payload.missingHashes) ? payload.missingHashes : [],
    conflicts: Array.isArray(payload.conflicts) ? payload.conflicts : [],
    revision: Number(payload.revision) || 0
  }
}

export async function deleteCloudTombstones(
  server: string,
  token: string,
  tombstones: LanTombstone[]
): Promise<{ deleted: number; revision: number }> {
  const payload = await requestJson<{ ok: true; deleted: number; revision: number }>(
    server,
    '/api/sync/delete',
    {
      method: 'POST',
      token,
      contentType: 'application/json',
      body: JSON.stringify({ tombstones })
    }
  )
  return {
    deleted: Number(payload.deleted) || 0,
    revision: Number(payload.revision) || 0
  }
}

export async function registerCloudDevice(
  session: CloudSession,
  name: string,
  platform: 'desktop' | 'android' | 'web'
): Promise<void> {
  await requestJson<{ ok: true }>(session.server, '/api/devices', {
    method: 'POST',
    token: session.token,
    contentType: 'application/json',
    body: JSON.stringify({ id: cloudDeviceId(), name, platform })
  })
}

export type CloudDevice = {
  id: string
  name: string
  platform: string
  lastSeenAt: number | null
  createdAt: number
  current: boolean
}

export async function fetchCloudDevices(session: CloudSession): Promise<CloudDevice[]> {
  const payload = await requestJson<{ ok: true; items: CloudDevice[] }>(
    session.server,
    '/api/devices',
    { token: session.token }
  )
  return Array.isArray(payload.items) ? payload.items : []
}

export async function revokeCloudDevice(session: CloudSession, deviceId: string): Promise<void> {
  await requestJson<{ ok: true }>(
    session.server,
    `/api/devices/${encodeURIComponent(deviceId)}`,
    { method: 'DELETE', token: session.token }
  )
}

export async function logoutCloudAccount(session: CloudSession): Promise<void> {
  await requestJson<{ ok: true }>(session.server, '/api/auth/logout', {
    method: 'POST',
    token: session.token
  })
}

export async function updateCloudProfile(
  session: CloudSession,
  patch: { displayName?: string; avatar?: string; bio?: string }
): Promise<CloudUser> {
  const payload = await requestJson<{ ok: true; user: CloudUser }>(session.server, '/api/me', {
    method: 'PATCH',
    token: session.token,
    contentType: 'application/json',
    body: JSON.stringify(patch)
  })
  return payload.user
}

export async function changeCloudPassword(
  session: CloudSession,
  currentPassword: string,
  newPassword: string
): Promise<CloudSession> {
  const payload = await requestJson<{ ok: true; token: string }>(
    session.server,
    '/api/auth/password',
    {
      method: 'POST',
      token: session.token,
      contentType: 'application/json',
      body: JSON.stringify({ currentPassword, newPassword })
    }
  )
  return { ...session, token: payload.token }
}

export async function deleteCloudAccount(
  session: CloudSession,
  password: string
): Promise<void> {
  await requestJson<{ ok: true }>(session.server, '/api/me', {
    method: 'DELETE',
    token: session.token,
    contentType: 'application/json',
    body: JSON.stringify({ password })
  })
}

export type CloudSyncUsage = {
  assets: number
  trashed: number
  tombstones: number
  blobs: number
  blobBytes: number
  posts: number
  quotaBytes: number
}

export async function fetchSyncUsage(session: CloudSession): Promise<CloudSyncUsage> {
  const payload = await requestJson<{ ok: true } & CloudSyncUsage>(
    session.server,
    '/api/sync/usage',
    { token: session.token }
  )
  return {
    assets: Number(payload.assets) || 0,
    trashed: Number(payload.trashed) || 0,
    tombstones: Number(payload.tombstones) || 0,
    blobs: Number(payload.blobs) || 0,
    blobBytes: Number(payload.blobBytes) || 0,
    posts: Number(payload.posts) || 0,
    quotaBytes: Number(payload.quotaBytes) || 0
  }
}

export type CloudSyncLog = {
  id: string
  uploaded: number
  downloaded: number
  updated: number
  deleted: number
  conflicts: number
  failed: number
  durationMs: number
  deviceName: string
  createdAt: number
}

export async function postSyncLog(
  session: CloudSession,
  log: {
    uploaded: number
    downloaded: number
    updated: number
    deleted: number
    conflicts: number
    failed: number
    durationMs: number
    deviceName?: string
  }
): Promise<void> {
  await requestJson<{ ok: true }>(session.server, '/api/sync/logs', {
    method: 'POST',
    token: session.token,
    contentType: 'application/json',
    body: JSON.stringify(log)
  })
}

export async function fetchSyncLogs(session: CloudSession, limit = 8): Promise<CloudSyncLog[]> {
  const payload = await requestJson<{ ok: true; items: CloudSyncLog[] }>(
    session.server,
    `/api/sync/logs?limit=${Math.max(1, Math.min(50, limit))}`,
    { token: session.token }
  )
  return Array.isArray(payload.items) ? payload.items : []
}
