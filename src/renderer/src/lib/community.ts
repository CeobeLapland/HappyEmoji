import { CloudError, requestJson, type CloudSession } from './cloud'

export type CommunityAuthor = {
  id: string
  displayName: string
  avatar?: string
  role?: string
  official?: boolean
}

export type CommunityPost = {
  id: string
  title: string
  description: string
  tags: string[]
  series?: string
  pinned?: boolean
  scheduledAt?: number | null
  status?: string
  author: CommunityAuthor
  createdAt: number
  updatedAt: number
  likeCount: number
  favoriteCount: number
  commentCount: number
  viewCount: number
  importCount: number
  itemCount: number
  coverItemId: string | null
  liked: boolean
  favorited: boolean
}

export type CommunityPostItem = {
  id: string
  hash: string
  name: string
  type: 'static' | 'animated'
  format: string
  width: number
  height: number
  position: number
}

export type CommunityAppeal = {
  id: string
  reason: string
  status: 'open' | 'accepted' | 'rejected'
  createdAt: number
  resolvedAt: number | null
}

export type CommunityPostDetail = CommunityPost & {
  items: CommunityPostItem[]
  appeal?: CommunityAppeal | null
}

export type CommunityComment = {
  id: string
  content: string
  createdAt: number
  parentId: string | null
  replyToName: string | null
  likeCount: number
  liked: boolean
  author: CommunityAuthor
}

export type CommunityTag = {
  tag: string
  count: number
}

export type CommunityReportReason =
  | 'illegal'
  | 'adult'
  | 'ads'
  | 'copyright'
  | 'other'

export type CommunityReport = {
  id: string
  targetType: 'post' | 'comment'
  targetId: string
  reason: CommunityReportReason
  detail: string
  status: string
  createdAt: number
  resolvedAt: number | null
  reporter: CommunityAuthor
  target: {
    postId: string | null
    postTitle: string
    postStatus: string | null
    commentContent: string | null
    authorName: string
  } | null
}

export type CommunityAdminStats = {
  users: number
  disabledUsers?: number
  assets: number
  posts: number
  pendingPosts: number
  hiddenPosts: number
  scheduledPosts?: number
  officialUsers?: number
  comments: number
  reports: number
  postItems: number
  blobCount: number
  blobBytes: number
  diskFreeBytes?: number
  diskTotalBytes?: number
  storageWarning?: boolean
  storageCritical?: boolean
  processRssBytes?: number
  processHeapUsedBytes?: number
  uptimeSeconds?: number
}

export type CommunityFeedResult = {
  items: CommunityPost[]
  nextBefore: number | null
  nextOffset: number | null
}

type FeedResponse = {
  ok: true
  items: CommunityPost[]
  nextBefore: number | null
  nextOffset?: number | null
}

type PostResponse = {
  ok: true
  post: CommunityPostDetail
}

type CommentsResponse = {
  ok: true
  items: CommunityComment[]
}

export async function fetchCommunityFeed(
  session: CloudSession,
  params: {
    q?: string
    tag?: string
    scope?: 'following' | 'official'
    group?: string
    author?: string
    from?: number
    to?: number
    series?: string
    before?: number
    offset?: number
    limit?: number
    sort?: 'latest' | 'popular'
  } = {}
): Promise<CommunityFeedResult> {
  const search = new URLSearchParams()
  if (params.q?.trim()) search.set('q', params.q.trim())
  if (params.tag?.trim()) search.set('tag', params.tag.trim())
  if (params.scope) search.set('scope', params.scope)
  if (params.scope === 'following' && params.group?.trim()) {
    search.set('group', params.group.trim())
  }
  if (params.author?.trim()) search.set('author', params.author.trim())
  if (params.from && params.from > 0) search.set('from', String(params.from))
  if (params.to && params.to > 0) search.set('to', String(params.to))
  if (params.series?.trim()) search.set('series', params.series.trim())
  if (params.before && params.before > 0) search.set('before', String(params.before))
  if (params.offset && params.offset > 0) search.set('offset', String(params.offset))
  if (params.limit) search.set('limit', String(params.limit))
  if (params.sort === 'popular') search.set('sort', 'popular')
  const query = search.toString()
  const payload = await requestJson<FeedResponse>(
    session.server,
    `/api/feed${query ? `?${query}` : ''}`,
    { token: session.token }
  )
  return {
    items: Array.isArray(payload.items) ? payload.items : [],
    nextBefore: Number(payload.nextBefore) || null,
    nextOffset: Number(payload.nextOffset) || null
  }
}

