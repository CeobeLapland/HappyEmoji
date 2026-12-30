import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'
import path from 'node:path'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { config } from './config.js'
import {
  bumpRevision,
  db,
  getAssetByHash,
  getUser,
  transaction,
  type AssetRow,
  type CollectionRow,
  type CommentRow,
  type PostItemRow,
  type PostRow,
  type ReportRow,
  type TombstoneRow,
  type UserRow
} from './db.js'
import { requireUser } from './auth.js'
import { broadcast, emitToUser } from './events.js'

export type AssetMeta = {
  id: string
  hash: string
  name: string
  type: 'static' | 'animated'
  format: string
  width: number
  height: number
  bytes: number
  createdAt: number
  updatedAt?: number
  favorite?: boolean
  tags?: string[]
  note?: string
  ocrText?: string
  collectionIds?: string[]
  manualOrder?: number
}

export type CollectionMeta = {
  id: string
  name: string
  createdAt: number
  parentId?: string | null
}

export type TombstoneMeta = {
  hash: string
  deletedAt: number
}

export type ConflictMeta = {
  hash: string
  serverUpdatedAt: number
  clientUpdatedAt: number
  serverAsset: AssetMeta
  clientAsset: AssetMeta
}

export const assetSchema = z.object({
  id: z.string().min(1).max(80),
  hash: z
    .string()
    .regex(/^[a-f0-9]{64}$/i)
    .transform((value) => value.toLowerCase()),
  name: z.string().min(1).max(120),
  type: z.enum(['static', 'animated']),
  format: z.string().min(1).max(16),
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
  bytes: z.number().int().nonnegative(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative().optional(),
  favorite: z.boolean().optional(),
  tags: z.array(z.string().max(80)).max(200).optional(),
  note: z.string().max(20000).optional(),
  ocrText: z.string().max(20000).optional(),
  collectionIds: z.array(z.string().max(80)).max(200).optional(),
  manualOrder: z.number().optional()
})

export const collectionSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(120),
  createdAt: z.number().int().nonnegative(),
  parentId: z.union([z.string().max(80), z.null()]).optional()
})

export const tombstoneSchema = z.object({
  hash: z
    .string()
    .regex(/^[a-f0-9]{64}$/i)
    .transform((value) => value.toLowerCase()),
  deletedAt: z.number().int().nonnegative()
})

export const patchSchema = z.object({
  assets: z.array(assetSchema).max(20000).default([]),
  collections: z.array(collectionSchema).max(5000).default([]),
  tombstones: z.array(tombstoneSchema).max(20000).default([])
})

export const syncDeleteSchema = z.object({
  tombstones: z.array(tombstoneSchema).min(1).max(20000)
})

export const postUpdateSchema = z.object({
  title: z.string().trim().min(1).max(80),
  description: z.string().max(2000).default(''),
  tags: z.array(z.string().trim().min(1).max(24)).max(10).default([]),
  series: z.string().trim().max(24).default('')
})

export const postScheduleSchema = z.object({
  scheduledAt: z.number().int().positive().nullable()
})

export const adminPinSchema = z.object({
  pinned: z.boolean()
})

export const adminOfficialSchema = z.object({
  official: z.boolean()
})

export const postStatusSchema = z.object({
  status: z.enum(['published', 'pending', 'hidden'])
})

export const adminPostBatchSchema = z.object({
  ids: z.array(z.string().min(1).max(80)).min(1).max(1000),
  action: z.enum(['published', 'hidden', 'delete'])
})

export const reportCreateSchema = z.object({
  reason: z.enum(['illegal', 'adult', 'ads', 'copyright', 'other']),
  detail: z.string().trim().max(500).default('')
})

export const reportResolveSchema = z.object({
  action: z.enum(['dismiss', 'hide'])
})

export const adminSettingsSchema = z.object({
  postReview: z.boolean().optional(),
  registrationOpen: z.boolean().optional(),
  registrationInvite: z.string().trim().max(80).optional(),
  registrationLimit: z.number().int().min(0).max(1_000_000).optional(),
  newUserQuotaBytes: z.number().int().min(0).max(1_000_000_000_000).optional()
})

export const adminQuotaSchema = z.object({
  quotaBytes: z.number().int().min(0).max(1_000_000_000_000)
})

export const registerSchema = z.object({
  username: z
    .string()
    .min(3)
    .max(32)
    .regex(/^[a-zA-Z0-9_-]+$/, '用户名只能包含字母、数字、下划线和短横线'),
  password: z.string().min(6).max(72),
  displayName: z.string().trim().min(1).max(32).optional(),
  deviceId: z.string().min(1).max(80).optional(),
  inviteCode: z.string().trim().max(80).optional()
})

export const loginSchema = z.object({
  username: z.string().min(1).max(32),
  password: z.string().min(1).max(72),
  deviceId: z.string().min(1).max(80).optional()
})

