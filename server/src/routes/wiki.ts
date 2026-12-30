import { randomUUID } from 'node:crypto'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { db, getUser, transaction, type PostRow, type UserRow } from '../db.js'
import {
  logAdmin,
  parseStringArray,
  parseZod,
  postSummaries,
  sendError
} from '../helpers.js'
import { requireUser } from '../auth.js'
import { allowRequest } from '../rateLimit.js'

type WikiEntryRow = {
  id: string
  name: string
  aliases: string
  definition: string
  origin: string
  usage_text: string
  category: string
  tags: string
  locked: number
  hidden: number
  created_by: string
  updated_by: string
  created_at: number
  updated_at: number
}

type WikiRevisionRow = {
  id: string
  entry_id: string
  editor_id: string
  editor_name: string
  summary: string
  snapshot: string
  created_at: number
}

type WikiCounts = {
  post_count?: number
  revision_count?: number
}

type WikiSnapshot = {
  name: string
  aliases: string[]
  definition: string
  origin: string
  usageText: string
  category: string
  tags: string[]
  postIds: string[]
}

const WIKI_CREATE_LIMIT = 5
const WIKI_CREATE_WINDOW_MS = 60 * 60 * 1000
const WIKI_EDIT_LIMIT = 20
const WIKI_EDIT_WINDOW_MS = 10 * 60 * 1000

const wikiAliasesSchema = z
  .array(z.string().trim().max(20, '单个别名最多 20 个字'))
  .max(10, '别名最多 10 个')
const wikiTagsSchema = z
  .array(z.string().trim().max(16, '单个标签最多 16 个字'))
  .max(10, '标签最多 10 个')
const wikiPostIdsSchema = z
  .array(z.string().trim().min(1).max(80))
  .max(20, '关联表情包最多 20 个')

const wikiNameSchema = z.string().trim().min(1, '词条名不能为空').max(40, '词条名最多 40 个字')
const wikiDefinitionSchema = z
  .string()
  .trim()
  .min(1, '释义不能为空')
  .max(2000, '释义最多 2000 字')
const wikiOriginSchema = z.string().trim().max(1000, '出处最多 1000 字')
const wikiUsageSchema = z.string().trim().max(1000, '用法示例最多 1000 字')
const wikiCategorySchema = z.string().trim().max(20, '分类最多 20 个字')

const wikiCreateSchema = z.object({
  name: wikiNameSchema,
  aliases: wikiAliasesSchema.default([]),
  definition: wikiDefinitionSchema,
  origin: wikiOriginSchema.default(''),
  usageText: wikiUsageSchema.default(''),
  category: wikiCategorySchema.default(''),
  tags: wikiTagsSchema.default([]),
  postIds: wikiPostIdsSchema.default([])
})

const wikiUpdateSchema = z.object({
  name: wikiNameSchema.optional(),
  aliases: wikiAliasesSchema.optional(),
  definition: wikiDefinitionSchema.optional(),
  origin: wikiOriginSchema.optional(),
  usageText: wikiUsageSchema.optional(),
  category: wikiCategorySchema.optional(),
  tags: wikiTagsSchema.optional(),
  postIds: wikiPostIdsSchema.optional(),
  summary: z.string().trim().max(120, '修订说明最多 120 字').optional()
})

const wikiLockSchema = z.object({ locked: z.boolean() })
const wikiVisibilitySchema = z.object({ hidden: z.boolean() })
const wikiRevertSchema = z.object({
  revisionId: z.string().trim().min(1, '缺少修订版本'),
  summary: z.string().trim().max(120, '修订说明最多 120 字').optional()
})
const wikiSnapshotSchema = z.object({
  name: wikiNameSchema,
  aliases: wikiAliasesSchema.default([]),
  definition: wikiDefinitionSchema,
  origin: wikiOriginSchema.default(''),
  usageText: wikiUsageSchema.default(''),
  category: wikiCategorySchema.default(''),
  tags: wikiTagsSchema.default([]),
  postIds: wikiPostIdsSchema.default([])
})