export async function fetchCommunityPost(
  session: CloudSession,
  postId: string
): Promise<CommunityPostDetail> {
  const payload = await requestJson<PostResponse>(
    session.server,
    `/api/posts/${postId}`,
    { token: session.token }
  )
  return payload.post
}

export async function createCommunityPost(
  session: CloudSession,
  input: {
    title: string
    description: string
    tags: string[]
    collectionId?: string
    assetHashes?: string[]
    draft?: boolean
    series?: string
    scheduledAt?: number
  }
): Promise<CommunityPost> {
  const payload = await requestJson<PostResponse>(session.server, '/api/posts', {
    method: 'POST',
    token: session.token,
    contentType: 'application/json',
    body: JSON.stringify(input)
  })
  return payload.post
}

export async function publishCommunityDraft(
  session: CloudSession,
  postId: string
): Promise<{ status: string; post: CommunityPost }> {
  const payload = await requestJson<{
    ok: true
    status: string
    post: CommunityPost
  }>(session.server, `/api/posts/${postId}/publish`, {
    method: 'POST',
    token: session.token
  })
  return { status: payload.status, post: payload.post }
}

export async function scheduleCommunityPost(
  session: CloudSession,
  postId: string,
  scheduledAt: number | null
): Promise<{ status: string; scheduledAt: number | null }> {
  const payload = await requestJson<{
    ok: true
    status: string
    scheduledAt: number | null
  }>(session.server, `/api/posts/${postId}/schedule`, {
    method: 'POST',
    token: session.token,
    contentType: 'application/json',
    body: JSON.stringify({ scheduledAt })
  })
  return {
    status: payload.status,
    scheduledAt: payload.scheduledAt ? Number(payload.scheduledAt) : null
  }
}

export async function fetchMyCommunityPosts(
  session: CloudSession
): Promise<CommunityPost[]> {
  const payload = await requestJson<{ ok: true; items: CommunityPost[] }>(
    session.server,
    '/api/my/posts',
    { token: session.token }
  )
  return Array.isArray(payload.items) ? payload.items : []
}

export async function fetchMyCommunityFavorites(
  session: CloudSession
): Promise<CommunityPost[]> {
  const payload = await requestJson<{ ok: true; items: CommunityPost[] }>(
    session.server,
    '/api/my/favorites',
    { token: session.token }
  )
  return Array.isArray(payload.items) ? payload.items : []
}

export async function fetchPopularCommunityTags(
  session: CloudSession,
  limit = 16
): Promise<CommunityTag[]> {
  const payload = await requestJson<{ ok: true; items: CommunityTag[] }>(
    session.server,
    `/api/tags/popular?limit=${Math.max(1, Math.min(100, limit))}`,
    { token: session.token }
  )
  return Array.isArray(payload.items) ? payload.items : []
}

export async function fetchAdminCommunityPosts(
  session: CloudSession,
  params: {
    q?: string
    tag?: string
    status?: 'published' | 'pending' | 'hidden'
    author?: string
    series?: string
    from?: number
    to?: number
    before?: number
    limit?: number
  } = {}
): Promise<CommunityFeedResult> {
  const search = new URLSearchParams()
  if (params.q?.trim()) search.set('q', params.q.trim())
  if (params.tag?.trim()) search.set('tag', params.tag.trim())
  if (params.status) search.set('status', params.status)
  if (params.author?.trim()) search.set('author', params.author.trim())
  if (params.series?.trim()) search.set('series', params.series.trim())
  if (params.from && params.from > 0) search.set('from', String(params.from))
  if (params.to && params.to > 0) search.set('to', String(params.to))
  if (params.before && params.before > 0) search.set('before', String(params.before))
  if (params.limit) search.set('limit', String(params.limit))
  const query = search.toString()
  const payload = await requestJson<FeedResponse>(
    session.server,
    `/api/admin/posts${query ? `?${query}` : ''}`,
    { token: session.token }
  )
  return {
    items: Array.isArray(payload.items) ? payload.items : [],
    nextBefore: Number(payload.nextBefore) || null,
    nextOffset: null
  }
}

export async function batchAdminCommunityPosts(
  session: CloudSession,
  ids: string[],
  action: 'published' | 'hidden' | 'delete'
): Promise<{ updated: number; deleted: number; notFound: number }> {
  const payload = await requestJson<{
    ok: true
    updated: number
    deleted: number
    notFound?: number
  }>(session.server, '/api/admin/posts/batch', {
    method: 'POST',
    token: session.token,
    contentType: 'application/json',
    body: JSON.stringify({ ids, action })
  })
  return {
    updated: Number(payload.updated) || 0,
    deleted: Number(payload.deleted) || 0,
    notFound: Number(payload.notFound) || 0
  }
}