const avatarSchema = z
  .string()
  .trim()
  .max(80000, '头像图片太大，请换一张')
  .refine(
    (value) =>
      value === '' ||
      Array.from(value).length <= 8 ||
      /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value),
    '头像格式不合法，只支持 emoji 或上传的 PNG/JPG/WebP 图片'
  )

export const profileUpdateSchema = z.object({
  displayName: z.string().trim().min(1, '昵称不能为空').max(32, '昵称最多 32 个字').optional(),
  avatar: avatarSchema.optional(),
  bio: z.string().trim().max(120, '简介最多 120 个字').optional()
})

export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1).max(72),
  newPassword: z.string().min(6, '新密码至少 6 位').max(72)
})

export const accountDeleteSchema = z.object({
  password: z.string().min(1).max(72)
})

export const notificationReadSchema = z.object({
  ids: z.array(z.string().min(1).max(80)).max(200).optional(),
  group: z.enum(['comments', 'likes', 'follows', 'system']).optional()
})

const clockSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, '免打扰时间格式应为 HH:MM')

export const notificationPrefsSchema = z.object({
  muted: z.object({
    comments: z.boolean(),
    likes: z.boolean(),
    follows: z.boolean(),
    system: z.boolean()
  }),
  dnd: z.object({
    enabled: z.boolean(),
    start: clockSchema,
    end: clockSchema
  })
})

export const followGroupCreateSchema = z.object({
  name: z.string().trim().min(1, '分组名称不能为空').max(16, '分组名称最多 16 个字')
})

export const followPrefsSchema = z.object({
  notifyPosts: z.boolean().optional(),
  groupId: z.string().max(80).nullable().optional()
})

export const syncLogSchema = z.object({
  uploaded: z.number().int().nonnegative().default(0),
  downloaded: z.number().int().nonnegative().default(0),
  updated: z.number().int().nonnegative().default(0),
  deleted: z.number().int().nonnegative().default(0),
  conflicts: z.number().int().nonnegative().default(0),
  failed: z.number().int().nonnegative().default(0),
  durationMs: z.number().int().nonnegative().default(0),
  deviceName: z.string().trim().max(80).optional()
})

export const adminRoleSchema = z.object({
  role: z.enum(['user', 'admin'])
})

export const adminStatusSchema = z.object({
  disabled: z.boolean()
})

export const adminPasswordSchema = z.object({
  newPassword: z.string().min(6, '新密码至少 6 位').max(72)
})

export const appealCreateSchema = z.object({
  reason: z.string().trim().min(1, '请填写申诉理由').max(500, '申诉理由最多 500 字')
})

export const appealResolveSchema = z.object({
  action: z.enum(['accept', 'reject'])
})

export const deviceSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(80),
  platform: z.enum(['desktop', 'android', 'web'])
})

export const postCreateSchema = z.object({
  title: z.string().trim().min(1).max(80),
  description: z.string().max(2000).default(''),
  tags: z.array(z.string().trim().min(1).max(24)).max(10).default([]),
  collectionId: z.string().min(1).max(80).optional(),
  assetHashes: z
    .array(
      z
        .string()
        .regex(/^[a-f0-9]{64}$/i)
        .transform((value) => value.toLowerCase())
    )
    .max(50)
    .optional(),
  draft: z.boolean().optional(),
  series: z.string().trim().max(24).optional(),
  scheduledAt: z.number().int().positive().optional()
})

export const commentCreateSchema = z.object({
  content: z.string().trim().min(1).max(500),
  parentId: z.string().trim().min(1).max(80).optional()
})

export const guestCommentSchema = z.object({
  name: z.string().trim().min(1, '昵称不能为空').max(20, '昵称最多 20 个字'),
  content: z.string().trim().min(1, '评论不能为空').max(500, '评论最多 500 个字')
})

export function sendError(
  reply: FastifyReply,
  status: number,
  code: string,
  message: string
): undefined {
  reply.code(status).send({ ok: false, code, error: message })
  return undefined
}

export function parseZod<T>(schema: z.ZodType<T>, value: unknown, reply: FastifyReply): T | null {
  const result = schema.safeParse(value)
  if (!result.success) {
    reply.code(400).send({
      ok: false,
      code: 'INVALID_INPUT',
      error: result.error.issues[0]?.message ?? '请求参数不合法'
    })
    return null
  }
  return result.data
}

export function stamp(meta: { updatedAt?: number; createdAt?: number }): number {
  return Number(meta.updatedAt) || Number(meta.createdAt) || 0
}