function canManageWiki(user: UserRow): boolean {
  return user.role === 'admin' || Number(user.official) === 1
}

function requireWikiUser(request: FastifyRequest, reply: FastifyReply): UserRow | null {
  const payload = requireUser(request, reply)
  if (!payload) return null
  const user = getUser(payload.uid)
  if (!user) {
    sendError(reply, 401, 'AUTH_USER_MISSING', '账号不存在')
    return null
  }
  return user
}

function requireWikiManager(user: UserRow, reply: FastifyReply): boolean {
  if (canManageWiki(user)) return true
  sendError(reply, 403, 'WIKI_MANAGER_REQUIRED', '需要管理员或官方账号权限')
  return false
}

function cleanList(values: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of values) {
    const value = raw.trim()
    if (!value) continue
    const key = value.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(value)
  }
  return result
}

function cleanAliases(values: string[], name: string): string[] {
  const nameKey = name.toLowerCase()
  return cleanList(values).filter((alias) => alias.toLowerCase() !== nameKey)
}

function cleanPostIds(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)))
}

function publishedPostIdsOrNull(ids: string[]): string[] | null {
  if (ids.length === 0) return []
  const placeholders = ids.map(() => '?').join(',')
  const rows = db
    .prepare(`SELECT id FROM posts WHERE status = 'published' AND id IN (${placeholders})`)
    .all(...ids) as { id: string }[]
  if (rows.length !== ids.length) return null
  return ids
}

function existingPostIds(ids: string[]): string[] {
  if (ids.length === 0) return []
  const placeholders = ids.map(() => '?').join(',')
  const rows = db
    .prepare(`SELECT id FROM posts WHERE id IN (${placeholders})`)
    .all(...ids) as { id: string }[]
  const available = new Set(rows.map((row) => row.id))
  return ids.filter((id) => available.has(id))
}

function getWikiEntryRow(entryId: string): WikiEntryRow | undefined {
  return db.prepare('SELECT * FROM wiki_entries WHERE id = ?').get(entryId) as
    | WikiEntryRow
    | undefined
}

function getEntryPostIds(entryId: string): string[] {
  const rows = db
    .prepare('SELECT post_id FROM wiki_entry_posts WHERE entry_id = ? ORDER BY position ASC')
    .all(entryId) as { post_id: string }[]
  return rows.map((row) => row.post_id)
}

function getEntryPosts(entryId: string): PostRow[] {
  return db
    .prepare(
      `SELECT p.* FROM wiki_entry_posts ep
       JOIN posts p ON p.id = ep.post_id
       WHERE ep.entry_id = ? AND p.status = 'published'
       ORDER BY ep.position ASC, ep.created_at DESC`
    )
    .all(entryId) as PostRow[]
}