export async function updateCommunityPost(
  session: CloudSession,
  postId: string,
  input: { title: string; description: string; tags: string[]; series?: string }
): Promise<void> {
  await requestJson<{ ok: true }>(session.server, `/api/posts/${postId}`, {
    method: 'PATCH',
    token: session.token,
    contentType: 'application/json',
    body: JSON.stringify(input)
  })
}

export async function setCommunityPostStatus(
  session: CloudSession,
  postId: string,
  status: 'published' | 'hidden'
): Promise<void> {
  await requestJson<{ ok: true }>(session.server, `/api/admin/posts/${postId}/status`, {
    method: 'POST',
    token: session.token,
    contentType: 'application/json',
    body: JSON.stringify({ status })
  })
}

export async function pinAdminCommunityPost(
  session: CloudSession,
  postId: string,
  pinned: boolean
): Promise<boolean> {
  const payload = await requestJson<{ ok: true; pinned: boolean }>(
    session.server,
    `/api/admin/posts/${postId}/pin`,
    {
      method: 'POST',
      token: session.token,
      contentType: 'application/json',
      body: JSON.stringify({ pinned })
    }
  )
  return Boolean(payload.pinned)
}

export async function deleteCommunityComment(
  session: CloudSession,
  commentId: string
): Promise<number> {
  const payload = await requestJson<{ ok: true; commentCount: number }>(
    session.server,
    `/api/admin/comments/${commentId}`,
    { method: 'DELETE', token: session.token }
  )
  return Number(payload.commentCount) || 0
}

export async function toggleCommunityLike(
  session: CloudSession,
  postId: string
): Promise<{ liked: boolean; likeCount: number }> {
  return requestJson(session.server, `/api/posts/${postId}/like`, {
    method: 'POST',
    token: session.token
  })
}

export async function toggleCommunityFavorite(
  session: CloudSession,
  postId: string
): Promise<{ favorited: boolean; favoriteCount: number }> {
  return requestJson(session.server, `/api/posts/${postId}/favorite`, {
    method: 'POST',
    token: session.token
  })
}

export async function fetchCommunityComments(
  session: CloudSession,
  postId: string
): Promise<CommunityComment[]> {
  const payload = await requestJson<CommentsResponse>(
    session.server,
    `/api/posts/${postId}/comments`,
    { token: session.token }
  )
  return Array.isArray(payload.items) ? payload.items : []
}

export async function addCommunityComment(
  session: CloudSession,
  postId: string,
  content: string,
  parentId?: string
): Promise<CommunityComment> {
  const payload = await requestJson<{ ok: true; comment: CommunityComment }>(
    session.server,
    `/api/posts/${postId}/comments`,
    {
      method: 'POST',
      token: session.token,
      contentType: 'application/json',
      body: JSON.stringify(parentId ? { content, parentId } : { content })
    }
  )
  return payload.comment
}

export async function deleteCommunityPost(
  session: CloudSession,
  postId: string
): Promise<void> {
  await requestJson<{ ok: true }>(session.server, `/api/posts/${postId}`, {
    method: 'DELETE',
    token: session.token
  })
}

export async function reportCommunityPost(
  session: CloudSession,
  postId: string,
  reason: CommunityReportReason,
  detail: string
): Promise<void> {
  await requestJson<{ ok: true }>(session.server, `/api/posts/${postId}/report`, {
    method: 'POST',
    token: session.token,
    contentType: 'application/json',
    body: JSON.stringify({ reason, detail })
  })
}

export async function reportCommunityComment(
  session: CloudSession,
  commentId: string,
  reason: CommunityReportReason,
  detail: string
): Promise<void> {
  await requestJson<{ ok: true }>(session.server, `/api/comments/${commentId}/report`, {
    method: 'POST',
    token: session.token,
    contentType: 'application/json',
    body: JSON.stringify({ reason, detail })
  })
}

export async function fetchAdminReports(
  session: CloudSession,
  params: { status?: 'open' | 'resolved' | 'all'; limit?: number; offset?: number } = {}
): Promise<{ items: CommunityReport[]; nextOffset: number | null }> {
  const search = new URLSearchParams()
  if (params.status) search.set('status', params.status)
  if (params.limit) search.set('limit', String(params.limit))
  if (params.offset && params.offset > 0) search.set('offset', String(params.offset))
  const query = search.toString()
  const payload = await requestJson<{
    ok: true
    items: CommunityReport[]
    nextOffset: number | null
  }>(session.server, `/api/admin/reports${query ? `?${query}` : ''}`, {
    token: session.token
  })
  return {
    items: Array.isArray(payload.items) ? payload.items : [],
    nextOffset: Number(payload.nextOffset) || null
  }
}