export function metadataChanged(current: AssetRow, meta: AssetMeta): boolean {
  return (
    current.name !== meta.name ||
    current.type !== meta.type ||
    current.format !== meta.format ||
    Number(current.width) !== meta.width ||
    Number(current.height) !== meta.height ||
    Number(current.bytes) !== meta.bytes ||
    Number(current.favorite) !== (meta.favorite ? 1 : 0) ||
    current.tags !== JSON.stringify(meta.tags ?? []) ||
    current.note !== (meta.note ?? '') ||
    current.ocr_text !==
      (typeof meta.ocrText === 'string' ? meta.ocrText : current.ocr_text) ||
    current.collection_ids !== JSON.stringify(meta.collectionIds ?? []) ||
    (current.manual_order === null || current.manual_order === undefined
      ? null
      : Number(current.manual_order)) !==
      (typeof meta.manualOrder === 'number' ? meta.manualOrder : null)
  )
}

export function parseStringArray(text: string): string[] {
  try {
    const value = JSON.parse(text)
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

export function rowToAsset(row: AssetRow): AssetMeta {
  return {
    id: row.id,
    hash: row.hash,
    name: row.name,
    type: row.type === 'animated' ? 'animated' : 'static',
    format: row.format,
    width: Number(row.width),
    height: Number(row.height),
    bytes: Number(row.bytes),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    favorite: Number(row.favorite) === 1,
    tags: parseStringArray(row.tags),
    note: row.note ?? '',
    ocrText: row.ocr_text || undefined,
    collectionIds: parseStringArray(row.collection_ids),
    manualOrder:
      row.manual_order === null || row.manual_order === undefined
        ? undefined
        : Number(row.manual_order)
  }
}

export function rowToCollection(row: CollectionRow): CollectionMeta {
  return {
    id: row.id,
    name: row.name,
    createdAt: Number(row.created_at),
    parentId: row.parent_id ? row.parent_id : null
  }
}

const MIME_BY_FORMAT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp'
}

export function mimeForFormat(format: string): string {
  return MIME_BY_FORMAT[format.toLowerCase()] ?? 'application/octet-stream'
}

export function getPost(postId: string): PostRow | undefined {
  return db.prepare('SELECT * FROM posts WHERE id = ?').get(postId) as PostRow | undefined
}

// 作者筛选：支持用户 id、用户名或昵称，优先精确匹配 id / 用户名
export function resolveAuthorId(value: string): string | null {
  const keyword = value.trim()
  if (!keyword) return null
  const row = db
    .prepare(
      `SELECT id FROM users
       WHERE id = ? OR username = ? COLLATE NOCASE OR display_name = ? COLLATE NOCASE
       ORDER BY CASE WHEN id = ? THEN 0 WHEN username = ? COLLATE NOCASE THEN 1 ELSE 2 END
       LIMIT 1`
    )
    .get(keyword, keyword, keyword, keyword, keyword) as { id: string } | undefined
  return row?.id ?? null
}

export function getPostItems(postId: string): PostItemRow[] {
  return db
    .prepare('SELECT * FROM post_items WHERE post_id = ? ORDER BY position ASC')
    .all(postId) as PostItemRow[]
}

export function postCanView(post: PostRow, viewer: { id: string; role: string }): boolean {
  return post.status === 'published' || post.user_id === viewer.id || viewer.role === 'admin'
}

export function isConfiguredAdmin(username: string): boolean {
  return config.adminUsernames.includes(username.toLowerCase())
}

export function getSetting(key: string): string | undefined {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined
  return row?.value
}

export function setSetting(key: string, value: string): void {
  db.prepare(
    `INSERT INTO app_settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, value)
}

export function isPostReviewEnabled(): boolean {
  return getSetting('post_review') === '1'
}

function settingNumber(key: string, fallback: number): number {
  const raw = getSetting(key)
  if (raw === undefined || raw.trim() === '') return fallback
  const value = Number(raw)
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback
}

export type RegistrationPolicy = {
  open: boolean
  invite: string
  limit: number
  newUserQuotaBytes: number
}

// 注册治理：app_settings 优先，未设置时回退到环境变量 / 默认值
export function getRegistrationPolicy(): RegistrationPolicy {
  const openRaw = getSetting('registration_open')
  return {
    open: openRaw === undefined ? config.registrationOpen : openRaw === '1',
    invite: getSetting('registration_invite') ?? config.registrationInvite,
    limit: settingNumber('registration_limit', config.registrationLimit),
    newUserQuotaBytes: settingNumber('new_user_quota_bytes', config.newUserQuotaBytes)
  }
}

export function getAdminSettings(): {
  postReview: boolean
  registrationOpen: boolean
  registrationInvite: string
  registrationLimit: number
  newUserQuotaBytes: number
  defaultQuotaBytes: number
} {
  const policy = getRegistrationPolicy()
  return {
    postReview: isPostReviewEnabled(),
    registrationOpen: policy.open,
    registrationInvite: policy.invite,
    registrationLimit: policy.limit,
    newUserQuotaBytes: policy.newUserQuotaBytes,
    defaultQuotaBytes: config.storageQuotaBytes
  }
}

export function publicComments(postId: string): {
  id: string
  content: string
  createdAt: number
  authorName: string
  parentId: string | null
  replyToName: string | null
}[] {
  const rows = db
    .prepare(
      `SELECT c.*, u.display_name
       FROM comments c
       LEFT JOIN users u ON u.id = c.user_id
       WHERE c.post_id = ? AND c.status = 'visible'
       ORDER BY c.created_at ASC`
    )
    .all(postId) as (CommentRow & { display_name: string | null })[]

  const authorById = new Map(
    rows.map((row) => [row.id, row.display_name || row.author_name || '匿名用户'])
  )

  return rows.map((row) => ({
    id: row.id,
    content: row.content,
    createdAt: Number(row.created_at),
    authorName: row.display_name || row.author_name || '匿名用户',
    parentId: row.parent_id ?? null,
    replyToName: row.parent_id ? (authorById.get(row.parent_id) ?? null) : null
  }))
}

export function commentThreadIds(rootId: string, onlyVisible = false): string[] {
  const ids: string[] = []
  let frontier = [rootId]
  while (frontier.length > 0) {
    ids.push(...frontier)
    const placeholders = frontier.map(() => '?').join(',')
    const rows = db
      .prepare(
        `SELECT id FROM comments WHERE parent_id IN (${placeholders})${
          onlyVisible ? " AND status = 'visible'" : ''
        }`
      )
      .all(...frontier) as { id: string }[]
    frontier = rows.map((row) => row.id)
  }
  return ids
}

export function requireAdmin(request: FastifyRequest, reply: FastifyReply): UserRow | null {
  const payload = requireUser(request, reply)
  if (!payload) return null
  const user = getUser(payload.uid)
  if (!user) {
    sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
    return null
  }
  if (user.role !== 'admin') {
    sendError(reply, 403, 'ADMIN_REQUIRED', '需要管理员权限')
    return null
  }
  return user
}

export function postAuthor(post: PostRow): { id: string; displayName: string; avatar: string } {
  const user = getUser(post.user_id)
  return {
    id: post.user_id,
    displayName: user?.display_name ?? '匿名用户',
    avatar: user?.avatar ?? ''
  }
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    const map: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }
    return map[char] ?? char
  })
}

export type ReportTargetInfo = {
  postId: string | null
  postTitle: string
  postStatus: string | null
  commentContent: string | null
  authorName: string
}

export function reportTargetInfo(report: ReportRow): ReportTargetInfo | null {
  if (report.target_type === 'post') {
    const post = getPost(report.target_id)
    if (!post) return null
    return {
      postId: post.id,
      postTitle: post.title,
      postStatus: post.status,
      commentContent: null,
      authorName: postAuthor(post).displayName
    }
  }

  const comment = db
    .prepare('SELECT * FROM comments WHERE id = ?')
    .get(report.target_id) as CommentRow | undefined
  if (!comment) return null
  const post = getPost(comment.post_id)
  const author = getUser(comment.user_id)
  return {
    postId: post?.id ?? null,
    postTitle: post?.title ?? '',
    postStatus: post?.status ?? null,
    commentContent: comment.content,
    authorName: author?.display_name || comment.author_name || '匿名用户'
  }
}

// 批量组装帖子摘要：把 items / 作者 / 当前用户点赞收藏一次查完，避免 Feed 等列表 N+1 查询
export function postSummaries(posts: PostRow[], viewerId: string): Record<string, unknown>[] {
  if (posts.length === 0) return []
  const postIds = posts.map((post) => post.id)
  const placeholders = postIds.map(() => '?').join(',')

  const itemRows = db
    .prepare(
      `SELECT post_id, id FROM post_items
       WHERE post_id IN (${placeholders})
       ORDER BY post_id ASC, position ASC`
    )
    .all(...postIds) as { post_id: string; id: string }[]
  const itemCountById = new Map<string, number>()
  const coverItemById = new Map<string, string>()
  for (const row of itemRows) {
    itemCountById.set(row.post_id, (itemCountById.get(row.post_id) ?? 0) + 1)
    if (!coverItemById.has(row.post_id)) coverItemById.set(row.post_id, row.id)
  }

  const authorIds = Array.from(new Set(posts.map((post) => post.user_id)))
  const authorPlaceholders = authorIds.map(() => '?').join(',')
  const authorRows = db
    .prepare(
      `SELECT id, display_name, avatar, role, official FROM users WHERE id IN (${authorPlaceholders})`
    )
    .all(...authorIds) as {
    id: string
    display_name: string
    avatar: string
    role: string
    official: number
  }[]
  const authorById = new Map(authorRows.map((row) => [row.id, row]))

  const likedIds = new Set(
    (
      db
        .prepare(
          `SELECT post_id FROM post_likes WHERE user_id = ? AND post_id IN (${placeholders})`
        )
        .all(viewerId, ...postIds) as { post_id: string }[]
    ).map((row) => row.post_id)
  )
  const favoritedIds = new Set(
    (
      db
        .prepare(
          `SELECT post_id FROM post_favorites WHERE user_id = ? AND post_id IN (${placeholders})`
        )
        .all(viewerId, ...postIds) as { post_id: string }[]
    ).map((row) => row.post_id)
  )

  return posts.map((post) => {
    const author = authorById.get(post.user_id)
    return {
      id: post.id,
      title: post.title,
      description: post.description,
      tags: parseStringArray(post.tags),
      series: post.series ?? '',
      pinned: Number(post.pinned ?? 0) === 1,
      scheduledAt: post.scheduled_at ? Number(post.scheduled_at) : null,
      status: post.status,
      author: {
        id: post.user_id,
        displayName: author?.display_name ?? '匿名用户',
        avatar: author?.avatar ?? '',
        role: author?.role ?? 'user',
        official: Number(author?.official ?? 0) === 1
      },
      createdAt: Number(post.created_at),
      updatedAt: Number(post.updated_at),
      likeCount: Number(post.like_count),
      favoriteCount: Number(post.favorite_count),
      commentCount: Number(post.comment_count),
      viewCount: Number(post.view_count ?? 0),
      importCount: Number(post.import_count ?? 0),
      itemCount: itemCountById.get(post.id) ?? 0,
      coverItemId: coverItemById.get(post.id) ?? null,
      liked: likedIds.has(post.id),
      favorited: favoritedIds.has(post.id)
    }
  })
}

export function postSummary(post: PostRow, viewerId: string): Record<string, unknown> {
  const [summary] = postSummaries([post], viewerId)
  return summary ?? {}
}

export function upsertTombstone(
  userId: string,
  hash: string,
  deletedAt: number,
  allocateRevision?: () => number
): boolean {
  const existing = db
    .prepare('SELECT deleted_at FROM tombstones WHERE user_id = ? AND hash = ?')
    .get(userId, hash) as { deleted_at: number } | undefined
  if (existing && Number(existing.deleted_at) >= deletedAt) return false

  const rev = allocateRevision ? allocateRevision() : bumpRevision(userId)
  db.prepare(
    `INSERT INTO tombstones (user_id, hash, deleted_at, rev)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, hash) DO UPDATE SET
       deleted_at = excluded.deleted_at,
       rev = excluded.rev`
  ).run(userId, hash, deletedAt, rev)
  return true
}

export function applyTombstone(
  userId: string,
  tombstone: TombstoneMeta,
  allocateRevision?: () => number
): boolean {
  const asset = getAssetByHash(userId, tombstone.hash)
  if (!asset) {
    return upsertTombstone(userId, tombstone.hash, tombstone.deletedAt, allocateRevision)
  }

  if (asset.deleted_at !== null) {
    if (Number(asset.deleted_at) < tombstone.deletedAt) {
      const rev = allocateRevision ? allocateRevision() : bumpRevision(userId)
      db.prepare(
        'UPDATE assets SET deleted_at = ?, rev = ? WHERE user_id = ? AND hash = ?'
      ).run(tombstone.deletedAt, rev, userId, tombstone.hash)
      return true
    }
    return false
  }

  if (tombstone.deletedAt > Number(asset.updated_at)) {
    const rev = allocateRevision ? allocateRevision() : bumpRevision(userId)
    db.prepare(
      'UPDATE assets SET deleted_at = ?, rev = ? WHERE user_id = ? AND hash = ?'
    ).run(tombstone.deletedAt, rev, userId, tombstone.hash)
    return true
  }
  return false
}

export type NotificationGroup = 'comments' | 'likes' | 'follows' | 'system'

export const NOTIFICATION_GROUPS: Record<NotificationGroup, readonly string[]> = {
  comments: ['comment', 'reply', 'mention'],
  likes: ['like', 'favorite', 'comment_like', 'import'],
  follows: ['follow', 'follow_post'],
  system: ['report_result', 'appeal_result', 'system']
}

export function notificationGroupOfType(type: string): NotificationGroup {
  for (const group of Object.keys(NOTIFICATION_GROUPS) as NotificationGroup[]) {
    if ((NOTIFICATION_GROUPS[group] as readonly string[]).includes(type)) return group
  }
  return 'likes'
}

export type NotificationPrefs = {
  muted: Record<NotificationGroup, boolean>
  dnd: { enabled: boolean; start: string; end: string }
}

export function defaultNotificationPrefs(): NotificationPrefs {
  return {
    muted: { comments: false, likes: false, follows: false, system: false },
    dnd: { enabled: false, start: '22:00', end: '08:00' }
  }
}

export function getNotificationPrefs(userId: string): NotificationPrefs {
  const fallback = defaultNotificationPrefs()
  const row = db
    .prepare('SELECT prefs FROM user_notification_prefs WHERE user_id = ?')
    .get(userId) as { prefs: string } | undefined
  if (!row) return fallback
  try {
    const raw = JSON.parse(row.prefs) as Partial<NotificationPrefs>
    return {
      muted: {
        comments: Boolean(raw.muted?.comments),
        likes: Boolean(raw.muted?.likes),
        follows: Boolean(raw.muted?.follows),
        system: Boolean(raw.muted?.system)
      },
      dnd: {
        enabled: Boolean(raw.dnd?.enabled),
        start:
          typeof raw.dnd?.start === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.dnd.start)
            ? raw.dnd.start
            : fallback.dnd.start,
        end:
          typeof raw.dnd?.end === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.dnd.end)
            ? raw.dnd.end
            : fallback.dnd.end
      }
    }
  } catch {
    return fallback
  }
}

export function saveNotificationPrefs(userId: string, prefs: NotificationPrefs): NotificationPrefs {
  const normalized: NotificationPrefs = {
    muted: {
      comments: Boolean(prefs.muted.comments),
      likes: Boolean(prefs.muted.likes),
      follows: Boolean(prefs.muted.follows),
      system: Boolean(prefs.muted.system)
    },
    dnd: { enabled: Boolean(prefs.dnd.enabled), start: prefs.dnd.start, end: prefs.dnd.end }
  }
  db.prepare(
    `INSERT INTO user_notification_prefs (user_id, prefs, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET prefs = excluded.prefs, updated_at = excluded.updated_at`
  ).run(userId, JSON.stringify(normalized), Date.now())
  return normalized
}

function clockMinutes(value: string): number {
  const [hour, minute] = value.split(':').map((part) => Number(part))
  return (hour || 0) * 60 + (minute || 0)
}

// 免打扰时段支持跨午夜（如 22:00–08:00）；起止相同视为不生效
export function isInDndWindow(dnd: NotificationPrefs['dnd'], now = new Date()): boolean {
  if (!dnd.enabled) return false
  const start = clockMinutes(dnd.start)
  const end = clockMinutes(dnd.end)
  if (start === end) return false
  const current = now.getHours() * 60 + now.getMinutes()
  return start < end ? current >= start && current < end : current >= start || current < end
}

export function notifyUser(input: {
  userId: string
  type:
    | 'comment'
    | 'reply'
    | 'like'
    | 'favorite'
    | 'import'
    | 'report_result'
    | 'comment_like'
    | 'mention'
    | 'appeal_result'
    | 'follow'
    | 'follow_post'
    | 'system'
  actorId?: string
  actorName?: string
  postId?: string
  commentId?: string
  text?: string
  dedupe?: boolean
  allowSelf?: boolean
}): void {
  const userId = input.userId
  if (!userId) return
  if (input.actorId && input.actorId === userId && !input.allowSelf) return

  // 分类静音：直接不生成通知；免打扰时段内仍写入库，但不发实时推送
  const prefs = getNotificationPrefs(userId)
  if (prefs.muted[notificationGroupOfType(input.type)]) return
  const silent = isInDndWindow(prefs.dnd)

  const now = Date.now()
  const actorId = input.actorId ?? ''
  const postId = input.postId ?? ''
  const commentId = input.commentId ?? ''
  const text = input.text ?? ''

  const emit = (): void => {
    if (silent) return
    const unread = Number(
      (
        db
          .prepare('SELECT COUNT(*) AS count FROM notifications WHERE user_id = ? AND read = 0')
          .get(userId) as { count: number }
      ).count
    )
    emitToUser(userId, 'notification', {
      unread,
      type: input.type,
      text,
      postId,
      commentId,
      createdAt: now
    })
  }

  if (input.dedupe) {
    const existing = db
      .prepare(
        `SELECT id FROM notifications
         WHERE user_id = ? AND type = ? AND actor_id = ? AND post_id = ? AND comment_id = ?`
      )
      .get(userId, input.type, actorId, postId, commentId) as { id: string } | undefined
    if (existing) {
      db.prepare('UPDATE notifications SET text = ?, read = 0, created_at = ? WHERE id = ?').run(
        text,
        now,
        existing.id
      )
      emit()
      return
    }
  }

  db.prepare(
    `INSERT INTO notifications (
       id, user_id, type, actor_id, actor_name, post_id, comment_id, text, read, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(
    randomUUID(),
    userId,
    input.type,
    actorId,
    input.actorName ?? '',
    postId,
    commentId,
    text,
    now
  )

  // 每个用户最多保留 300 条通知
  db.prepare(
    `DELETE FROM notifications WHERE user_id = ? AND id NOT IN (
       SELECT id FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 300
     )`
  ).run(userId, userId)
  emit()
}

// 关注新帖提醒：给开启提醒的粉丝发 follow_post 通知（粉丝可在关注设置或通知偏好里关闭）
export function notifyFollowersOfNewPost(post: PostRow): void {
  const author = getUser(post.user_id)
  const authorName = author?.display_name ?? '你关注的人'
  const followers = db
    .prepare(
      `SELECT f.follower_id FROM user_follows f
       JOIN users u ON u.id = f.follower_id
       WHERE f.following_id = ? AND f.notify_posts = 1 AND u.disabled = 0
       ORDER BY f.created_at DESC LIMIT 500`
    )
    .all(post.user_id) as { follower_id: string }[]
  if (followers.length === 0) return
  const preview = post.description.trim().slice(0, 40)
  for (const row of followers) {
    notifyUser({
      userId: row.follower_id,
      type: 'follow_post',
      actorId: post.user_id,
      actorName: authorName,
      postId: post.id,
      text: `${authorName} 发布了新帖《${post.title}》${preview ? `：${preview}` : ''}`
    })
  }
}

// 定时发布调度：把到期的 scheduled 帖子转为 published（开启先审后发时进入 pending），并通知作者与粉丝
export function publishDueScheduledPosts(now = Date.now()): number {
  const rows = db
    .prepare(
      "SELECT * FROM posts WHERE status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= ? ORDER BY scheduled_at ASC LIMIT 100"
    )
    .all(now) as PostRow[]
  if (rows.length === 0) return 0
  let publishedCount = 0
  for (const post of rows) {
    const status = isPostReviewEnabled() ? 'pending' : 'published'
    db.prepare(
      'UPDATE posts SET status = ?, scheduled_at = NULL, updated_at = ? WHERE id = ?'
    ).run(status, now, post.id)
    const fresh = getPost(post.id)
    if (!fresh) continue
    if (status === 'published') {
      publishedCount += 1
      const author = getUser(fresh.user_id)
      broadcast('post', {
        id: fresh.id,
        title: fresh.title,
        author: {
          id: fresh.user_id,
          displayName: author?.display_name ?? '匿名用户',
          avatar: author?.avatar ?? ''
        },
        createdAt: Number(fresh.created_at)
      })
      notifyFollowersOfNewPost(fresh)
    }
    notifyUser({
      userId: fresh.user_id,
      type: 'system',
      postId: fresh.id,
      text:
        status === 'published'
          ? `你定时发布的《${fresh.title}》已发布到社区`
          : `你定时发布的《${fresh.title}》已提交，等待管理员审核`,
      allowSelf: true
    })
  }
  return publishedCount
}

export function logAdmin(
  admin: UserRow,
  action: string,
  targetType = '',
  targetId = '',
  detail = ''
): void {
  db.prepare(
    `INSERT INTO admin_logs (id, admin_id, admin_name, action, target_type, target_id, detail, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    randomUUID(),
    admin.id,
    admin.display_name || admin.username,
    action,
    targetType,
    targetId,
    detail.slice(0, 500),
    Date.now()
  )
}

export function deletePostRows(post: PostRow): void {
  const commentIds = db
    .prepare('SELECT id FROM comments WHERE post_id = ?')
    .all(post.id) as { id: string }[]
  for (const { id } of commentIds) {
    db.prepare('DELETE FROM reports WHERE target_type = ? AND target_id = ?').run('comment', id)
  }
  db.prepare('DELETE FROM reports WHERE target_type = ? AND target_id = ?').run('post', post.id)
  db.prepare('DELETE FROM post_items WHERE post_id = ?').run(post.id)
  db.prepare('DELETE FROM post_likes WHERE post_id = ?').run(post.id)
  db.prepare('DELETE FROM post_favorites WHERE post_id = ?').run(post.id)
  db.prepare('DELETE FROM post_views WHERE post_id = ?').run(post.id)
  db.prepare('DELETE FROM wiki_entry_posts WHERE post_id = ?').run(post.id)
  db.prepare(
    'DELETE FROM comment_likes WHERE comment_id IN (SELECT id FROM comments WHERE post_id = ?)'
  ).run(post.id)
  db.prepare('DELETE FROM comments WHERE post_id = ?').run(post.id)
  db.prepare('DELETE FROM appeals WHERE post_id = ?').run(post.id)
  db.prepare('DELETE FROM notifications WHERE post_id = ?').run(post.id)
  db.prepare('DELETE FROM posts WHERE id = ?').run(post.id)
}

export function removePostBlobs(postId: string): void {
  rmSync(path.join(config.postBlobDir, postId), { recursive: true, force: true })
}

export function deletePostCompletely(post: PostRow): void {
  transaction(() => deletePostRows(post))
  removePostBlobs(post.id)
}

export function deleteUserData(userId: string): void {
  const postIds: string[] = []
  transaction(() => {
    const posts = db.prepare('SELECT * FROM posts WHERE user_id = ?').all(userId) as PostRow[]
    for (const post of posts) {
      postIds.push(post.id)
      deletePostRows(post)
    }

    const myComments = db
      .prepare('SELECT * FROM comments WHERE user_id = ?')
      .all(userId) as CommentRow[]
    for (const comment of myComments) {
      if (comment.status === 'visible') {
        db.prepare(
          'UPDATE posts SET comment_count = MAX(comment_count - 1, 0) WHERE id = ?'
        ).run(comment.post_id)
      }
      db.prepare('UPDATE comments SET parent_id = NULL WHERE parent_id = ?').run(comment.id)
      db.prepare('DELETE FROM comment_likes WHERE comment_id = ?').run(comment.id)
      db.prepare('DELETE FROM comments WHERE id = ?').run(comment.id)
    }

    const likedPosts = db
      .prepare('SELECT post_id FROM post_likes WHERE user_id = ?')
      .all(userId) as { post_id: string }[]
    db.prepare('DELETE FROM post_likes WHERE user_id = ?').run(userId)
    for (const { post_id } of likedPosts) {
      db.prepare(
        'UPDATE posts SET like_count = (SELECT COUNT(*) FROM post_likes WHERE post_id = posts.id) WHERE id = ?'
      ).run(post_id)
    }

    const favoritePosts = db
      .prepare('SELECT post_id FROM post_favorites WHERE user_id = ?')
      .all(userId) as { post_id: string }[]
    db.prepare('DELETE FROM post_favorites WHERE user_id = ?').run(userId)
    for (const { post_id } of favoritePosts) {
      db.prepare(
        'UPDATE posts SET favorite_count = (SELECT COUNT(*) FROM post_favorites WHERE post_id = posts.id) WHERE id = ?'
      ).run(post_id)
    }

    db.prepare('DELETE FROM reports WHERE reporter_id = ?').run(userId)
    db.prepare('DELETE FROM comment_likes WHERE user_id = ?').run(userId)
    db.prepare('DELETE FROM appeals WHERE user_id = ?').run(userId)
    db.prepare('DELETE FROM notifications WHERE user_id = ? OR actor_id = ?').run(userId, userId)
    db.prepare('DELETE FROM user_follows WHERE follower_id = ? OR following_id = ?').run(
      userId,
      userId
    )
    db.prepare('DELETE FROM follow_groups WHERE user_id = ?').run(userId)
    db.prepare('DELETE FROM user_notification_prefs WHERE user_id = ?').run(userId)
    db.prepare('DELETE FROM devices WHERE user_id = ?').run(userId)
    db.prepare('DELETE FROM user_state WHERE user_id = ?').run(userId)
    db.prepare('DELETE FROM assets WHERE user_id = ?').run(userId)
    db.prepare('DELETE FROM collections WHERE user_id = ?').run(userId)
    db.prepare('DELETE FROM tombstones WHERE user_id = ?').run(userId)
    db.prepare('DELETE FROM blobs WHERE user_id = ?').run(userId)
    db.prepare('DELETE FROM sync_logs WHERE user_id = ?').run(userId)
    db.prepare('DELETE FROM users WHERE id = ?').run(userId)
  })
  for (const postId of postIds) removePostBlobs(postId)
  rmSync(path.join(config.blobDir, userId), { recursive: true, force: true })
}

export function purgeOrphanBlobs(userId: string): { removed: number; bytes: number } {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000
  const rows = db
    .prepare(
      `SELECT b.hash, b.size, b.path FROM blobs b
       WHERE b.user_id = ?
         AND NOT EXISTS (
           SELECT 1 FROM assets a
           WHERE a.user_id = b.user_id AND a.hash = b.hash AND a.deleted_at IS NULL
         )
         AND (
           EXISTS (SELECT 1 FROM tombstones t WHERE t.user_id = b.user_id AND t.hash = b.hash)
           OR EXISTS (
             SELECT 1 FROM assets a
             WHERE a.user_id = b.user_id AND a.hash = b.hash AND a.deleted_at IS NOT NULL
           )
           OR b.created_at < ?
         )`
    )
    .all(userId, cutoff) as { hash: string; size: number; path: string }[]

  if (rows.length === 0) return { removed: 0, bytes: 0 }

  let bytes = 0
  transaction(() => {
    const remove = db.prepare('DELETE FROM blobs WHERE user_id = ? AND hash = ?')
    for (const row of rows) {
      remove.run(userId, row.hash)
      bytes += Number(row.size)
    }
  })
  // 数据库提交后再删文件，避免事务回滚导致记录还在但文件没了
  for (const row of rows) {
    try {
      rmSync(row.path, { force: true })
    } catch {
      // 文件已被手动删除时忽略
    }
  }
  return { removed: rows.length, bytes }
}