function countPublishedPosts(entryId: string): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS count FROM wiki_entry_posts ep
       JOIN posts p ON p.id = ep.post_id
       WHERE ep.entry_id = ? AND p.status = 'published'`
    )
    .get(entryId) as { count: number }
  return Number(row?.count ?? 0)
}

function countRevisions(entryId: string): number {
  const row = db
    .prepare('SELECT COUNT(*) AS count FROM wiki_revisions WHERE entry_id = ?')
    .get(entryId) as { count: number }
  return Number(row?.count ?? 0)
}

function userBrief(userId: string): {
  id: string
  displayName: string
  avatar: string
  role: string
  official: boolean
} | null {
  const user = getUser(userId)
  if (!user) return null
  return {
    id: user.id,
    displayName: user.display_name || user.username,
    avatar: user.avatar ?? '',
    role: user.role,
    official: Number(user.official) === 1
  }
}

function entryToJson(row: WikiEntryRow, counts: WikiCounts = {}): Record<string, unknown> {
  return {
    id: row.id,
    name: row.name,
    aliases: parseStringArray(row.aliases),
    definition: row.definition,
    origin: row.origin,
    usageText: row.usage_text,
    category: row.category,
    tags: parseStringArray(row.tags),
    locked: Number(row.locked) === 1,
    hidden: Number(row.hidden) === 1,
    createdBy: userBrief(row.created_by),
    updatedBy: userBrief(row.updated_by),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    postCount: counts.post_count ?? countPublishedPosts(row.id),
    revisionCount: counts.revision_count ?? countRevisions(row.id)
  }
}

function entryDetail(entryId: string, viewerId: string): Record<string, unknown> | null {
  const row = getWikiEntryRow(entryId)
  if (!row) return null
  const posts = getEntryPosts(entryId)
  return {
    ...entryToJson(row, { post_count: posts.length }),
    relatedPosts: postSummaries(posts, viewerId)
  }
}

function snapshotOf(input: WikiSnapshot): string {
  return JSON.stringify(input)
}

function insertRevision(
  entryId: string,
  user: UserRow,
  summary: string,
  snapshot: WikiSnapshot,
  createdAt: number
): void {
  db.prepare(
    `INSERT INTO wiki_revisions (id, entry_id, editor_id, editor_name, summary, snapshot, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    randomUUID(),
    entryId,
    user.id,
    user.display_name || user.username,
    summary.slice(0, 120),
    snapshotOf(snapshot),
    createdAt
  )
}

function replaceEntryPosts(entryId: string, postIds: string[], now: number): void {
  db.prepare('DELETE FROM wiki_entry_posts WHERE entry_id = ?').run(entryId)
  const insert = db.prepare(
    `INSERT INTO wiki_entry_posts (entry_id, post_id, position, created_at)
     VALUES (?, ?, ?, ?)`
  )
  postIds.forEach((postId, index) => insert.run(entryId, postId, index, now))
}