export async function resolveAdminReport(
  session: CloudSession,
  reportId: string,
  action: 'dismiss' | 'hide'
): Promise<void> {
  await requestJson<{ ok: true }>(
    session.server,
    `/api/admin/reports/${reportId}/resolve`,
    {
      method: 'POST',
      token: session.token,
      contentType: 'application/json',
      body: JSON.stringify({ action })
    }
  )
}

export type CommunityAdminSettings = {
  postReview: boolean
  registrationOpen: boolean
  registrationInvite: string
  registrationLimit: number
  newUserQuotaBytes: number
  defaultQuotaBytes: number
}

export async function fetchAdminSettings(
  session: CloudSession
): Promise<CommunityAdminSettings> {
  const payload = await requestJson<{ ok: true } & Partial<CommunityAdminSettings>>(
    session.server,
    '/api/admin/settings',
    { token: session.token }
  )
  return {
    postReview: Boolean(payload.postReview),
    registrationOpen: payload.registrationOpen !== false,
    registrationInvite: payload.registrationInvite ?? '',
    registrationLimit: Number(payload.registrationLimit) || 0,
    newUserQuotaBytes: Number(payload.newUserQuotaBytes) || 0,
    defaultQuotaBytes: Number(payload.defaultQuotaBytes) || 0
  }
}

export async function fetchAdminStats(
  session: CloudSession
): Promise<CommunityAdminStats> {
  return requestJson<{ ok: true } & CommunityAdminStats>(
    session.server,
    '/api/admin/stats',
    { token: session.token }
  )
}

export async function updateAdminSettings(
  session: CloudSession,
  patch: Partial<Omit<CommunityAdminSettings, 'defaultQuotaBytes'>>
): Promise<CommunityAdminSettings> {
  const payload = await requestJson<{ ok: true } & Partial<CommunityAdminSettings>>(
    session.server,
    '/api/admin/settings',
    {
      method: 'POST',
      token: session.token,
      contentType: 'application/json',
      body: JSON.stringify(patch)
    }
  )
  return {
    postReview: Boolean(payload.postReview),
    registrationOpen: payload.registrationOpen !== false,
    registrationInvite: payload.registrationInvite ?? '',
    registrationLimit: Number(payload.registrationLimit) || 0,
    newUserQuotaBytes: Number(payload.newUserQuotaBytes) || 0,
    defaultQuotaBytes: Number(payload.defaultQuotaBytes) || 0
  }
}

async function fetchBlob(session: CloudSession, path: string): Promise<Blob> {
  let response: Response
  try {
    response = await fetch(`${session.server}${path}`, {
      headers: { Authorization: `Bearer ${session.token}` }
    })
  } catch {
    throw new CloudError('连不上服务器，请检查网络')
  }
  if (!response.ok) {
    let message = `请求失败（HTTP ${response.status}）`
    try {
      const payload = (await response.json()) as { error?: string }
      if (payload?.error) message = payload.error
    } catch {
      // 保持默认错误
    }
    throw new CloudError(message, response.status)
  }
  return response.blob()
}

export async function fetchCommunityCover(
  session: CloudSession,
  postId: string
): Promise<Blob> {
  return fetchBlob(session, `/api/posts/${postId}/cover`)
}

