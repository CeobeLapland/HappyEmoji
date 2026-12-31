type RouteDoc = {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete'
  path: string
  tag: string
  summary: string
  isPublic?: boolean
  query?: [name: string, description: string][]
  body?: string
  rawBody?: boolean
}

const ROUTES: RouteDoc[] = [
  // 账号与设备
  { method: 'post', path: '/api/auth/register', tag: 'auth', summary: '注册并登录（空库首个用户自动成为管理员；受注册开关 / 邀请码 / 人数上限约束）', isPublic: true, body: '{ username, password, displayName?, deviceId?, inviteCode? }' },
  { method: 'post', path: '/api/auth/login', tag: 'auth', summary: '登录，签发带 token_version 与设备 id 的 JWT', isPublic: true, body: '{ username, password, deviceId? }' },
  { method: 'post', path: '/api/auth/refresh', tag: 'auth', summary: '续期当前 token' },
  { method: 'post', path: '/api/auth/logout', tag: 'auth', summary: '退出登录（下线当前设备；无设备信息时失效全部 token）' },
  { method: 'post', path: '/api/auth/password', tag: 'auth', summary: '修改密码，旧 token 全部失效并返回新 token', body: '{ currentPassword, newPassword }' },
  { method: 'get', path: '/api/me', tag: 'auth', summary: '当前用户资料与云端 revision' },
  { method: 'patch', path: '/api/me', tag: 'auth', summary: '修改昵称 / 头像 / 简介', body: '{ displayName?, avatar?, bio? }' },
  { method: 'delete', path: '/api/me', tag: 'auth', summary: '注销账号并删除该用户的云端数据与图片', body: '{ password }' },
  { method: 'post', path: '/api/devices', tag: 'auth', summary: '登记或刷新设备信息', body: '{ id, name, platform }' },
  { method: 'get', path: '/api/devices', tag: 'auth', summary: '当前账号的已登录设备列表' },
  { method: 'delete', path: '/api/devices/{id}', tag: 'auth', summary: '下线指定设备（该设备的 token 立即失效）' },

  // 云端同步
  { method: 'get', path: '/api/sync/manifest', tag: 'sync', summary: '拉取增量清单（资产、合集、墓碑与全量 active hash）', query: [['since', '上次同步的 revision']] },
  { method: 'put', path: '/api/sync/blobs/{hash}', tag: 'sync', summary: '流式上传图片字节（校验文件头 / SHA-256 / 单文件上限 / 用户配额与磁盘余量）', rawBody: true },
  { method: 'get', path: '/api/sync/blobs/{hash}', tag: 'sync', summary: '下载图片字节' },
  { method: 'post', path: '/api/sync/metadata', tag: 'sync', summary: '合并资产资料、合集与墓碑，返回缺失 hash 与冲突', body: '{ assets, collections, tombstones }' },
  { method: 'post', path: '/api/sync/delete', tag: 'sync', summary: '提交永久删除墓碑并清理孤儿 blob', body: '{ tombstones }' },
  { method: 'post', path: '/api/sync/gc', tag: 'sync', summary: '手动清理该用户的孤儿 blob（已墓碑化或超过 24 小时未被引用的上传）' },
  { method: 'get', path: '/api/sync/usage', tag: 'sync', summary: '云端用量：资产 / 墓碑 / blob 数与字节、帖子数、生效配额（个人配额或全局默认）' },
  { method: 'post', path: '/api/sync/logs', tag: 'sync', summary: '记录一次客户端同步结果（用于同步历史）', body: '{ uploaded, downloaded, updated, deleted, conflicts, failed, durationMs, deviceName? }' },
  { method: 'get', path: '/api/sync/logs', tag: 'sync', summary: '最近的同步历史', query: [['limit', '返回条数，默认 10，最大 50']] },

  // 社区
  { method: 'post', path: '/api/posts', tag: 'community', summary: '发布合集或选中资产为帖子（支持先审后发；draft=true 存草稿；scheduledAt 定时发布）', body: '{ title, description?, tags?, series?, collectionId?, assetHashes?, draft?, scheduledAt? }' },
  { method: 'get', path: '/api/feed', tag: 'community', summary: '社区 Feed：最新 / 热门 / 官方预设专区 / 关注的人 / FTS5 全文搜索 / 标签 / 系列 / 作者与时间范围筛选', query: [['q', '>=3 字符走 FTS5 trigram 全文搜索标题/描述/标签/系列，并匹配作者用户名 / 昵称；短词回退 LIKE'], ['tag', '标签'], ['series', '系列（精确匹配）'], ['scope', 'following = 只看已关注作者的公开帖；official = 官方预设专区（置顶 + 官方/管理员账号公开帖）'], ['group', 'scope=following 时按关注分组筛选'], ['author', '作者用户 id、用户名或昵称（精确匹配）'], ['from', '起始发布时间毫秒时间戳（含）'], ['to', '结束发布时间毫秒时间戳（含）'], ['sort', 'latest | popular'], ['before', '最新 / 关注排序游标'], ['offset', '热门 / 官方预设分页'], ['limit', '每页条数']] },
  { method: 'get', path: '/api/tags/popular', tag: 'community', summary: '热门标签统计', query: [['limit', '返回条数，默认 16，最大 100']] },
  { method: 'get', path: '/api/discover', tag: 'community', summary: '社区发现聚合：热门标签 / 系列 / 活跃作者（公开帖数、获赞、粉丝数）', query: [['limit', '活跃作者返回条数，默认 12，最大 30']] },
  { method: 'get', path: '/api/posts/{id}', tag: 'community', summary: '帖子详情（含图片列表、置顶 / 系列 / 定时信息，按用户去重累计浏览量）' },
  { method: 'patch', path: '/api/posts/{id}', tag: 'community', summary: '编辑帖子标题 / 描述 / 标签 / 系列', body: '{ title, description?, tags?, series? }' },
  { method: 'post', path: '/api/posts/{id}/publish', tag: 'community', summary: '立即发布自己的草稿或定时帖子（按先审后发进入 published 或 pending；公开时广播并通知粉丝）' },
  { method: 'post', path: '/api/posts/{id}/schedule', tag: 'community', summary: '设置 / 修改 / 取消自己的草稿或定时帖子的定时发布时间（到点由调度器自动发布）', body: '{ scheduledAt: number | null }' },
  { method: 'delete', path: '/api/posts/{id}', tag: 'community', summary: '删除帖子（作者或管理员）' },
  { method: 'get', path: '/api/posts/{id}/cover', tag: 'community', summary: '帖子封面图' },
  { method: 'put', path: '/api/posts/{id}/cover', tag: 'community', summary: '上传 WebP 封面（≤2MB）', rawBody: true },
  { method: 'get', path: '/api/posts/{id}/items/{itemId}', tag: 'community', summary: '帖子图片原图' },
  { method: 'post', path: '/api/posts/{id}/like', tag: 'community', summary: '点赞 / 取消点赞（通知作者）' },
  { method: 'post', path: '/api/posts/{id}/favorite', tag: 'community', summary: '收藏 / 取消收藏（通知作者）' },
  { method: 'get', path: '/api/posts/{id}/comments', tag: 'community', summary: '帖子评论列表' },
  { method: 'post', path: '/api/posts/{id}/comments', tag: 'community', summary: '发表评论或回复（通知被回复者与作者）', body: '{ content, parentId? }' },
  { method: 'post', path: '/api/posts/{id}/report', tag: 'community', summary: '举报帖子', body: '{ reason, detail? }' },
  { method: 'post', path: '/api/comments/{id}/report', tag: 'community', summary: '举报评论', body: '{ reason, detail? }' },
  { method: 'post', path: '/api/comments/{id}/like', tag: 'community', summary: '点赞 / 取消点赞评论（通知评论作者）' },
  { method: 'post', path: '/api/posts/{id}/appeal', tag: 'community', summary: '作者对被隐藏的帖子提交申诉', body: '{ reason }' },
  { method: 'get', path: '/api/my/posts', tag: 'community', summary: '我发布的帖子（含草稿 / 定时 / 待审 / 隐藏）' },
  { method: 'get', path: '/api/my/favorites', tag: 'community', summary: '我收藏的公开帖子' },
  { method: 'get', path: '/api/posts/{id}/package', tag: 'community', summary: '下载帖子整包 zip 用于导入（manifest 带来源帖子元数据、作者与分享链接；通知作者导入数）' },
  { method: 'get', path: '/api/users/search', tag: 'community', summary: '按用户名 / 昵称搜索用户（返回关注 / 粉丝数与是否已关注）', query: [['q', '关键词']] },
  { method: 'get', path: '/api/users/{id}', tag: 'community', summary: '用户公开主页：资料、统计、关注 / 粉丝数、关注设置与公开帖子', query: [['limit', '每页帖子数，默认 30，最大 60'], ['before', '帖子游标']] },
  { method: 'post', path: '/api/users/{id}/follow', tag: 'community', summary: '关注 / 取消关注用户（切换，不能关注自己；新关注可带分组与新帖提醒设置，给作者发 follow 通知）', body: '{ notifyPosts?, groupId? }' },
  { method: 'patch', path: '/api/users/{id}/follow', tag: 'community', summary: '修改已关注用户的新帖提醒与关注分组', body: '{ notifyPosts?, groupId? | null }' },
  { method: 'get', path: '/api/users/{id}/connections', tag: 'community', summary: '用户的粉丝或关注列表（含各自新帖提醒与分组）', query: [['type', 'followers | following'], ['limit', '默认 50，最大 100']] },
  { method: 'get', path: '/api/follow-groups', tag: 'community', summary: '我的关注分组列表（含每个分组人数）' },
  { method: 'post', path: '/api/follow-groups', tag: 'community', summary: '新建关注分组（每人最多 30 个，同名不允许）', body: '{ name }' },
  { method: 'delete', path: '/api/follow-groups/{id}', tag: 'community', summary: '删除关注分组（组内关注回到未分组）' },

  // 梗百科
  { method: 'get', path: '/api/wiki/entries', tag: 'wiki', summary: '梗百科词条列表：全文搜索、分类 / 标签 / 关联帖子筛选与排序（管理员 / 官方账号可 includeHidden=1 查看已隐藏词条）', query: [['q', '>=3 字符走 FTS5 trigram 全文搜索词条名 / 别名 / 释义 / 出处 / 用法 / 分类 / 标签；短词回退 LIKE'], ['category', '分类（精确匹配）'], ['tag', '标签'], ['postId', '只看关联了指定帖子的词条'], ['sort', 'updated | created | name'], ['offset', '偏移'], ['limit', '每页条数，默认 20，最大 50'], ['includeHidden', '1 = 管理员 / 官方账号额外包含已隐藏词条']] },
  { method: 'get', path: '/api/wiki/entries/{id}', tag: 'wiki', summary: '词条详情：完整内容、关联的公开表情包帖子与修订数' },
  { method: 'get', path: '/api/wiki/entries/{id}/revisions', tag: 'wiki', summary: '词条修订历史（含每个版本的内容快照）', query: [['limit', '返回条数，默认 50，最大 100']] },
  { method: 'post', path: '/api/wiki/entries', tag: 'wiki', summary: '新建词条（登录用户均可贡献，每人每小时最多 5 个；自动保存初始修订）', body: '{ name, aliases?, definition, origin?, usageText?, category?, tags?, postIds? }' },
  { method: 'patch', path: '/api/wiki/entries/{id}', tag: 'wiki', summary: '编辑词条并保存修订（每人 10 分钟最多 20 次；已锁定词条仅管理员 / 官方账号可编辑）', body: '{ name?, aliases?, definition?, origin?, usageText?, category?, tags?, postIds?, summary? }' },
  { method: 'post', path: '/api/wiki/entries/{id}/revert', tag: 'wiki', summary: '回滚词条到指定历史修订并记录审计日志（管理员 / 官方账号）', body: '{ revisionId, summary? }' },
  { method: 'post', path: '/api/wiki/entries/{id}/lock', tag: 'wiki', summary: '锁定 / 解除锁定词条（管理员 / 官方账号，记录审计日志）', body: '{ locked }' },
  { method: 'post', path: '/api/wiki/entries/{id}/visibility', tag: 'wiki', summary: '隐藏 / 恢复公开词条（管理员 / 官方账号，记录审计日志）', body: '{ hidden }' },
  { method: 'delete', path: '/api/wiki/entries/{id}', tag: 'wiki', summary: '删除词条及其修订历史（管理员 / 官方账号，记录审计日志）' },

  // 通知
  { method: 'get', path: '/api/notifications', tag: 'notifications', summary: '通知列表、未读数与分类未读数（支持分类 / 只看未读过滤）', query: [['before', '按时间游标翻页'], ['limit', '每页条数，默认 20'], ['group', 'comments | likes | follows | system'], ['unread', '1 = 只看未读']] },
  { method: 'get', path: '/api/notifications/unread', tag: 'notifications', summary: '仅取未读通知数量与分类未读数（轮询用）' },
  { method: 'post', path: '/api/notifications/read', tag: 'notifications', summary: '标记通知已读（ids 指定 / group 按分类 / 都不传表示全部已读）', body: '{ ids?, group? }' },
  { method: 'get', path: '/api/notifications/prefs', tag: 'notifications', summary: '读取通知偏好（分类静音与免打扰时段）' },
  { method: 'post', path: '/api/notifications/prefs', tag: 'notifications', summary: '保存通知偏好：静音分类不再生成通知，免打扰时段内仍入库但不实时推送', body: '{ muted: { comments, likes, follows, system }, dnd: { enabled, start, end } }' },

  // 管理
  { method: 'get', path: '/api/admin/posts', tag: 'admin', summary: '管理端帖子列表（按状态 / 关键词 / 标签 / 作者 / 系列 / 时间筛选，不含草稿与定时帖子）', query: [['status', 'published | pending | hidden'], ['q', '关键词'], ['tag', '标签'], ['author', '作者用户 id、用户名或昵称'], ['series', '系列'], ['from', '起始发布时间毫秒时间戳'], ['to', '结束发布时间毫秒时间戳'], ['before', '游标'], ['limit', '每页条数']] },
  { method: 'post', path: '/api/admin/posts/batch', tag: 'admin', summary: '批量公开 / 隐藏 / 删除帖子（最多 1000 条，去重并忽略不存在的 id；删除同时清理帖子快照目录）', body: '{ ids, action: published | hidden | delete }' },
  { method: 'post', path: '/api/admin/posts/{id}/pin', tag: 'admin', summary: '置顶 / 取消置顶帖子（置顶帖在官方预设专区优先展示）', body: '{ pinned }' },
  { method: 'post', path: '/api/admin/posts/{id}/status', tag: 'admin', summary: '修改帖子状态（published / pending / hidden）', body: '{ status }' },
  { method: 'delete', path: '/api/admin/comments/{id}', tag: 'admin', summary: '删除评论及其子孙回复' },
  { method: 'get', path: '/api/admin/settings', tag: 'admin', summary: '读取管理设置（先审后发、注册开关 / 邀请码 / 人数上限 / 新用户配额、全局默认配额）' },
  { method: 'post', path: '/api/admin/settings', tag: 'admin', summary: '更新管理设置（字段均可选，只更新传入项）', body: '{ postReview?, registrationOpen?, registrationInvite?, registrationLimit?, newUserQuotaBytes? }' },
  { method: 'get', path: '/api/admin/stats', tag: 'admin', summary: '管理统计（用户 / 官方账号 / 资产 / 帖子 / 待审 / 隐藏 / 定时 / 评论 / 举报 / blob / 磁盘余量 / 进程内存）' },
  { method: 'get', path: '/api/admin/reports', tag: 'admin', summary: '举报列表', query: [['status', 'open | resolved | all'], ['limit', '每页条数'], ['offset', '偏移']] },
  { method: 'post', path: '/api/admin/reports/{id}/resolve', tag: 'admin', summary: '处理举报（驳回或隐藏内容，并通知举报人）', body: '{ action: dismiss | hide }' },
  { method: 'get', path: '/api/admin/users', tag: 'admin', summary: '用户管理列表（含资产 / 帖子 / 最近活跃 / 配额 / 官方账号标记）', query: [['q', '用户名或昵称'], ['limit', '每页条数'], ['offset', '偏移']] },
  { method: 'post', path: '/api/admin/users/{id}/role', tag: 'admin', summary: '设置用户角色（user / admin）', body: '{ role }' },
  { method: 'post', path: '/api/admin/users/{id}/official', tag: 'admin', summary: '设为 / 取消官方账号（官方徽章与官方预设专区）', body: '{ official }' },
  { method: 'post', path: '/api/admin/users/{id}/status', tag: 'admin', summary: '停用或恢复账号（停用会立即踢下线）', body: '{ disabled }' },
  { method: 'post', path: '/api/admin/users/{id}/password', tag: 'admin', summary: '管理员重置用户密码', body: '{ newPassword }' },
  { method: 'post', path: '/api/admin/users/{id}/quota', tag: 'admin', summary: '设置单个用户的云端存储配额（0 表示恢复全局默认）', body: '{ quotaBytes }' },
  { method: 'get', path: '/api/admin/appeals', tag: 'admin', summary: '申诉列表', query: [['status', 'open | resolved | all'], ['limit', '每页条数'], ['offset', '偏移']] },
  { method: 'post', path: '/api/admin/appeals/{id}/resolve', tag: 'admin', summary: '处理申诉（通过恢复公开 / 驳回），并通知申诉人', body: '{ action: accept | reject }' },
  { method: 'get', path: '/api/admin/logs', tag: 'admin', summary: '管理操作审计日志', query: [['limit', '每页条数'], ['offset', '偏移']] },

  // 公开分享页
  { method: 'get', path: '/share/{id}', tag: 'share', summary: '公开分享页（HTML：OG / Twitter 卡片、JSON-LD、二维码、复制文案、评论区）', isPublic: true },
  { method: 'get', path: '/share/{id}/qr.svg', tag: 'share', summary: '公开分享页二维码 SVG', isPublic: true },
  { method: 'get', path: '/share/{id}/comments', tag: 'share', summary: '公开分享页评论列表', isPublic: true },
  { method: 'post', path: '/share/{id}/comments', tag: 'share', summary: '公开分享页匿名评论（按 IP 限流，通知作者）', isPublic: true, body: '{ name, content }' },
  { method: 'get', path: '/share/{id}/image/{itemId}', tag: 'share', summary: '公开分享页图片（带 ?v=updated_at 时一年 immutable 缓存）', isPublic: true },
  { method: 'get', path: '/robots.txt', tag: 'share', summary: '爬虫规则（放开 /share/，指向 sitemap）', isPublic: true },
  { method: 'get', path: '/sitemap.xml', tag: 'share', summary: '公开分享页 sitemap（最多 5000 条公开帖，含 lastmod）', isPublic: true },

  // AI 表情工坊
  { method: 'get', path: '/api/ai/status', tag: 'ai', summary: 'AI 工坊状态：Provider、模型、能力、在线状态、限流与 Key 来源（不返回 Key；含 caption 配文能力信息）', body: 'query: provider?, model?' },
  { method: 'post', path: '/api/ai/generate', tag: 'ai', summary: '文生表情：返回 data URL 图片数组（默认 4 张，按用户限流）', body: '{ prompt, negative?, count?, size?, seed? }' },
  { method: 'post', path: '/api/ai/edit', tag: 'ai', summary: '参考图改图 / 图像编辑：images 传 1–14 张 data URL 参考图（按服务商上限）+ 指令', body: '{ prompt, images: [dataUrl], negative?, count?, size?, seed?, provider?, model?, aspect?, transparent? }' },
  { method: 'post', path: '/api/ai/caption', tag: 'ai', summary: 'AI 配文 / 自动打标：看一张图返回标题、梗名、3 条不同语气的配文与建议标签（独立限流，支持硅基流动 / 火山方舟 / mock）', body: '{ image: dataUrl, hint?, provider? }' },
  { method: 'get', path: '/api/ai/keys', tag: 'ai', summary: '我的 AI API Key 列表（只回尾号提示，不返回明文）' },
  { method: 'put', path: '/api/ai/keys/{provider}', tag: 'ai', summary: '保存 / 更新自己的 AI API Key（目前支持 siliconflow / ark，AES-256-GCM 加密存服务端）', body: '{ apiKey }' },
  { method: 'delete', path: '/api/ai/keys/{provider}', tag: 'ai', summary: '删除自己的 AI API Key' },
  { method: 'get', path: '/api/ai/cards', tag: 'ai', summary: '我的 AI 角色卡（云端同步副本：卡片 + 删除墓碑，不含图库资产）' },
  { method: 'post', path: '/api/ai/cards/sync', tag: 'ai', summary: '同步 AI 角色卡：推送本地全量卡片与删除墓碑，按 updatedAt / deletedAt 最后写入优先合并，返回云端全量', body: '{ cards: [{ id, name, image, prompt, seed, createdAt, updatedAt }], tombstones?: [{ id, deletedAt }] }' },

  // 基础
  { method: 'get', path: '/api/events', tag: 'system', summary: 'SSE 实时事件流（notification / post / sync；支持 Authorization 或 ?token=）' },
  { method: 'get', path: '/api/health', tag: 'system', summary: '健康检查', isPublic: true },
  { method: 'get', path: '/api/openapi.json', tag: 'system', summary: 'OpenAPI 3 文档 JSON', isPublic: true }
]