function parseRevisionSnapshot(row: WikiRevisionRow): Partial<WikiSnapshot> {
  try {
    const parsed = JSON.parse(row.snapshot) as Partial<WikiSnapshot>
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function revisionToJson(row: WikiRevisionRow): Record<string, unknown> {
  const editor = getUser(row.editor_id)
  return {
    id: row.id,
    entryId: row.entry_id,
    editor: {
      id: row.editor_id,
      name: row.editor_name || editor?.display_name || editor?.username || '未知用户',
      avatar: editor?.avatar ?? ''
    },
    summary: row.summary,
    createdAt: Number(row.created_at),
    snapshot: parseRevisionSnapshot(row)
  }
}

export function registerWikiRoutes(app: FastifyInstance): void {
  app.get('/api/wiki/entries', async (request, reply) => {
    const user = requireWikiUser(request, reply)
    if (!user) return
    const query = request.query as {
      q?: string
      category?: string
      tag?: string
      postId?: string
      sort?: string
      offset?: string
      limit?: string
      includeHidden?: string
    }
    const q = String(query.q ?? '').trim().slice(0, 80)
    const category = String(query.category ?? '').trim().slice(0, 20)
    const tag = String(query.tag ?? '').trim().slice(0, 16)
    const postId = String(query.postId ?? '').trim().slice(0, 80)
    const sortValue = String(query.sort ?? '').toLowerCase()
    const sort = sortValue === 'created' || sortValue === 'name' ? sortValue : 'updated'
    const offset = Math.min(Math.max(Number(query.offset) || 0, 0), 5000)
    const limit = Math.min(Math.max(Number(query.limit) || 20, 1), 50)
    const includeHidden =
      canManageWiki(user) && (query.includeHidden === '1' || query.includeHidden === 'true')

    let where = 'WHERE 1 = 1'
    const params: (string | number)[] = []
    if (!includeHidden) where += ' AND w.hidden = 0'
    if (category) {
      where += ' AND w.category = ?'
      params.push(category)
    }
    if (tag) {
      where += ' AND w.tags LIKE ?'
      params.push(`%"${tag}"%`)
    }
    if (postId) {
      where +=
        ' AND EXISTS (SELECT 1 FROM wiki_entry_posts ep WHERE ep.entry_id = w.id AND ep.post_id = ?)'
      params.push(postId)
    }
    if (q) {
      if (Array.from(q).length >= 3) {
        const phrase = `"${q.replace(/"/g, '""')}"`
        where += ' AND w.rowid IN (SELECT rowid FROM wiki_entries_fts WHERE wiki_entries_fts MATCH ?)'
        params.push(phrase)
      } else {
        where +=
          ' AND (w.name LIKE ? OR w.aliases LIKE ? OR w.definition LIKE ? OR w.origin LIKE ? OR w.usage_text LIKE ? OR w.category LIKE ? OR w.tags LIKE ?)'
        const like = `%${q}%`
        params.push(like, like, like, like, like, like, like)
      }
    }

    const totalRow = db
      .prepare(`SELECT COUNT(*) AS count FROM wiki_entries w ${where}`)
      .get(...params) as { count: number }
    const orderBy =
      sort === 'name'
        ? 'w.name COLLATE NOCASE ASC, w.updated_at DESC'
        : sort === 'created'
          ? 'w.created_at DESC'
          : 'w.updated_at DESC'
    const rows = db
      .prepare(
        `SELECT w.*,
           (SELECT COUNT(*) FROM wiki_entry_posts ep
             JOIN posts p ON p.id = ep.post_id
             WHERE ep.entry_id = w.id AND p.status = 'published') AS post_count,
           (SELECT COUNT(*) FROM wiki_revisions r WHERE r.entry_id = w.id) AS revision_count
         FROM wiki_entries w
         ${where}
         ORDER BY ${orderBy}
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit + 1, offset) as (WikiEntryRow & {
      post_count: number
      revision_count: number
    })[]
    const hasMore = rows.length > limit
    const page = hasMore ? rows.slice(0, limit) : rows

    const facetWhere = includeHidden ? '' : 'WHERE hidden = 0'
    const categoryRows = db
      .prepare(
        `SELECT category, COUNT(*) AS count FROM wiki_entries ${facetWhere}
         ${facetWhere ? 'AND' : 'WHERE'} category != ''
         GROUP BY category ORDER BY count DESC, category ASC LIMIT 40`
      )
      .all() as { category: string; count: number }[]
    const tagRows = db
      .prepare(`SELECT tags FROM wiki_entries ${facetWhere}`)
      .all() as { tags: string }[]
    const tagCounts = new Map<string, number>()
    for (const row of tagRows) {
      for (const tagName of parseStringArray(row.tags)) {
        tagCounts.set(tagName, (tagCounts.get(tagName) ?? 0) + 1)
      }
    }
    const tags = Array.from(tagCounts.entries())
      .map(([name, count]) => ({ tag: name, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-CN'))
      .slice(0, 40)

    return {
      ok: true,
      items: page.map((row) =>
        entryToJson(row, {
          post_count: Number(row.post_count),
          revision_count: Number(row.revision_count)
        })
      ),
      total: Number(totalRow?.count ?? 0),
      nextOffset: hasMore ? offset + page.length : null,
      sort,
      categories: categoryRows.map((row) => ({
        category: row.category,
        count: Number(row.count)
      })),
      tags
    }
  })

  app.get('/api/wiki/entries/:id', async (request, reply) => {
    const user = requireWikiUser(request, reply)
    if (!user) return
    const entryId = String((request.params as { id?: string }).id ?? '')
    const row = getWikiEntryRow(entryId)
    if (!row || (Number(row.hidden) === 1 && !canManageWiki(user))) {
      return sendError(reply, 404, 'WIKI_NOT_FOUND', '词条不存在')
    }
    return { ok: true, entry: entryDetail(entryId, user.id) }
  })

  app.get('/api/wiki/entries/:id/revisions', async (request, reply) => {
    const user = requireWikiUser(request, reply)
    if (!user) return
    const entryId = String((request.params as { id?: string }).id ?? '')
    const row = getWikiEntryRow(entryId)
    if (!row || (Number(row.hidden) === 1 && !canManageWiki(user))) {
      return sendError(reply, 404, 'WIKI_NOT_FOUND', '词条不存在')
    }
    const limit = Math.min(
      Math.max(Number((request.query as { limit?: string }).limit) || 50, 1),
      100
    )
    const rows = db
      .prepare(
        `SELECT * FROM wiki_revisions WHERE entry_id = ?
         ORDER BY created_at DESC, rowid DESC LIMIT ?`
      )
      .all(entryId, limit) as WikiRevisionRow[]
    return {
      ok: true,
      items: rows.map(revisionToJson),
      total: countRevisions(entryId)
    }
  })

  app.post('/api/wiki/entries', async (request, reply) => {
    const user = requireWikiUser(request, reply)
    if (!user) return
    if (!allowRequest(`wiki:create:${user.id}`, WIKI_CREATE_LIMIT, WIKI_CREATE_WINDOW_MS)) {
      return sendError(reply, 429, 'RATE_LIMITED', '新建词条太频繁，请稍后再试')
    }
    const body = parseZod(wikiCreateSchema, request.body, reply)
    if (!body) return
    const name = body.name
    const aliases = cleanAliases(body.aliases, name)
    const tags = cleanList(body.tags)
    const postIds = cleanPostIds(body.postIds)
    if (!publishedPostIdsOrNull(postIds)) {
      return sendError(reply, 400, 'INVALID_POST_REFS', '关联的表情包不存在或未公开')
    }
    const duplicate = db
      .prepare('SELECT id FROM wiki_entries WHERE name = ? COLLATE NOCASE')
      .get(name) as { id: string } | undefined
    if (duplicate) {
      return sendError(reply, 409, 'WIKI_NAME_EXISTS', `已有同名词条「${name}」`)
    }

    const entryId = randomUUID()
    const now = Date.now()
    const snapshot: WikiSnapshot = {
      name,
      aliases,
      definition: body.definition,
      origin: body.origin,
      usageText: body.usageText,
      category: body.category,
      tags,
      postIds
    }
    transaction(() => {
      db.prepare(
        `INSERT INTO wiki_entries (
          id, name, aliases, definition, origin, usage_text, category, tags,
          locked, hidden, created_by, updated_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?)`
      ).run(
        entryId,
        name,
        JSON.stringify(aliases),
        snapshot.definition,
        snapshot.origin,
        snapshot.usageText,
        snapshot.category,
        JSON.stringify(tags),
        user.id,
        user.id,
        now,
        now
      )
      replaceEntryPosts(entryId, postIds, now)
      insertRevision(entryId, user, '创建词条', snapshot, now)
    })
    return { ok: true, entry: entryDetail(entryId, user.id) }
  })

  app.patch('/api/wiki/entries/:id', async (request, reply) => {
    const user = requireWikiUser(request, reply)
    if (!user) return
    const entryId = String((request.params as { id?: string }).id ?? '')
    const existing = getWikiEntryRow(entryId)
    if (!existing || (Number(existing.hidden) === 1 && !canManageWiki(user))) {
      return sendError(reply, 404, 'WIKI_NOT_FOUND', '词条不存在')
    }
    if (Number(existing.locked) === 1 && !canManageWiki(user)) {
      return sendError(reply, 403, 'WIKI_LOCKED', '该词条已锁定，仅管理员或官方账号可编辑')
    }
    if (!allowRequest(`wiki:edit:${user.id}`, WIKI_EDIT_LIMIT, WIKI_EDIT_WINDOW_MS)) {
      return sendError(reply, 429, 'RATE_LIMITED', '编辑太频繁，请稍后再试')
    }
    const body = parseZod(wikiUpdateSchema, request.body, reply)
    if (!body) return

    const name = body.name ?? existing.name
    const aliases = cleanAliases(
      body.aliases ?? parseStringArray(existing.aliases),
      name
    )
    const definition = body.definition ?? existing.definition
    const origin = body.origin ?? existing.origin
    const usageText = body.usageText ?? existing.usage_text
    const category = body.category ?? existing.category
    const tags = cleanList(body.tags ?? parseStringArray(existing.tags))
    const currentPostIds = getEntryPostIds(entryId)
    const postIdsProvided = body.postIds !== undefined
    const postIds = postIdsProvided
      ? cleanPostIds(body.postIds ?? [])
      : currentPostIds
    if (postIdsProvided && !publishedPostIdsOrNull(postIds)) {
      return sendError(reply, 400, 'INVALID_POST_REFS', '关联的表情包不存在或未公开')
    }

    const duplicate = db
      .prepare('SELECT id FROM wiki_entries WHERE name = ? COLLATE NOCASE AND id != ?')
      .get(name, entryId) as { id: string } | undefined
    if (duplicate) {
      return sendError(reply, 409, 'WIKI_NAME_EXISTS', `已有同名词条「${name}」`)
    }

    const snapshot: WikiSnapshot = {
      name,
      aliases,
      definition,
      origin,
      usageText,
      category,
      tags,
      postIds
    }
    const previousSnapshot: WikiSnapshot = {
      name: existing.name,
      aliases: parseStringArray(existing.aliases),
      definition: existing.definition,
      origin: existing.origin,
      usageText: existing.usage_text,
      category: existing.category,
      tags: parseStringArray(existing.tags),
      postIds: currentPostIds
    }
    const changed =
      JSON.stringify(snapshot) !== JSON.stringify(previousSnapshot) ||
      (postIdsProvided && JSON.stringify(postIds) !== JSON.stringify(currentPostIds))
    if (!changed) {
      return { ok: true, entry: entryDetail(entryId, user.id) }
    }

    const now = Date.now()
    transaction(() => {
      db.prepare(
        `UPDATE wiki_entries
         SET name = ?, aliases = ?, definition = ?, origin = ?, usage_text = ?,
             category = ?, tags = ?, updated_by = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        name,
        JSON.stringify(aliases),
        definition,
        origin,
        usageText,
        category,
        JSON.stringify(tags),
        user.id,
        now,
        entryId
      )
      if (postIdsProvided) replaceEntryPosts(entryId, postIds, now)
      insertRevision(entryId, user, body.summary || '编辑词条', snapshot, now)
    })
    return { ok: true, entry: entryDetail(entryId, user.id) }
  })

  app.post('/api/wiki/entries/:id/revert', async (request, reply) => {
    const user = requireWikiUser(request, reply)
    if (!user) return
    if (!requireWikiManager(user, reply)) return
    const entryId = String((request.params as { id?: string }).id ?? '')
    const existing = getWikiEntryRow(entryId)
    if (!existing) return sendError(reply, 404, 'WIKI_NOT_FOUND', '词条不存在')
    const body = parseZod(wikiRevertSchema, request.body, reply)
    if (!body) return
    const revision = db
      .prepare('SELECT * FROM wiki_revisions WHERE id = ? AND entry_id = ?')
      .get(body.revisionId, entryId) as WikiRevisionRow | undefined
    if (!revision) return sendError(reply, 404, 'REVISION_NOT_FOUND', '修订版本不存在')

    const parsedSnapshot = wikiSnapshotSchema.safeParse(parseRevisionSnapshot(revision))
    if (!parsedSnapshot.success) {
      return sendError(reply, 400, 'INVALID_SNAPSHOT', '历史版本数据不完整，无法回滚')
    }
    const snap = parsedSnapshot.data
    const name = snap.name
    const aliases = cleanAliases(snap.aliases, name)
    const tags = cleanList(snap.tags)
    const postIds = existingPostIds(cleanPostIds(snap.postIds))
    const duplicate = db
      .prepare('SELECT id FROM wiki_entries WHERE name = ? COLLATE NOCASE AND id != ?')
      .get(name, entryId) as { id: string } | undefined
    if (duplicate) {
      return sendError(reply, 409, 'WIKI_NAME_EXISTS', `已有同名词条「${name}」`)
    }

    const now = Date.now()
    const snapshot: WikiSnapshot = {
      name,
      aliases,
      definition: snap.definition,
      origin: snap.origin,
      usageText: snap.usageText,
      category: snap.category,
      tags,
      postIds
    }
    transaction(() => {
      db.prepare(
        `UPDATE wiki_entries
         SET name = ?, aliases = ?, definition = ?, origin = ?, usage_text = ?,
             category = ?, tags = ?, updated_by = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        name,
        JSON.stringify(aliases),
        snapshot.definition,
        snapshot.origin,
        snapshot.usageText,
        snapshot.category,
        JSON.stringify(tags),
        user.id,
        now,
        entryId
      )
      replaceEntryPosts(entryId, postIds, now)
      insertRevision(entryId, user, body.summary || '回滚到历史版本', snapshot, now)
      logAdmin(user, 'wiki.revert', 'wiki_entry', entryId, `回滚词条《${name}》`)
    })
    return { ok: true, entry: entryDetail(entryId, user.id) }
  })

  app.post('/api/wiki/entries/:id/lock', async (request, reply) => {
    const user = requireWikiUser(request, reply)
    if (!user) return
    if (!requireWikiManager(user, reply)) return
    const entryId = String((request.params as { id?: string }).id ?? '')
    const existing = getWikiEntryRow(entryId)
    if (!existing) return sendError(reply, 404, 'WIKI_NOT_FOUND', '词条不存在')
    const body = parseZod(wikiLockSchema, request.body, reply)
    if (!body) return
    db.prepare('UPDATE wiki_entries SET locked = ? WHERE id = ?').run(body.locked ? 1 : 0, entryId)
    logAdmin(
      user,
      body.locked ? 'wiki.lock' : 'wiki.unlock',
      'wiki_entry',
      entryId,
      `${body.locked ? '锁定' : '解除锁定'}词条《${existing.name}》`
    )
    return { ok: true, locked: body.locked }
  })

  app.post('/api/wiki/entries/:id/visibility', async (request, reply) => {
    const user = requireWikiUser(request, reply)
    if (!user) return
    if (!requireWikiManager(user, reply)) return
    const entryId = String((request.params as { id?: string }).id ?? '')
    const existing = getWikiEntryRow(entryId)
    if (!existing) return sendError(reply, 404, 'WIKI_NOT_FOUND', '词条不存在')
    const body = parseZod(wikiVisibilitySchema, request.body, reply)
    if (!body) return
    db.prepare('UPDATE wiki_entries SET hidden = ? WHERE id = ?').run(body.hidden ? 1 : 0, entryId)
    logAdmin(
      user,
      body.hidden ? 'wiki.hide' : 'wiki.unhide',
      'wiki_entry',
      entryId,
      `${body.hidden ? '隐藏' : '恢复公开'}词条《${existing.name}》`
    )
    return { ok: true, hidden: body.hidden }
  })

  app.delete('/api/wiki/entries/:id', async (request, reply) => {
    const user = requireWikiUser(request, reply)
    if (!user) return
    if (!requireWikiManager(user, reply)) return
    const entryId = String((request.params as { id?: string }).id ?? '')
    const existing = getWikiEntryRow(entryId)
    if (!existing) return sendError(reply, 404, 'WIKI_NOT_FOUND', '词条不存在')
    transaction(() => {
      logAdmin(user, 'wiki.delete', 'wiki_entry', entryId, `删除词条《${existing.name}》`)
      db.prepare('DELETE FROM wiki_revisions WHERE entry_id = ?').run(entryId)
      db.prepare('DELETE FROM wiki_entry_posts WHERE entry_id = ?').run(entryId)
      db.prepare('DELETE FROM wiki_entries WHERE id = ?').run(entryId)
    })
    return { ok: true }
  })
}