export async function uploadCommunityCover(
  session: CloudSession,
  postId: string,
  cover: Blob
): Promise<void> {
  let response: Response
  try {
    response = await fetch(`${session.server}/api/posts/${postId}/cover`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${session.token}`,
        'Content-Type': 'application/octet-stream'
      },
      body: cover
    })
  } catch {
    throw new CloudError('连不上服务器，请检查网络')
  }
  if (!response.ok) {
    let message = `上传封面失败（HTTP ${response.status}）`
    try {
      const payload = (await response.json()) as { error?: string }
      if (payload?.error) message = payload.error
    } catch {
      // 保持默认错误
    }
    throw new CloudError(message, response.status)
  }
}

export async function fetchCommunityItem(
  session: CloudSession,
  postId: string,
  itemId: string
): Promise<Blob> {
  return fetchBlob(session, `/api/posts/${postId}/items/${itemId}`)
}

export async function downloadCommunityPackage(
  session: CloudSession,
  postId: string
): Promise<Uint8Array> {
  const blob = await fetchBlob(session, `/api/posts/${postId}/package`)
  return new Uint8Array(await blob.arrayBuffer())
}

export type CommunityNotificationGroup = 'comments' | 'likes' | 'follows' | 'system'

export type CommunityNotificationUnread = {
  all: number
  comments: number
  likes: number
  follows: number
  system: number
}

export const EMPTY_NOTIFICATION_UNREAD: CommunityNotificationUnread = {
  all: 0,
  comments: 0,
  likes: 0,
  follows: 0,
  system: 0
}

export type CommunityNotification = {
  id: string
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
  actor: { id: string; name: string; avatar?: string }
  postId: string
  postTitle: string
  commentId: string
  text: string
  read: boolean
  createdAt: number
}

export type CommunityNotificationMute = Record<CommunityNotificationGroup, boolean>

export type CommunityNotificationPrefs = {
  muted: CommunityNotificationMute
  dnd: { enabled: boolean; start: string; end: string }
}

export const DEFAULT_NOTIFICATION_PREFS: CommunityNotificationPrefs = {
  muted: { comments: false, likes: false, follows: false, system: false },
  dnd: { enabled: false, start: '22:00', end: '08:00' }
}

function normalizeNotificationPrefs(
  payload: Partial<CommunityNotificationPrefs> | undefined
): CommunityNotificationPrefs {
  return {
    muted: {
      comments: Boolean(payload?.muted?.comments),
      likes: Boolean(payload?.muted?.likes),
      follows: Boolean(payload?.muted?.follows),
      system: Boolean(payload?.muted?.system)
    },
    dnd: {
      enabled: Boolean(payload?.dnd?.enabled),
      start:
        typeof payload?.dnd?.start === 'string' && /^\d{2}:\d{2}$/.test(payload.dnd.start)
          ? payload.dnd.start
          : DEFAULT_NOTIFICATION_PREFS.dnd.start,
      end:
        typeof payload?.dnd?.end === 'string' && /^\d{2}:\d{2}$/.test(payload.dnd.end)
          ? payload.dnd.end
          : DEFAULT_NOTIFICATION_PREFS.dnd.end
    }
  }
}

export async function fetchCommunityNotificationPrefs(
  session: CloudSession
): Promise<CommunityNotificationPrefs> {
  const payload = await requestJson<{
    ok: true
    prefs?: Partial<CommunityNotificationPrefs>
  }>(session.server, '/api/notifications/prefs', { token: session.token })
  return normalizeNotificationPrefs(payload.prefs)
}

export async function saveCommunityNotificationPrefs(
  session: CloudSession,
  prefs: CommunityNotificationPrefs
): Promise<CommunityNotificationPrefs> {
  const payload = await requestJson<{
    ok: true
    prefs?: Partial<CommunityNotificationPrefs>
  }>(session.server, '/api/notifications/prefs', {
    method: 'POST',
    token: session.token,
    contentType: 'application/json',
    body: JSON.stringify(prefs)
  })
  return normalizeNotificationPrefs(payload.prefs)
}

export async function fetchCommunityNotifications(
  session: CloudSession,
  params: {
    before?: number
    limit?: number
    group?: CommunityNotificationGroup
    unreadOnly?: boolean
  } = {}
): Promise<{
  items: CommunityNotification[]
  unread: number
  unreadByGroup: CommunityNotificationUnread
  nextBefore: number | null
}> {
  const search = new URLSearchParams()
  if (params.before && params.before > 0) search.set('before', String(params.before))
  if (params.limit) search.set('limit', String(params.limit))
  if (params.group) search.set('group', params.group)
  if (params.unreadOnly) search.set('unread', '1')
  const query = search.toString()
  const payload = await requestJson<{
    ok: true
    items: CommunityNotification[]
    unread: number
    unreadByGroup?: Partial<CommunityNotificationUnread>
    nextBefore: number | null
  }>(session.server, `/api/notifications${query ? `?${query}` : ''}`, { token: session.token })
  const unread = Number(payload.unread) || 0
  const group = payload.unreadByGroup
  return {
    items: Array.isArray(payload.items) ? payload.items : [],
    unread,
    unreadByGroup: {
      all: Number(group?.all) || unread,
      comments: Number(group?.comments) || 0,
      likes: Number(group?.likes) || 0,
      follows: Number(group?.follows) || 0,
      system: Number(group?.system) || 0
    },
    nextBefore: Number(payload.nextBefore) || null
  }
}

export async function fetchCommunityUnread(session: CloudSession): Promise<number> {
  const payload = await requestJson<{ ok: true; unread: number }>(
    session.server,
    '/api/notifications/unread',
    { token: session.token }
  )
  return Number(payload.unread) || 0
}

export async function markCommunityNotificationsRead(
  session: CloudSession,
  ids?: string[],
  group?: CommunityNotificationGroup
): Promise<{ unread: number; unreadByGroup: CommunityNotificationUnread }> {
  const payload = await requestJson<{
    ok: true
    unread: number
    unreadByGroup?: Partial<CommunityNotificationUnread>
  }>(session.server, '/api/notifications/read', {
    method: 'POST',
    token: session.token,
    contentType: 'application/json',
    body: JSON.stringify(
      ids && ids.length > 0 ? { ids } : group ? { group } : {}
    )
  })
  const unread = Number(payload.unread) || 0
  const counts = payload.unreadByGroup
  return {
    unread,
    unreadByGroup: {
      all: Number(counts?.all) || unread,
      comments: Number(counts?.comments) || 0,
      likes: Number(counts?.likes) || 0,
      follows: Number(counts?.follows) || 0,
      system: Number(counts?.system) || 0
    }
  }
}

export type CommunityUserProfile = {
  id: string
  username: string
  displayName: string
  avatar: string
  bio: string
  role: string
  official?: boolean
  createdAt: number
  following: boolean
  notifyPosts?: boolean
  groupId?: string | null
  followersCount: number
  followingCount: number
  isSelf: boolean
  stats: { posts: number; likes: number; favorites: number; imports: number }
}

export type CommunityUserSummary = {
  id: string
  username: string
  displayName: string
  avatar: string
  bio: string
  role: string
  official?: boolean
  createdAt: number
  postsCount: number
  followersCount: number
  followingCount: number
  following: boolean
  notifyPosts?: boolean
  groupId?: string | null
  isSelf: boolean
}

export type CommunityFollowGroup = {
  id: string
  name: string
  createdAt: number
  count: number
}

export async function fetchFollowGroups(session: CloudSession): Promise<CommunityFollowGroup[]> {
  const payload = await requestJson<{ ok: true; items: CommunityFollowGroup[] }>(
    session.server,
    '/api/follow-groups',
    { token: session.token }
  )
  return Array.isArray(payload.items) ? payload.items : []
}

export async function createFollowGroup(
  session: CloudSession,
  name: string
): Promise<CommunityFollowGroup> {
  const payload = await requestJson<{ ok: true; group: CommunityFollowGroup }>(
    session.server,
    '/api/follow-groups',
    {
      method: 'POST',
      token: session.token,
      contentType: 'application/json',
      body: JSON.stringify({ name })
    }
  )
  return payload.group
}

export async function deleteFollowGroup(session: CloudSession, groupId: string): Promise<void> {
  await requestJson<{ ok: true }>(
    session.server,
    `/api/follow-groups/${encodeURIComponent(groupId)}`,
    { method: 'DELETE', token: session.token }
  )
}

export async function updateCommunityFollowPrefs(
  session: CloudSession,
  userId: string,
  prefs: { notifyPosts?: boolean; groupId?: string | null }
): Promise<{ notifyPosts: boolean; groupId: string | null }> {
  const payload = await requestJson<{
    ok: true
    notifyPosts: boolean
    groupId: string | null
  }>(session.server, `/api/users/${encodeURIComponent(userId)}/follow`, {
    method: 'PATCH',
    token: session.token,
    contentType: 'application/json',
    body: JSON.stringify(prefs)
  })
  return {
    notifyPosts: payload.notifyPosts !== false,
    groupId: payload.groupId ?? null
  }
}

export async function fetchCommunityUser(
  session: CloudSession,
  userId: string,
  params: { limit?: number; before?: number } = {}
): Promise<{ user: CommunityUserProfile; posts: CommunityPost[]; nextBefore: number | null }> {
  const search = new URLSearchParams()
  if (params.limit) search.set('limit', String(params.limit))
  if (params.before && params.before > 0) search.set('before', String(params.before))
  const query = search.toString()
  const payload = await requestJson<{
    ok: true
    user: CommunityUserProfile
    posts: CommunityPost[]
    nextBefore?: number | null
  }>(session.server, `/api/users/${encodeURIComponent(userId)}${query ? `?${query}` : ''}`, {
    token: session.token
  })
  return {
    user: payload.user,
    posts: Array.isArray(payload.posts) ? payload.posts : [],
    nextBefore: Number(payload.nextBefore) || null
  }
}

export async function searchCommunityUsers(
  session: CloudSession,
  q: string
): Promise<CommunityUserSummary[]> {
  const keyword = q.trim()
  if (!keyword) return []
  const payload = await requestJson<{ ok: true; items: CommunityUserSummary[] }>(
    session.server,
    `/api/users/search?q=${encodeURIComponent(keyword)}`,
    { token: session.token }
  )
  return Array.isArray(payload.items) ? payload.items : []
}

export async function followCommunityUser(
  session: CloudSession,
  userId: string
): Promise<{
  following: boolean
  followersCount: number
  notifyPosts: boolean
  groupId: string | null
}> {
  const payload = await requestJson<{
    ok: true
    following: boolean
    followersCount: number
    notifyPosts?: boolean
    groupId?: string | null
  }>(session.server, `/api/users/${encodeURIComponent(userId)}/follow`, {
    method: 'POST',
    token: session.token
  })
  return {
    following: Boolean(payload.following),
    followersCount: Number(payload.followersCount) || 0,
    notifyPosts: payload.notifyPosts !== false,
    groupId: payload.groupId ?? null
  }
}

export async function fetchCommunityConnections(
  session: CloudSession,
  userId: string,
  type: 'followers' | 'following',
  limit = 50
): Promise<CommunityUserSummary[]> {
  const payload = await requestJson<{ ok: true; items: CommunityUserSummary[] }>(
    session.server,
    `/api/users/${encodeURIComponent(userId)}/connections?type=${type}&limit=${Math.min(
      100,
      Math.max(1, limit)
    )}`,
    { token: session.token }
  )
  return Array.isArray(payload.items) ? payload.items : []
}

export type CommunityAdminUser = {
  id: string
  username: string
  displayName: string
  avatar: string
  bio: string
  role: string
  official?: boolean
  disabled: boolean
  createdAt: number
  assetCount: number
  postCount: number
  lastSeenAt: number | null
  quotaBytes?: number
  usedBytes?: number
  isSelf: boolean
}

export async function fetchAdminUsers(
  session: CloudSession,
  params: { q?: string; limit?: number; offset?: number } = {}
): Promise<{ items: CommunityAdminUser[]; total: number; nextOffset: number | null }> {
  const search = new URLSearchParams()
  if (params.q?.trim()) search.set('q', params.q.trim())
  if (params.limit) search.set('limit', String(params.limit))
  if (params.offset && params.offset > 0) search.set('offset', String(params.offset))
  const query = search.toString()
  const payload = await requestJson<{
    ok: true
    items: CommunityAdminUser[]
    total: number
    nextOffset: number | null
  }>(session.server, `/api/admin/users${query ? `?${query}` : ''}`, { token: session.token })
  return {
    items: Array.isArray(payload.items) ? payload.items : [],
    total: Number(payload.total) || 0,
    nextOffset: Number(payload.nextOffset) || null
  }
}

export async function setAdminUserRole(
  session: CloudSession,
  userId: string,
  role: 'user' | 'admin'
): Promise<void> {
  await requestJson<{ ok: true }>(session.server, `/api/admin/users/${userId}/role`, {
    method: 'POST',
    token: session.token,
    contentType: 'application/json',
    body: JSON.stringify({ role })
  })
}

export async function setAdminUserOfficial(
  session: CloudSession,
  userId: string,
  official: boolean
): Promise<boolean> {
  const payload = await requestJson<{ ok: true; official: boolean }>(
    session.server,
    `/api/admin/users/${userId}/official`,
    {
      method: 'POST',
      token: session.token,
      contentType: 'application/json',
      body: JSON.stringify({ official })
    }
  )
  return Boolean(payload.official)
}

export async function setAdminUserDisabled(
  session: CloudSession,
  userId: string,
  disabled: boolean
): Promise<void> {
  await requestJson<{ ok: true }>(session.server, `/api/admin/users/${userId}/status`, {
    method: 'POST',
    token: session.token,
    contentType: 'application/json',
    body: JSON.stringify({ disabled })
  })
}

export async function resetAdminUserPassword(
  session: CloudSession,
  userId: string,
  newPassword: string
): Promise<void> {
  await requestJson<{ ok: true }>(session.server, `/api/admin/users/${userId}/password`, {
    method: 'POST',
    token: session.token,
    contentType: 'application/json',
    body: JSON.stringify({ newPassword })
  })
}

export async function setAdminUserQuota(
  session: CloudSession,
  userId: string,
  quotaBytes: number
): Promise<number> {
  const payload = await requestJson<{ ok: true; quotaBytes: number }>(
    session.server,
    `/api/admin/users/${userId}/quota`,
    {
      method: 'POST',
      token: session.token,
      contentType: 'application/json',
      body: JSON.stringify({ quotaBytes })
    }
  )
  return Number(payload.quotaBytes) || 0
}

export type CommunityAdminLog = {
  id: string
  admin: { id: string; name: string }
  action: string
  targetType: string
  targetId: string
  detail: string
  createdAt: number
}

export async function toggleCommunityCommentLike(
  session: CloudSession,
  commentId: string
): Promise<{ liked: boolean; likeCount: number }> {
  return requestJson(session.server, `/api/comments/${commentId}/like`, {
    method: 'POST',
    token: session.token
  })
}

export async function appealCommunityPost(
  session: CloudSession,
  postId: string,
  reason: string
): Promise<void> {
  await requestJson<{ ok: true }>(session.server, `/api/posts/${postId}/appeal`, {
    method: 'POST',
    token: session.token,
    contentType: 'application/json',
    body: JSON.stringify({ reason })
  })
}

export type CommunityAdminAppeal = {
  id: string
  postId: string
  postTitle: string
  postStatus: string | null
  user: { id: string; username: string; displayName: string; avatar: string }
  reason: string
  status: 'open' | 'accepted' | 'rejected'
  createdAt: number
  resolvedAt: number | null
}

export async function fetchAdminAppeals(
  session: CloudSession,
  params: { status?: 'open' | 'resolved' | 'all'; limit?: number; offset?: number } = {}
): Promise<{ items: CommunityAdminAppeal[]; nextOffset: number | null }> {
  const search = new URLSearchParams()
  if (params.status) search.set('status', params.status)
  if (params.limit) search.set('limit', String(params.limit))
  if (params.offset && params.offset > 0) search.set('offset', String(params.offset))
  const query = search.toString()
  const payload = await requestJson<{
    ok: true
    items: CommunityAdminAppeal[]
    nextOffset: number | null
  }>(session.server, `/api/admin/appeals${query ? `?${query}` : ''}`, { token: session.token })
  return {
    items: Array.isArray(payload.items) ? payload.items : [],
    nextOffset: Number(payload.nextOffset) || null
  }
}

export async function resolveAdminAppeal(
  session: CloudSession,
  appealId: string,
  action: 'accept' | 'reject'
): Promise<void> {
  await requestJson<{ ok: true }>(session.server, `/api/admin/appeals/${appealId}/resolve`, {
    method: 'POST',
    token: session.token,
    contentType: 'application/json',
    body: JSON.stringify({ action })
  })
}

export type CommunityDiscoverAuthor = {
  id: string
  username: string
  displayName: string
  avatar: string
  role: string
  official: boolean
  postsCount: number
  likes: number
  favorites: number
  followersCount: number
}

export type CommunityDiscover = {
  tags: CommunityTag[]
  series: { series: string; count: number }[]
  authors: CommunityDiscoverAuthor[]
}

export async function fetchCommunityDiscover(
  session: CloudSession,
  limit = 12
): Promise<CommunityDiscover> {
  const payload = await requestJson<{
    ok: true
    tags?: CommunityTag[]
    series?: { series: string; count: number }[]
    authors?: CommunityDiscoverAuthor[]
  }>(session.server, `/api/discover?limit=${Math.min(30, Math.max(1, limit))}`, {
    token: session.token
  })
  return {
    tags: Array.isArray(payload.tags) ? payload.tags : [],
    series: Array.isArray(payload.series) ? payload.series : [],
    authors: Array.isArray(payload.authors) ? payload.authors : []
  }
}

export function buildCommunityShareText(
  post: { title: string; description?: string; series?: string; author: { displayName: string } },
  url: string
): string {
  const desc = post.description?.trim()
  return `${post.title}${post.series ? `（${post.series}）` : ''}${
    desc ? `：${desc.slice(0, 80)}` : ''
  } — ${post.author.displayName} 分享的表情：${url}`
}

export async function fetchAdminLogs(
  session: CloudSession,
  params: { limit?: number; offset?: number } = {}
): Promise<{ items: CommunityAdminLog[]; nextOffset: number | null }> {
  const search = new URLSearchParams()
  if (params.limit) search.set('limit', String(params.limit))
  if (params.offset && params.offset > 0) search.set('offset', String(params.offset))
  const query = search.toString()
  const payload = await requestJson<{
    ok: true
    items: CommunityAdminLog[]
    nextOffset: number | null
  }>(session.server, `/api/admin/logs${query ? `?${query}` : ''}`, { token: session.token })
  return {
    items: Array.isArray(payload.items) ? payload.items : [],
    nextOffset: Number(payload.nextOffset) || null
  }
}