const TAG_DESCRIPTIONS: Record<string, string> = {
  auth: '账号、资料、密码、设备管理',
  sync: '云端同步、用量与同步历史',
  community: '帖子、Feed、互动、评论、作者主页',
  wiki: '梗百科：词条、搜索筛选、关联表情包、修订历史与审核回滚',
  notifications: '社区通知与未读数',
  ai: 'AI 表情生成（mock / 本地 ComfyUI / 硅基流动 / 火山方舟 / OpenAI 兼容）',
  admin: '管理后台：审核、举报、用户管理、审计日志',
  share: '公开分享页与匿名评论',
  system: '健康检查与 API 文档'
}

function buildPaths(): Record<string, Record<string, unknown>> {
  const paths: Record<string, Record<string, unknown>> = {}
  for (const route of ROUTES) {
    const parameters: Record<string, unknown>[] = []
    for (const match of route.path.matchAll(/\{([^}]+)\}/g)) {
      parameters.push({ name: match[1], in: 'path', required: true, schema: { type: 'string' } })
    }
    for (const [name, description] of route.query ?? []) {
      parameters.push({ name, in: 'query', required: false, description, schema: { type: 'string' } })
    }
    const operation: Record<string, unknown> = {
      tags: [route.tag],
      summary: route.summary,
      responses: { '200': { description: '成功（JSON 或文件流）' } }
    }
    if (route.isPublic) operation.security = []
    if (parameters.length > 0) operation.parameters = parameters
    if (route.rawBody) {
      operation.requestBody = {
        required: true,
        content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } }
      }
    } else if (route.body) {
      operation.requestBody = {
        required: true,
        content: {
          'application/json': {
            schema: { type: 'object' },
            description: route.body
          }
        }
      }
    }
    paths[route.path] = { ...(paths[route.path] ?? {}), [route.method]: operation }
  }
  return paths
}

