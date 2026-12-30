import { createHash, randomUUID } from 'node:crypto'

const base = (process.env.SMOKE_BASE_URL ?? 'http://127.0.0.1:8787').replace(/\/+$/, '')
const suffix = Date.now().toString(36)
const username = process.env.SMOKE_USERNAME ?? `smoke_${suffix}`
const password = 'smoke-pass-123'

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

async function request(path, options = {}, token) {
  const response = await fetch(`${base}${path}`, {
    ...options,
    headers: {
      ...(options.body instanceof Buffer ? { 'Content-Type': 'application/octet-stream' } : {}),
      ...(options.body && !(options.body instanceof Buffer)
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers ?? {})
    }
  })
  const text = await response.text()
  let body = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = text
  }
  return { status: response.status, body }
}

async function main() {
  const registered = await request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username, password, displayName: '冒烟测试' })
  })
  assert(registered.status === 200 && registered.body?.ok, '注册失败')
  const token = registered.body.token
  const isAdmin = registered.body.user?.role === 'admin'

  const image = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from(`happyemoji-smoke-${suffix}`)
  ])
  const hash = createHash('sha256').update(image).digest('hex')

  const uploaded = await request(
    `/api/sync/blobs/${hash}`,
    { method: 'PUT', body: image },
    token
  )
  assert(uploaded.status === 200 && uploaded.body?.ok, '上传失败')

  const collectionId = randomUUID()
  const createdAt = Date.now()
  const asset = {
    id: randomUUID(),
    hash,
    name: 'smoke.png',
    type: 'static',
    format: 'png',
    width: 1,
    height: 1,
    bytes: image.length,
    createdAt,
    updatedAt: createdAt,
    favorite: false,
    tags: ['smoke'],
    note: 'smoke',
    ocrText: '图中文字',
    collectionIds: [collectionId]
  }

  const metadata = await request(
    '/api/sync/metadata',
    {
      method: 'POST',
      body: JSON.stringify({
        assets: [asset],
        collections: [{ id: collectionId, name: '冒烟合集', createdAt }],
        tombstones: []
      })
    },
    token
  )
  assert(metadata.status === 200 && metadata.body?.ok, '提交资料失败')
  assert(metadata.body.added === 1, '资产未新增')
  assert(metadata.body.collections === 1, '合集未新建')

  const manifest = await request('/api/sync/manifest?since=0', {}, token)
  assert(manifest.status === 200 && manifest.body?.ok, '拉取清单失败')
  assert(manifest.body.assets.length === 1, '清单资产数量不正确')
  assert(manifest.body.assets[0].hash === hash, '清单 hash 不正确')
  assert(manifest.body.assets[0].tags[0] === 'smoke', '标签丢失')
  assert(manifest.body.assets[0].ocrText === '图中文字', '识别文字丢失')
  assert(manifest.body.tombstones.length === 0, '不应有墓碑')
  assert(manifest.body.revision > 0, '修订号未推进')

  const conflict = await request(
    '/api/sync/metadata',
    {
      method: 'POST',
      body: JSON.stringify({
        assets: [{ ...asset, name: 'stale.png', tags: ['stale'], updatedAt: createdAt - 1 }],
        collections: [],
        tombstones: []
      })
    },
    token
  )
  assert(conflict.status === 200 && conflict.body?.ok, '冲突写入失败')
  assert(conflict.body.conflicts.length === 1, '未返回冲突')
  assert(conflict.body.conflicts[0].hash === hash, '冲突 hash 不正确')
  assert(conflict.body.conflicts[0].serverAsset?.name === 'smoke.png', '冲突缺少云端资料')
  assert(conflict.body.conflicts[0].clientAsset?.name === 'stale.png', '冲突缺少本地资料')

  const afterConflict = await request('/api/sync/manifest?since=0', {}, token)
  assert(afterConflict.body.assets[0].name === 'smoke.png', '冲突后不应覆盖云端版本')
  assert(afterConflict.body.assets[0].tags[0] === 'smoke', '冲突后标签被覆盖')

  const downloaded = await fetch(`${base}/api/sync/blobs/${hash}`, {
    headers: { Authorization: `Bearer ${token}` }
  })
  assert(downloaded.status === 200, '下载失败')
  const downloadedBytes = Buffer.from(await downloaded.arrayBuffer())
  assert(downloadedBytes.equals(image), '下载内容不一致')

  const deletedAt = Date.now()
  const deleted = await request(
    '/api/sync/metadata',
    {
      method: 'POST',
      body: JSON.stringify({ assets: [], collections: [], tombstones: [{ hash, deletedAt }] })
    },
    token
  )
  assert(deleted.status === 200 && deleted.body?.ok, '删除同步失败')
  assert(deleted.body.deleted === 1, '删除计数不正确')

  const afterDelete = await request('/api/sync/manifest?since=0', {}, token)
  assert(afterDelete.body.assets.length === 0, '删除后资产仍存在')
  assert(afterDelete.body.tombstones.length === 1, '删除后墓碑缺失')
  assert(afterDelete.body.tombstones[0].hash === hash, '墓碑 hash 不正确')

  // 永久删除会清理孤儿 blob，恢复前需要像真实客户端一样重新上传图片
  const reuploaded = await request(
    `/api/sync/blobs/${hash}`,
    { method: 'PUT', body: image },
    token
  )
  assert(reuploaded.status === 200 && reuploaded.body?.ok, '删除后重新上传失败')

  const restoredAsset = { ...asset, updatedAt: deletedAt + 1 }
  const restored = await request(
    '/api/sync/metadata',
    {
      method: 'POST',
      body: JSON.stringify({ assets: [restoredAsset], collections: [], tombstones: [] })
    },
    token
  )
  assert(restored.status === 200 && restored.body?.ok, '恢复同步失败')
  assert(restored.body.restored === 1, '恢复计数不正确')

  const afterRestore = await request('/api/sync/manifest?since=0', {}, token)
  assert(afterRestore.body.assets.length === 1, '恢复后资产缺失')
  assert(afterRestore.body.tombstones.length === 0, '恢复后墓碑未清理')

  const published = await request(
    '/api/posts',
    {
      method: 'POST',
      body: JSON.stringify({
        title: '冒烟社区合集',
        description: '社区冒烟测试',
        tags: ['smoke', '社区'],
        collectionId
      })
    },
    token
  )
  assert(published.status === 200 && published.body?.ok, '社区发布失败')
  const postId = published.body.post.id

  const feed = await request('/api/feed?limit=10', {}, token)
  assert(feed.status === 200 && feed.body?.ok, '社区 Feed 失败')
  assert(feed.body.items.some((item) => item.id === postId), 'Feed 缺少刚发布的帖子')

  const liked = await request(`/api/posts/${postId}/like`, { method: 'POST' }, token)
  assert(liked.status === 200 && liked.body.liked === true, '社区点赞失败')
  const favorited = await request(`/api/posts/${postId}/favorite`, { method: 'POST' }, token)
  assert(favorited.status === 200 && favorited.body.favorited === true, '社区收藏失败')
  const favorites = await request('/api/my/favorites', {}, token)
  assert(
    favorites.status === 200 && favorites.body.items.some((item) => item.id === postId),
    '我的收藏缺少刚收藏的帖子'
  )
  const taggedFeed = await request('/api/feed?tag=社区', {}, token)
  assert(
    taggedFeed.status === 200 && taggedFeed.body.items.some((item) => item.id === postId),
    '标签筛选缺少刚发布的帖子'
  )
  const otherTagFeed = await request('/api/feed?tag=不存在的标签', {}, token)
  assert(
    !otherTagFeed.body.items.some((item) => item.id === postId),
    '标签筛选未生效'
  )
  const popularTags = await request('/api/tags/popular', {}, token)
  assert(
    popularTags.status === 200 &&
      popularTags.body.items.some((item) => item.tag === 'smoke' && item.count >= 1),
    '热门标签缺少 smoke'
  )
  const commented = await request(
    `/api/posts/${postId}/comments`,
    { method: 'POST', body: JSON.stringify({ content: '冒烟评论' }) },
    token
  )
  assert(commented.status === 200 && commented.body?.ok, '社区评论失败')
  const commentId = commented.body.comment.id
  const replied = await request(
    `/api/posts/${postId}/comments`,
    {
      method: 'POST',
      body: JSON.stringify({ content: '冒烟回复', parentId: commentId })
    },
    token
  )
  assert(replied.status === 200 && replied.body?.ok, '回复评论失败')
  const replyId = replied.body.comment.id
  assert(replied.body.comment.parentId === commentId, '回复 parentId 不正确')
  assert(
    typeof replied.body.comment.replyToName === 'string' &&
      replied.body.comment.replyToName.length > 0,
    '回复缺少 replyToName'
  )
  const threadedComments = await request(`/api/posts/${postId}/comments`, {}, token)
  const replyRow = threadedComments.body.items.find((item) => item.id === replyId)
  assert(
    replyRow && replyRow.parentId === commentId && replyRow.replyToName,
    '评论列表未返回回复关系'
  )

  const packageResponse = await fetch(`${base}/api/posts/${postId}/package`, {
    headers: { Authorization: `Bearer ${token}` }
  })
  assert(packageResponse.status === 200, '社区导入包下载失败')
  const packageBytes = new Uint8Array(await packageResponse.arrayBuffer())
  assert(packageBytes.length > 0, '社区导入包为空')

  const singlePost = await request(
    '/api/posts',
    {
      method: 'POST',
      body: JSON.stringify({
        title: '冒烟单张',
        description: '单张发布',
        tags: ['单张'],
        assetHashes: [hash]
      })
    },
    token
  )
  assert(singlePost.status === 200 && singlePost.body?.ok, '单张发布失败')
  assert(singlePost.body.post.itemCount === 1, '单张发布图片数不正确')

  const badToken = await request('/api/sync/manifest?since=0', {}, 'bad-token')
  assert(badToken.status === 401, '错误 token 未拒绝')

  const edited = await request(
    `/api/posts/${postId}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        title: '冒烟社区合集（已编辑）',
        description: '编辑后的描述',
        tags: ['smoke', '已编辑']
      })
    },
    token
  )
  assert(edited.status === 200 && edited.body?.ok, '帖子编辑失败')

  const detail = await request(`/api/posts/${postId}`, {}, token)
  assert(detail.status === 200 && detail.body?.ok, '帖子详情读取失败')
  assert(detail.body.post.title === '冒烟社区合集（已编辑）', '编辑标题未生效')
  assert(detail.body.post.tags.includes('已编辑'), '编辑标签未生效')
  const firstItemId = detail.body.post.items[0]?.id
  assert(firstItemId, '帖子缺少图片')

  const sharePage = await fetch(`${base}/share/${postId}`)
  assert(sharePage.status === 200, '公开分享页不可访问')
  assert((sharePage.headers.get('content-type') ?? '').includes('text/html'), '分享页类型不正确')
  const shareHtml = await sharePage.text()
  assert(shareHtml.includes('冒烟社区合集（已编辑）'), '分享页标题缺失')
  assert(shareHtml.includes(`/share/${postId}/image/${firstItemId}`), '分享页图片缺失')

  const shareImage = await fetch(`${base}/share/${postId}/image/${firstItemId}`)
  assert(shareImage.status === 200, '分享页图片不可访问')
  assert(
    (shareImage.headers.get('cache-control') ?? '').includes('max-age=3600'),
    '分享图片缺少长缓存'
  )

  const coverBytes = Buffer.concat([
    Buffer.from('RIFF'),
    Buffer.from([0x04, 0x00, 0x00, 0x00]),
    Buffer.from('WEBP')
  ])
  const coverUploaded = await request(
    `/api/posts/${postId}/cover`,
    { method: 'PUT', body: coverBytes },
    token
  )
  assert(coverUploaded.status === 200, '封面上传失败')
  const coverResponse = await fetch(`${base}/api/posts/${postId}/cover`, {
    headers: { Authorization: `Bearer ${token}` }
  })
  assert(
    coverResponse.status === 200 &&
      (coverResponse.headers.get('content-type') ?? '').includes('image/webp'),
    '封面未按 WebP 返回'
  )

  const shareCommentsInitial = await request(`/share/${postId}/comments`)
  assert(
    shareCommentsInitial.status === 200 &&
      shareCommentsInitial.body.items.some((item) => item.content === '冒烟评论'),
    '分享页初始评论读取失败'
  )
  const guestCommented = await request(`/share/${postId}/comments`, {
    method: 'POST',
    body: JSON.stringify({ name: '路人甲', content: '分享页评论' })
  })
  assert(guestCommented.status === 200 && guestCommented.body?.ok, '分享页评论失败')
  const guestCommentId = guestCommented.body.comment.id
  const appComments = await request(`/api/posts/${postId}/comments`, {}, token)
  assert(
    appComments.body.items.some((item) => item.author.displayName === '路人甲'),
    'App 内未显示分享页评论'
  )
  const shareComments = await request(`/share/${postId}/comments`)
  assert(
    shareComments.body.items.some(
      (item) => item.authorName === '路人甲' && item.content === '分享页评论'
    ),
    '分享页评论未出现'
  )
  const shareHtmlWithComment = await fetch(`${base}/share/${postId}`).then((response) =>
    response.text()
  )
  assert(shareHtmlWithComment.includes('分享页评论'), '分享页未渲染评论')

  const other = await request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username: `other_${suffix}`, password })
  })
  assert(other.status === 200 && other.body?.ok, '第二个账号注册失败')
  assert(other.body.user.role === 'user', '第二个账号不应是管理员')
  const otherDownload = await request(`/api/sync/blobs/${hash}`, {}, other.body.token)
  assert(otherDownload.status === 404, '其他账号不应下载到该文件')

  const otherAdminList = await request('/api/admin/posts', {}, other.body.token)
  assert(otherAdminList.status === 403, '非管理员不应访问管理列表')
  const otherStats = await request('/api/admin/stats', {}, other.body.token)
  assert(otherStats.status === 403, '非管理员不应访问管理统计')

  const viewed = await request(`/api/posts/${postId}`, {}, other.body.token)
  assert(viewed.status === 200 && viewed.body?.ok, '其他用户读取帖子详情失败')
  assert(viewed.body.post.viewCount === 1, '浏览量未按用户去重计数')
  const viewedAgain = await request(`/api/posts/${postId}`, {}, other.body.token)
  assert(viewedAgain.body.post.viewCount === 1, '同一用户重复打开不应重复计数')

  const otherPackage = await fetch(`${base}/api/posts/${postId}/package`, {
    headers: { Authorization: `Bearer ${other.body.token}` }
  })
  assert(otherPackage.status === 200, '其他用户下载导入包失败')
  const statsAfterImport = await request(`/api/posts/${postId}`, {}, other.body.token)
  assert(statsAfterImport.body.post.importCount === 1, '导入次数未记录')

  const popularFirst = await request(
    '/api/feed?sort=popular&limit=1',
    {},
    other.body.token
  )
  assert(popularFirst.status === 200 && popularFirst.body?.ok, '热门 Feed 读取失败')
  assert(popularFirst.body.items.length === 1, '热门 Feed 每页数量不正确')
  assert(popularFirst.body.nextOffset === 1, '热门 Feed 缺少分页游标')
  assert(popularFirst.body.items[0].id === postId, '热门排序未计入导入/互动权重')
  const popularSecond = await request(
    '/api/feed?sort=popular&limit=1&offset=1',
    {},
    other.body.token
  )
  assert(popularSecond.status === 200 && popularSecond.body?.ok, '热门 Feed 第二页读取失败')
  assert(
    popularSecond.body.items.length === 1 && popularSecond.body.items[0].id !== postId,
    '热门 Feed 第二页内容不正确'
  )

  const otherEdit = await request(
    `/api/posts/${postId}`,
    { method: 'PATCH', body: JSON.stringify({ title: '越权改名', description: '', tags: [] }) },
    other.body.token
  )
  assert(otherEdit.status === 403, '非作者不应编辑帖子')

  const ownReport = await request(
    `/api/posts/${postId}/report`,
    { method: 'POST', body: JSON.stringify({ reason: 'other', detail: '' }) },
    token
  )
  assert(ownReport.status === 400, '作者不应举报自己的帖子')

  const otherCoverUpload = await request(
    `/api/posts/${postId}/cover`,
    { method: 'PUT', body: coverBytes },
    other.body.token
  )
  assert(otherCoverUpload.status === 403, '非作者不应上传帖子封面')

  const reported = await request(
    `/api/posts/${postId}/report`,
    { method: 'POST', body: JSON.stringify({ reason: 'ads', detail: '冒烟举报' }) },
    other.body.token
  )
  assert(reported.status === 200 && reported.body?.ok, '举报帖子失败')
  const reportedAgain = await request(
    `/api/posts/${postId}/report`,
    { method: 'POST', body: JSON.stringify({ reason: 'ads', detail: '重复举报' }) },
    other.body.token
  )
  assert(
    reportedAgain.status === 200 && reportedAgain.body?.ok,
    '重复举报应更新原举报而不是报错'
  )

  if (isAdmin) {
    const stats = await request('/api/admin/stats', {}, token)
    assert(
      stats.status === 200 &&
        stats.body?.ok &&
        stats.body.users >= 1 &&
        stats.body.posts >= 1,
      '管理统计读取失败'
    )
    const reportList = await request('/api/admin/reports', {}, token)
    assert(reportList.status === 200 && reportList.body?.ok, '举报列表读取失败')
    const openReport = reportList.body.items.find(
      (item) => item.targetType === 'post' && item.targetId === postId
    )
    assert(openReport, '举报列表缺少刚提交的举报')
    const dismissed = await request(
      `/api/admin/reports/${openReport.id}/resolve`,
      { method: 'POST', body: JSON.stringify({ action: 'dismiss' }) },
      token
    )
    assert(dismissed.status === 200 && dismissed.body?.ok, '忽略举报失败')

    const reportedAfterDismiss = await request(
      `/api/posts/${postId}/report`,
      { method: 'POST', body: JSON.stringify({ reason: 'illegal', detail: '再次举报' }) },
      other.body.token
    )
    assert(reportedAfterDismiss.status === 200, '忽略后再次举报失败')
    const reportList2 = await request('/api/admin/reports', {}, token)
    const hideReport = reportList2.body.items.find(
      (item) => item.targetType === 'post' && item.targetId === postId
    )
    assert(hideReport, '再次举报后举报列表缺失')
    const hiddenByReport = await request(
      `/api/admin/reports/${hideReport.id}/resolve`,
      { method: 'POST', body: JSON.stringify({ action: 'hide' }) },
      token
    )
    assert(hiddenByReport.status === 200 && hiddenByReport.body?.ok, '按举报隐藏内容失败')
    const afterReportHide = await request(`/api/posts/${postId}`, {}, other.body.token)
    assert(afterReportHide.status === 404, '按举报隐藏后帖子仍可访问')
    const restoredAfterReport = await request(
      `/api/admin/posts/${postId}/status`,
      { method: 'POST', body: JSON.stringify({ status: 'published' }) },
      token
    )
    assert(restoredAfterReport.status === 200, '按举报隐藏后恢复失败')

    const settingsOn = await request(
      '/api/admin/settings',
      { method: 'POST', body: JSON.stringify({ postReview: true }) },
      token
    )
    assert(
      settingsOn.status === 200 && settingsOn.body.postReview === true,
      '开启先审后发失败'
    )
    const pendingPost = await request(
      '/api/posts',
      {
        method: 'POST',
        body: JSON.stringify({
          title: '冒烟待审帖子',
          description: '先审后发',
          tags: ['待审'],
          assetHashes: [hash]
        })
      },
      token
    )
    assert(
      pendingPost.status === 200 && pendingPost.body.post.status === 'pending',
      '先审后发未生成待审帖子'
    )
    const pendingId = pendingPost.body.post.id
    const pendingFeed = await request('/api/feed?limit=30', {}, other.body.token)
    assert(
      !pendingFeed.body.items.some((item) => item.id === pendingId),
      '待审帖子不应出现在公开 Feed'
    )
    const pendingOtherDetail = await request(`/api/posts/${pendingId}`, {}, other.body.token)
    assert(pendingOtherDetail.status === 404, '其他用户不应看到待审帖子')
    const pendingAdminList = await request('/api/admin/posts?status=pending', {}, token)
    assert(
      pendingAdminList.body.items.some((item) => item.id === pendingId),
      '管理列表缺少待审帖子'
    )
    const approved = await request(
      `/api/admin/posts/${pendingId}/status`,
      { method: 'POST', body: JSON.stringify({ status: 'published' }) },
      token
    )
    assert(approved.status === 200, '通过审核失败')
    const approvedFeed = await request('/api/feed?limit=30', {}, other.body.token)
    assert(
      approvedFeed.body.items.some((item) => item.id === pendingId),
      '通过审核后帖子未公开'
    )
    const settingsOff = await request(
      '/api/admin/settings',
      { method: 'POST', body: JSON.stringify({ postReview: false }) },
      token
    )
    assert(settingsOff.status === 200 && settingsOff.body.postReview === false, '关闭先审后发失败')

    const hidden = await request(
      `/api/admin/posts/${postId}/status`,
      { method: 'POST', body: JSON.stringify({ status: 'hidden' }) },
      token
    )
    assert(hidden.status === 200 && hidden.body.status === 'hidden', '隐藏帖子失败')

    const hiddenFeed = await request('/api/feed?limit=10', {}, other.body.token)
    assert(
      !hiddenFeed.body.items.some((item) => item.id === postId),
      '隐藏帖子仍出现在 Feed'
    )

    const hiddenDetail = await request(`/api/posts/${postId}`, {}, other.body.token)
    assert(hiddenDetail.status === 404, '其他用户不应看到隐藏帖子')

    const hiddenShare = await fetch(`${base}/share/${postId}`)
    assert(hiddenShare.status === 404, '隐藏帖子的分享页仍可访问')
    const hiddenShareImage = await fetch(`${base}/share/${postId}/image/${firstItemId}`)
    assert(hiddenShareImage.status === 404, '隐藏帖子的分享图片仍可访问')
    const hiddenShareComments = await fetch(`${base}/share/${postId}/comments`)
    assert(hiddenShareComments.status === 404, '隐藏帖子的分享评论仍可访问')

    const adminList = await request('/api/admin/posts?status=hidden&q=冒烟', {}, token)
    assert(adminList.status === 200 && adminList.body?.ok, '管理列表读取失败')
    assert(
      adminList.body.items.some((item) => item.id === postId && item.status === 'hidden'),
      '管理列表缺少隐藏帖子'
    )

    const adminDetail = await request(`/api/posts/${postId}`, {}, token)
    assert(adminDetail.body.post.status === 'hidden', '帖子状态未更新')

    const restoredPost = await request(
      `/api/admin/posts/${postId}/status`,
      { method: 'POST', body: JSON.stringify({ status: 'published' }) },
      token
    )
    assert(restoredPost.status === 200 && restoredPost.body.status === 'published', '恢复帖子失败')

    const shareAgain = await fetch(`${base}/share/${postId}`)
    assert(shareAgain.status === 200, '恢复后分享页不可访问')

    const deletedGuestComment = await request(
      `/api/admin/comments/${guestCommentId}`,
      { method: 'DELETE' },
      token
    )
    assert(
      deletedGuestComment.status === 200 && deletedGuestComment.body.commentCount === 2,
      '删除分享页评论失败'
    )
    const deletedComment = await request(
      `/api/admin/comments/${commentId}`,
      { method: 'DELETE' },
      token
    )
    assert(
      deletedComment.status === 200 && deletedComment.body.commentCount === 0,
      '删除评论失败'
    )
    const commentsAfter = await request(`/api/posts/${postId}/comments`, {}, token)
    assert(
      !commentsAfter.body.items.some((item) => item.id === commentId),
      '删除后评论仍存在'
    )
    assert(
      !commentsAfter.body.items.some((item) => item.id === replyId),
      '删除父评论后回复仍存在'
    )

    const batchPost = await request(
      '/api/posts',
      {
        method: 'POST',
        body: JSON.stringify({
          title: '冒烟批量管理',
          tags: ['冒烟批量'],
          assetHashes: [hash]
        })
      },
      token
    )
    assert(batchPost.status === 200, '批量测试帖子发布失败')
    const batchId = batchPost.body.post.id
    const tagFiltered = await request(
      `/api/admin/posts?tag=${encodeURIComponent('冒烟批量')}`,
      {},
      token
    )
    assert(
      tagFiltered.body.items.some((item) => item.id === batchId),
      '管理标签筛选失败'
    )
    const batchHidden = await request(
      '/api/admin/posts/batch',
      { method: 'POST', body: JSON.stringify({ ids: [batchId], action: 'hidden' }) },
      token
    )
    assert(
      batchHidden.status === 200 && batchHidden.body.updated === 1,
      '批量隐藏失败'
    )
    const batchDeleted = await request(
      '/api/admin/posts/batch',
      { method: 'POST', body: JSON.stringify({ ids: [batchId], action: 'delete' }) },
      token
    )
    assert(
      batchDeleted.status === 200 && batchDeleted.body.deleted === 1,
      '批量删除失败'
    )
    const batchGone = await request(`/api/posts/${batchId}`, {}, token)
    assert(batchGone.status === 404, '批量删除后帖子仍存在')
  } else {
    const adminList = await request('/api/admin/posts', {}, token)
    assert(adminList.status === 403, '非管理员不应访问管理列表')
  }

  const baseManifest = await request('/api/sync/manifest?since=0', {}, token)
  assert(baseManifest.status === 200 && baseManifest.body?.ok, '基础清单读取失败')
  const baseRev = baseManifest.body.revision
  const incrementalAsset = { ...asset, name: '冒烟增量.png', updatedAt: Date.now() }
  const incrementalPush = await request(
    '/api/sync/metadata',
    {
      method: 'POST',
      body: JSON.stringify({ assets: [incrementalAsset], collections: [], tombstones: [] })
    },
    token
  )
  assert(incrementalPush.status === 200 && incrementalPush.body?.ok, '增量资料提交失败')
  const incrementalManifest = await request(
    `/api/sync/manifest?since=${baseRev}`,
    {},
    token
  )
  assert(incrementalManifest.status === 200 && incrementalManifest.body?.ok, '增量清单读取失败')
  assert(incrementalManifest.body.assets.length === 1, '增量清单应只返回变更资产')
  assert(
    incrementalManifest.body.assets[0].name === '冒烟增量.png',
    '增量清单资产资料不正确'
  )
  assert(incrementalManifest.body.hashes.includes(hash), '增量清单缺少全量 hash 索引')
  assert(incrementalManifest.body.revision > baseRev, '增量清单修订号未前进')

  const deleteRev = incrementalManifest.body.revision
  const tombstoneDeleted = await request(
    '/api/sync/delete',
    {
      method: 'POST',
      body: JSON.stringify({ tombstones: [{ hash, deletedAt: Date.now() + 1 }] })
    },
    token
  )
  assert(
    tombstoneDeleted.status === 200 && tombstoneDeleted.body.deleted === 1,
    '同步删除接口失败'
  )
  const afterSyncDelete = await request(`/api/sync/manifest?since=${deleteRev}`, {}, token)
  assert(
    !afterSyncDelete.body.assets.some((item) => item.hash === hash),
    '删除后资产仍在增量清单'
  )
  assert(
    afterSyncDelete.body.tombstones.some((item) => item.hash === hash),
    '删除后缺少墓碑'
  )
  assert(!afterSyncDelete.body.hashes.includes(hash), '删除后 hash 索引仍包含资产')

  let cleanup = 'kept'
  if (process.env.SMOKE_KEEP !== '1') {
    try {
      const removed = await request(
        '/api/me',
        { method: 'DELETE', body: JSON.stringify({ password }) },
        token
      )
      cleanup = removed.status === 200 && removed.body?.ok ? 'done' : `failed:${removed.status}`
    } catch {
      cleanup = 'failed'
    }
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        username,
        hash,
        role: isAdmin ? 'admin' : 'user',
        revision: afterRestore.body.revision,
        cleanup,
        checks: [
          'register',
          'upload',
          'metadata',
          'manifest',
          'conflict',
          'download',
          'delete',
          'restore',
          'community-publish',
          'community-feed',
          'community-favorites',
          'community-tags',
          'community-replies',
          'community-interactions',
          'community-package',
          'community-single',
          'community-edit',
          'community-stats',
          'community-popular-paging',
          'community-report',
          'community-cover',
          'cache-headers',
          'share-page',
          'share-comments',
          'sync-incremental',
          'sync-delete',
          'auth',
          isAdmin ? 'admin-hide' : 'admin-denied',
          isAdmin ? 'admin-stats' : 'admin-stats-denied',
          ...(isAdmin
            ? ['admin-report', 'admin-review', 'admin-restore', 'admin-comment-delete', 'admin-batch']
            : []),
          ...(cleanup === 'done' ? ['cleanup-account'] : [])
        ]
      },
      null,
      2
    )
  )
}

main().catch((error) => {
  console.error('SMOKE FAILED:', error.message)
  process.exit(1)
})
