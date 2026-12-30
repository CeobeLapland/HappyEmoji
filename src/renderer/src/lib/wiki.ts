import { requestJson, type CloudSession } from './cloud'
import type { CommunityPost } from './community'

export type WikiAuthor = {
  id: string
  displayName: string
  avatar: string
  role: string
  official: boolean
}

export type WikiEntry = {
  id: string
  name: string
  aliases: string[]
  definition: string
  origin: string
  usageText: string
  category: string
  tags: string[]
  locked: boolean
  hidden: boolean
  createdBy: WikiAuthor | null
  updatedBy: WikiAuthor | null
  createdAt: number
  updatedAt: number
  postCount: number
  revisionCount: number
}

export type WikiEntryDetail = WikiEntry & {
  relatedPosts: CommunityPost[]
}

export type WikiCategory = {
  category: string
  count: number
}

export type WikiTag = {
  tag: string
  count: number
}

export type WikiSort = 'updated' | 'created' | 'name'

export type WikiListResult = {
  items: WikiEntry[]
  total: number
  nextOffset: number | null
  categories: WikiCategory[]
  tags: WikiTag[]
}

export type WikiRevisionSnapshot = {
  name: string
  aliases: string[]
  definition: string
  origin: string
  usageText: string
  category: string
  tags: string[]
  postIds: string[]
}

export type WikiRevision = {
  id: string
  entryId: string
  editor: { id: string; name: string; avatar: string }
  summary: string
  createdAt: number
  snapshot: WikiRevisionSnapshot
}

export type WikiEntryInput = {
  name: string
  aliases: string[]
  definition: string
  origin: string
  usageText: string
  category: string
  tags: string[]
  postIds: string[]
}

export type WikiEntryPatch = Partial<WikiEntryInput> & {
  summary?: string
}

type WikiEntryResponse = {
  ok: true
  entry: WikiEntryDetail
}

type WikiListResponse = {
  ok: true
  items: WikiEntry[]
  total: number
  nextOffset: number | null
  categories: WikiCategory[]
  tags: WikiTag[]
}

type WikiRevisionsResponse = {
  ok: true
  items: WikiRevision[]
  total: number
}

export async function fetchWikiEntries(
  session: CloudSession,
  params: {
    q?: string
    category?: string
    tag?: string
    postId?: string
    sort?: WikiSort
    offset?: number
    limit?: number
    includeHidden?: boolean
  } = {}
): Promise<WikiListResult> {
  const search = new URLSearchParams()
  if (params.q?.trim()) search.set('q', params.q.trim())
  if (params.category?.trim()) search.set('category', params.category.trim())
  if (params.tag?.trim()) search.set('tag', params.tag.trim())
  if (params.postId?.trim()) search.set('postId', params.postId.trim())
  if (params.sort) search.set('sort', params.sort)
  if (params.offset && params.offset > 0) search.set('offset', String(params.offset))
  if (params.limit) search.set('limit', String(params.limit))
  if (params.includeHidden) search.set('includeHidden', '1')
  const query = search.toString()
  const payload = await requestJson<WikiListResponse>(
    session.server,
    `/api/wiki/entries${query ? `?${query}` : ''}`,
    { token: session.token }
  )
  return {
    items: Array.isArray(payload.items) ? payload.items : [],
    total: Number(payload.total) || 0,
    nextOffset: payload.nextOffset ?? null,
    categories: Array.isArray(payload.categories) ? payload.categories : [],
    tags: Array.isArray(payload.tags) ? payload.tags : []
  }
}

export async function fetchWikiEntry(
  session: CloudSession,
  entryId: string
): Promise<WikiEntryDetail> {
  const payload = await requestJson<WikiEntryResponse>(
    session.server,
    `/api/wiki/entries/${encodeURIComponent(entryId)}`,
    { token: session.token }
  )
  return payload.entry
}

export async function fetchWikiEntryRevisions(
  session: CloudSession,
  entryId: string,
  limit = 50
): Promise<WikiRevision[]> {
  const payload = await requestJson<WikiRevisionsResponse>(
    session.server,
    `/api/wiki/entries/${encodeURIComponent(entryId)}/revisions?limit=${limit}`,
    { token: session.token }
  )
  return Array.isArray(payload.items) ? payload.items : []
}

export async function createWikiEntry(
  session: CloudSession,
  input: WikiEntryInput
): Promise<WikiEntryDetail> {
  const payload = await requestJson<WikiEntryResponse>(session.server, '/api/wiki/entries', {
    method: 'POST',
    token: session.token,
    contentType: 'application/json',
    body: JSON.stringify(input)
  })
  return payload.entry
}

export async function updateWikiEntry(
  session: CloudSession,
  entryId: string,
  patch: WikiEntryPatch
): Promise<WikiEntryDetail> {
  const payload = await requestJson<WikiEntryResponse>(
    session.server,
    `/api/wiki/entries/${encodeURIComponent(entryId)}`,
    {
      method: 'PATCH',
      token: session.token,
      contentType: 'application/json',
      body: JSON.stringify(patch)
    }
  )
  return payload.entry
}

export async function revertWikiEntry(
  session: CloudSession,
  entryId: string,
  revisionId: string,
  summary?: string
): Promise<WikiEntryDetail> {
  const payload = await requestJson<WikiEntryResponse>(
    session.server,
    `/api/wiki/entries/${encodeURIComponent(entryId)}/revert`,
    {
      method: 'POST',
      token: session.token,
      contentType: 'application/json',
      body: JSON.stringify({ revisionId, ...(summary?.trim() ? { summary: summary.trim() } : {}) })
    }
  )
  return payload.entry
}

export async function lockWikiEntry(
  session: CloudSession,
  entryId: string,
  locked: boolean
): Promise<boolean> {
  const payload = await requestJson<{ ok: true; locked: boolean }>(
    session.server,
    `/api/wiki/entries/${encodeURIComponent(entryId)}/lock`,
    {
      method: 'POST',
      token: session.token,
      contentType: 'application/json',
      body: JSON.stringify({ locked })
    }
  )
  return Boolean(payload.locked)
}

export async function setWikiEntryVisibility(
  session: CloudSession,
  entryId: string,
  hidden: boolean
): Promise<boolean> {
  const payload = await requestJson<{ ok: true; hidden: boolean }>(
    session.server,
    `/api/wiki/entries/${encodeURIComponent(entryId)}/visibility`,
    {
      method: 'POST',
      token: session.token,
      contentType: 'application/json',
      body: JSON.stringify({ hidden })
    }
  )
  return Boolean(payload.hidden)
}

export async function deleteWikiEntry(session: CloudSession, entryId: string): Promise<void> {
  await requestJson<{ ok: true }>(
    session.server,
    `/api/wiki/entries/${encodeURIComponent(entryId)}`,
    { method: 'DELETE', token: session.token }
  )
}