export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'HappyEmoji Server API',
    version: '0.2.0',
    description:
      'HappyEmoji 云端同步、社区与管理后端。除标注公开的接口外都需要 Bearer JWT；错误响应统一为 { ok: false, error, code }。'
  },
  tags: Object.entries(TAG_DESCRIPTIONS).map(([name, description]) => ({ name, description })),
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }
    }
  },
  security: [{ bearerAuth: [] }],
  paths: buildPaths()
}

export function renderDocsHtml(): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>HappyEmoji API Docs</title>
<style>
  :root { color-scheme: light; }
  body { margin: 0; background: #f6f3ec; color: #2f2a24; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 1040px; margin: 0 auto; padding: 32px 20px 64px; }
  header h1 { margin: 0 0 6px; font-size: 26px; }
  header p { margin: 0; color: #7d7466; line-height: 1.6; }
  header a { color: #c45c4a; }
  section { margin-top: 28px; }
  section h2 { font-size: 16px; margin: 0 0 4px; }
  section > p { margin: 0 0 12px; color: #8d8578; font-size: 13px; }
  .op { background: #fffdf8; border: 1px solid #e6dfd2; border-radius: 10px; padding: 10px 12px; margin-bottom: 8px; }
  .op-line { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .method { font-size: 11px; font-weight: 700; letter-spacing: .04em; padding: 3px 8px; border-radius: 6px; color: #fff; min-width: 52px; text-align: center; }
  .get { background: #2f7d5b; } .post { background: #c45c4a; } .put { background: #a06c10; } .patch { background: #6b5b95; } .delete { background: #a33a3a; }
  .path { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 13px; font-weight: 600; }
  .summary { color: #5b544a; font-size: 13px; flex: 1; min-width: 220px; }
  .pub { font-size: 11px; color: #2f7d5b; border: 1px solid #b9dccb; border-radius: 999px; padding: 1px 8px; }
  details { margin-top: 8px; font-size: 12.5px; color: #6b6355; }
  summary { cursor: pointer; color: #8d8578; }
  pre { margin: 8px 0 0; padding: 10px; background: #f6f1e6; border-radius: 8px; overflow-x: auto; font-size: 12px; }
  .search { width: 100%; margin-top: 16px; padding: 10px 12px; border: 1px solid #e3dccf; border-radius: 10px; font: inherit; background: #fffdf8; }
</style>
</head>
<body>
<main>
  <header>
    <h1>HappyEmoji Server API</h1>
    <p>除标注「公开」的接口外都需要 <code>Authorization: Bearer &lt;token&gt;</code>；错误统一返回 <code>{ ok: false, error, code }</code>。原始规范见 <a href="/api/openapi.json">/api/openapi.json</a>。</p>
    <input class="search" id="search" placeholder="搜索接口路径或说明…" />
  </header>
  <div id="root">加载中…</div>
</main>
<script>
(function () {
  var root = document.getElementById('root')
  var search = document.getElementById('search')
  var spec = null
  var TAG_ORDER = ['auth', 'sync', 'community', 'notifications', 'admin', 'share', 'system']
  function methodRank(m) { return ['get', 'post', 'put', 'patch', 'delete'].indexOf(m) }
  function render() {
    if (!spec) return
    var keyword = (search.value || '').trim().toLowerCase()
    var byTag = {}
    Object.keys(spec.paths).forEach(function (path) {
      Object.keys(spec.paths[path]).forEach(function (method) {
        var op = spec.paths[path][method]
        var tag = (op.tags && op.tags[0]) || 'other'
        var haystack = (method + ' ' + path + ' ' + (op.summary || '')).toLowerCase()
        if (keyword && haystack.indexOf(keyword) === -1) return
        if (!byTag[tag]) byTag[tag] = []
        byTag[tag].push({ method: method, path: path, op: op })
      })
    })
    var html = ''
    TAG_ORDER.concat(Object.keys(byTag).filter(function (t) { return TAG_ORDER.indexOf(t) === -1 })).forEach(function (tag) {
      var list = byTag[tag]
      if (!list || !list.length) return
      var tagInfo = (spec.tags || []).filter(function (t) { return t.name === tag })[0]
      list.sort(function (a, b) { return methodRank(a.method) - methodRank(b.method) || a.path.localeCompare(b.path) })
      html += '<section><h2>' + tag + '</h2><p>' + (tagInfo ? tagInfo.description : '') + '</p>'
      list.forEach(function (item) {
        var op = item.op
        var isPublic = op.security && op.security.length === 0
        html += '<div class="op"><div class="op-line">' +
          '<span class="method ' + item.method + '">' + item.method.toUpperCase() + '</span>' +
          '<span class="path">' + item.path + '</span>' +
          '<span class="summary">' + (op.summary || '') + '</span>' +
          (isPublic ? '<span class="pub">公开</span>' : '') +
          '</div>'
        var details = ''
        if (op.parameters && op.parameters.length) {
          details += '<div>参数：' + op.parameters.map(function (p) { return p.in + ' <code>' + p.name + '</code>' + (p.description ? '（' + p.description + '）' : '') }).join('、') + '</div>'
        }
        if (op.requestBody && op.requestBody.content) {
          var content = op.requestBody.content
          var type = Object.keys(content)[0]
          var desc = content[type] && content[type].description
          details += '<div>请求体：<code>' + type + '</code>' + (desc ? ' ' + desc : '') + '</div>'
        }
        if (details) html += '<details><summary>查看参数</summary>' + details + '</details>'
        html += '</div>'
      })
      html += '</section>'
    })
    root.innerHTML = html || '<p>没有匹配的接口</p>'
  }
  fetch('/api/openapi.json').then(function (r) { return r.json() }).then(function (data) {
    spec = data
    render()
    search.addEventListener('input', render)
  }).catch(function () {
    root.textContent = '加载 API 文档失败，请直接访问 /api/openapi.json'
  })
})()
</script>
</body>
</html>`
}
