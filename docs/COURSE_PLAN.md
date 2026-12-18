# HappyEmoji 移动互联课设方案

本文档定义课设阶段的目标、后端架构、同步协议、社区功能、客户端改造、部署方式、分期验收与答辩演示。它与 [ROADMAP.md](./ROADMAP.md)、[TECH.md](./TECH.md)、[HANDOFF.md](./HANDOFF.md) 配套：ROADMAP 管进度，TECH 管已实现细节，本文档管“下一步要做什么、做到什么算完成”。

## 1. 题目与定位

**题目**：HappyEmoji——本地优先的表情包收集、整理、编辑与多端社区应用。

**一句话定位**：桌面端和 Android 共用一套业务逻辑，先把图库做好用；局域网/USB 作为离线互传；云服务器负责账号、跨网络同步与社区发布。

1. 本地优先：断网也能收图、找图、编辑、发送。
2. 多端一致：同一账号在电脑和手机上同步新增图片与资料。
3. 社区闭环：把自己的合集发布成快照，别人能浏览、搜索、点赞、评论并一键导入。

## 2. 现状与“够用”结论

### 2.1 已经完成

| 能力 | 状态 |
| --- | --- |
| Windows 桌面端 | 图库、合集、回收站、搜索、标签、编辑器、导出、拖出、剪贴板收图 |
| Android 端 | 窄屏布局、系统分享接收、相册多选、保存到相册、系统分享、相册自动收图 |
| 整库备份 | zip 导出；导入支持合并与替换两种模式；桌面端每天自动备份并保留最近几份 |
| 局域网/USB 互传 | 6 位 PIN、`adb reverse`、双向增量图片、资料双向同步、合集映射 |
| 数据模型 | IndexedDB：`assets`、`blobs`、`collections`、`drafts`，SHA-256 去重 |

### 2.2 “够用”的判断

| 目标 | 结论 |
| --- | --- |
| 个人日常使用 | 已经够用，当前闭环完整 |
| 课设合格的本地应用 | 已经明显超出 |
| 课设优秀的“移动互联”项目 | 还差云账号、跨网络同步与社区展示 |

因此后端不是“推翻重做”，而是补上当前缺失的“跨网络、多用户、可展示”的一层。

## 3. 总体目标与边界

### 3.1 必做

- 账号注册/登录，JWT 鉴权。
- 云端同步：新增图片按 hash 上传，资料按修订号增量拉取。
- 多设备：同一账号在电脑和手机上看到同一份库。
- 社区：发布合集快照、Feed、搜索、详情、点赞、评论、导入。
- 部署：一台云服务器 + Docker Compose + HTTPS。

### 3.2 不做

- 即时通讯、关注流、私信。
- 实时协作编辑、多人同时改同一张图。
- CDN、Elasticsearch、Kubernetes、消息队列。
- 复杂权限体系、付费、直播、短视频。
- 公开用户私有库；只有显式“发布”的合集才会进入社区。

课设没有真实用户规模压力，单机、单进程、单库足够；不为了“以后可能很多人”提前上分布式。

## 4. 总体架构

```text
┌──────────────────────────────┐
│ Windows Electron             │
│ Android Capacitor            │
│ 同一套 React 渲染层           │
│ platform 适配层               │
│ lib/sync.ts（抽取后的同步核心）│
└──────────────┬───────────────┘
               │
      ┌────────┴────────┐
      │                 │
LAN 适配器          Cloud 适配器
(现有 lan.ts)        (HTTPS + JWT)
      │                 │
  电脑本机服务        Nginx (TLS)
   USB / 局域网            │
                     Fastify API
                      │        │
            SQLite（可迁 Postgres）   Blob 磁盘
```

**核心原则**：

- 客户端仍然本地优先，云端只是可选的同步与社区层。
- 图片内容以 SHA-256 为唯一标识，本地、LAN、云端三套通道共用同一套去重逻辑。
- LAN 互传保留，作为校园网隔离、无公网或服务器不可用时的回退。

## 5. 技术选型

| 层 | 选择 | 理由 |
| --- | --- | --- |
| 客户端 | 现有 Electron + Capacitor + React + Zustand + IndexedDB | 不重写，复用现有业务与 UI |
| 服务端 | Node.js + TypeScript + Fastify | 与客户端同语言，类型可共享；轻量 |
| 数据库 | SQLite（Node 24 内置 `node:sqlite`） | 本地没有 Docker/Postgres 也能直接跑；课设数据量足够，部署单机即可。需要多实例或复杂查询时再迁 Postgres |
| 文件存储 | 服务器本地磁盘 | 课设不需要对象存储；目录可后换 MinIO |
| 鉴权 | HMAC-SHA256 自签 JWT | 无第三方依赖，移动端易接；后续可加 refresh 轮换 |
| 密码 | `scrypt` 加盐哈希 | Node 内置，不引原生依赖，不存明文 |
| 校验 | zod | 请求体校验，避免手写分支 |
| 部署 | Docker Compose + Nginx + Certbot | 一台服务器可维护 |
| 管理 | 简单 admin 角色 + 隐藏内容接口 | 够演示审核 |

## 6. 数据库设计

按用户隔离数据；所有表带 `user_id`。以下是课程项目的精简版，语义与当前 `server/` 的 SQLite 实现一致（SQLite 中数组存 JSON 文本，时间存毫秒整数）。

```sql
-- 账号
users (
  id uuid primary key,
  username text unique not null,
  password_hash text not null,
  display_name text not null,
  role text not null default 'user', -- user | admin
  created_at timestamptz not null
)

devices (
  id uuid primary key,
  user_id uuid not null,
  name text not null,        -- 例如 "Windows 桌面端" / "Pixel 9"
  platform text not null,    -- desktop | android
  last_seen_at timestamptz,
  created_at timestamptz
)

-- 每个用户一个全局修订号，每次写入 +1
user_state (
  user_id uuid primary key,
  revision bigint not null default 0
)

-- 文件按 hash 去重；同一用户同一 hash 只存一份
blobs (
  user_id uuid not null,
  hash text not null,        -- SHA-256
  size bigint not null,
  path text not null,        -- /data/blobs/<user_id>/<hash>
  created_at timestamptz,
  primary key (user_id, hash)
)

assets (
  id uuid primary key,
  user_id uuid not null,
  hash text not null,
  name text not null,
  type text not null,        -- static | animated
  format text not null,      -- png/jpg/gif/webp
  width int, height int, bytes bigint,
  favorite boolean default false,
  tags text[] default '{}',
  note text default '',
  collection_ids uuid[] default '{}',
  updated_at bigint,         -- 客户端修改时间，用于 LAN 兼容与冲突提示
  deleted_at timestamptz,    -- 墓碑
  rev bigint not null,       -- 最后变更时的用户修订号
  unique (user_id, hash)
)

collections (
  id uuid primary key,
  user_id uuid not null,
  name text not null,
  created_at bigint,
  updated_at bigint,
  deleted_at timestamptz,
  rev bigint not null
)

-- 社区
posts (
  id uuid primary key,
  user_id uuid not null,
  title text not null,
  description text default '',
  tags text[] default '{}',
  status text default 'published', -- published | hidden
  created_at timestamptz,
  updated_at timestamptz,
  like_count int default 0,
  favorite_count int default 0
)

post_items (
  id uuid primary key,
  post_id uuid not null,
  position int not null,
  name text not null,
  format text not null,
  width int, height int,
  blob_path text not null     -- 发布时复制的快照文件，避免用户后续删除影响帖子
)

post_likes (post_id uuid, user_id uuid, created_at timestamptz, primary key (post_id, user_id))
post_favorites (post_id uuid, user_id uuid, created_at timestamptz, primary key (post_id, user_id))
comments (
  id uuid primary key,
  post_id uuid not null,
  user_id uuid not null,
  content text not null,
  status text default 'visible',
  created_at timestamptz
)
```

**关键决策**：

- 资产资料整行存储，`collection_ids` 直接用 uuid 数组。这样“资产 + 合集加入”一次写入、一次拉取，和客户端现有 `Asset.collectionIds` 对齐，避免维护多张关系表。
- 墓碑只标记 `deleted_at`，不立刻删 blob；当没有活跃资产与社区帖子引用时再清理。课设可以先不清理。
- 发布社区时把图片复制到 `posts/<post_id>/`，不让帖子依赖用户私有库的文件生命周期。
- 课设数据量小，blob 只按用户去重，不做全站跨用户去重，权限更简单。

## 7. 同步协议

### 7.1 与现有 LAN 的复用关系

| 现有实现 | 云端复用方式 |
| --- | --- |
| `createManifest()` | 云端 `GET /sync/manifest` 返回同一结构，增加 `rev` 与墓碑 |
| `createBackup(onlyHashes)` | 发布/导出时仍用子集 zip |
| `applyMetadataPatch()` | 云端拉取资料后复用 |
| `restoreBackup()` | 社区导入直接下载兼容备份格式的 zip |
| `library.ts` 差异计算 | 抽到 `lib/sync.ts`，LAN 与云端共用 |

### 7.2 修订号模型

- 每个用户维护一个 `revision`；任何资产/合集写入都把它 +1 并写到该行的 `rev`。
- 客户端本地保存 `lastSyncRev`。
- 拉取：`GET /sync/manifest?since=<lastSyncRev>` 只返回 `rev > since` 的行（含墓碑）。
- 推送：先上传缺失 blob，再提交资料。服务端校验请求、写入、分配新 `rev`。
- 这样不依赖设备时钟；`updated_at` 只保留作 LAN 兼容和冲突提示。

实现备注：客户端按服务器 + 账号保存 `lastSyncRev`，正常同步只拉 `rev > lastSyncRev` 的资产与墓碑；合集列表始终全量返回（很小，且需要跨设备 id 映射）。清单额外返回全量 active hash 索引，用于判断本地哪些资产需要上传，避免把已在云端的资产重复上传。本地库完全为空或服务端 revision 小于本地记录（例如服务器换库）时自动回退 `since=0` 全量。墓碑通过 `POST /api/sync/delete` 提交，资料通过 `POST /api/sync/metadata`。同步有下载失败时不推进 `lastSyncRev`，下次继续补。

### 7.3 一次同步的完整流程

```text
1. 客户端读本地 lastSyncRev
2. GET /sync/manifest?since=lastSyncRev
3. 对每个远端资产：
   - 本地没有该 hash -> 加入待下载
   - 本地有但 rev 不同 -> 比较资料，远端新则应用
   - 远端 deleted_at 非空 -> 本地移入回收站（墓碑）
4. 对待上传：
   - 本地有、远端没有的 hash -> 上传 blob
   - 本地资料更新更晚 -> 提交 metadata
   - 本地删除 -> 提交墓碑
5. 合并完成后更新 lastSyncRev
```

首次登录同步等价于 `since=0` 的全量拉取 + 本地缺失上传。

### 7.4 冲突策略

已实现冲突副本：

- 同一资产两端都改：服务端按 `updatedAt` 保留较新的版本；收到更旧但内容不同的资料时，在返回体里列出 `conflicts`，并带上双方完整资料。
- 客户端在拉取覆盖前，如果本地资料是上次同步后的新修改、却被云端更新覆盖，会把本地版本存入 IndexedDB `conflicts`；服务端返回的冲突也会保存成副本。
- 「我的」页展示“云端版本 / 我的版本”，可以保留云端，或恢复我的版本（刷新 `updatedAt` 后立即重新同步）。
- 冲突副本只保存资料，不复制图片文件；LAN 互传也已接入：两端同时修改且内容不同时，较旧的一版存入 `conflicts`，「我的」页可改用对方版本或用我的版本。

这比纯客户端时钟 LWW 稳，因为服务端有唯一修订号；也不引入 CRDT。

### 7.5 错误与上限

- 统一返回 `{ ok: false, error: '...' }`，HTTP 状态码语义化。
- 单张图片上传上限 50MB；一次 metadata 请求上限 8MB。
- blob 上传必须带 `X-Blob-Hash`，服务端重新计算 SHA-256 校验，防止文件名欺骗。
- 所有接口要求 `Authorization: Bearer <token>`，只有登录与注册例外。

## 8. API 设计

### 8.1 账号

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| POST | `/api/auth/register` | 用户名 + 密码注册 |
| POST | `/api/auth/login` | 登录，返回 access/refresh token |
| POST | `/api/auth/refresh` | 刷新 token |
| GET | `/api/me` | 当前用户与设备信息 |
| POST | `/api/devices` | 登记设备名与平台 |

### 8.2 同步

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| GET | `/api/sync/manifest?since=` | 拉取修订号之后的资产、合集与墓碑 |
| PUT | `/api/sync/blobs/:hash` | 上传原图，服务端校验 hash |
| HEAD | `/api/sync/blobs/:hash` | 检查 blob 是否已存在 |
| GET | `/api/sync/blobs/:hash` | 下载原图 |
| POST | `/api/sync/metadata` | 提交资产/合集资料变更 |
| POST | `/api/sync/delete` | 提交墓碑（资产），服务端标记删除并递增修订号 |

### 8.3 社区

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| POST | `/api/posts` | 从自己的资产/合集发布快照 |
| GET | `/api/feed?cursor=&q=&tag=` | 信息流，游标分页，标题/描述/标签搜索 |
| GET | `/api/posts/:id` | 帖子详情与图片列表 |
| GET | `/api/posts/:id/package` | 返回兼容 HappyEmoji 备份格式的 zip，客户端直接导入 |
| POST | `/api/posts/:id/like` | 点赞/取消 |
| POST | `/api/posts/:id/favorite` | 收藏/取消 |
| GET | `/api/posts/:id/comments` | 评论列表 |
| POST | `/api/posts/:id/comments` | 发评论 |
| GET | `/api/my/posts` | 我的发布 |
| DELETE | `/api/posts/:id` | 删除自己的帖子 |
| PUT | `/api/posts/:id/cover` | 上传帖子封面缩略图（WebP） |
| POST | `/api/posts/:id/report` | 举报帖子 |
| POST | `/api/comments/:id/report` | 举报评论 |
| GET | `/share/:id/comments` | 公开分享页评论列表（无需登录） |
| POST | `/share/:id/comments` | 公开分享页发表评论（匿名昵称 + 限流） |

### 8.4 管理

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| GET | `/api/admin/posts?status=` | 查看全部/公开/待审/已隐藏内容 |
| POST | `/api/admin/posts/:id/status` | 通过审核、隐藏或恢复 |
| DELETE | `/api/admin/comments/:id` | 删除评论 |
| GET | `/api/admin/reports?status=` | 举报队列（帖子/评论） |
| POST | `/api/admin/reports/:id/resolve` | 忽略举报或隐藏被举报内容 |
| GET | `/api/admin/settings` | 读取社区设置（新帖先审后发） |
| POST | `/api/admin/settings` | 切换新帖先审后发 |
| GET | `/api/admin/stats` | 用户数、资产数、帖子数、评论数、举报数与存储量 |

## 9. 社区功能设计

### 9.1 发布

1. 用户在客户端选择若干资产或一个合集。
2. 客户端生成快照 manifest；服务端复制对应 blob 到帖子目录。
3. 帖子保存标题、描述、标签与作者。
4. 发布是显式动作，未发布内容永远不进社区。

### 9.2 浏览与导入

- Feed 支持“最新 / 热门”，热门按点赞 + 收藏 + 评论 + 导入次数加权排序，并使用 offset 分页，不再只取前 12 条；课设不做复杂推荐。
- 搜索先做 `ILIKE` 标题/描述/标签；数据量小，不需要 Elasticsearch。
- 帖子详情记录浏览数与导入数：浏览按登录用户去重、作者本人不计；导入按导入包下载次数计、作者本人不计。
- 封面：发布后客户端自动上传 WebP 缩略图作为 Feed 封面；旧帖子没有封面时回退到第一张原图。
- 图片缓存：帖子图片、封面和公开分享图都带缓存头；设置 `CDN_BASE_URL` 后分享页图片直接指向 CDN 前缀，便于接对象存储/CDN。
- 导入接口生成 zip：
  - `manifest.json`
  - `images/<id>.<format>`
  - `thumbs/<id>.webp`
- 客户端下载后直接调用现有 `restoreBackup`，hash 去重自动生效。

### 9.3 互动与审核

- 点赞、收藏、评论各一张表，计数可在查询时聚合，课设不必做缓存。
- 举报：帖子和评论都可举报，同一用户对同一目标重复举报会刷新原举报；管理员在「管理 → 举报」里忽略或直接隐藏内容。
- 待审：管理员可开启“新帖先审后发”。开启后新帖为 `pending`，作者可见，公开 Feed 与分享页不可见；管理员通过后转 `published`，拒绝则转 `hidden`。默认关闭，保持发布即公开。
- 分享页评论：未登录访客可用昵称评论，服务端按 IP 限流；评论同步出现在 App 详情里，管理员可删除。
- 管理员可隐藏帖子或评论；用户只能删自己的帖子。
- 版权与隐私通过“只发布自己制作/有权分享的内容”提示 + 管理后台兜底。

## 10. 客户端改造

### 10.1 代码结构

| 新增/调整 | 内容 |
| --- | --- |
| `src/renderer/src/lib/cloud.ts` | 云 API 客户端、token/会话存储、服务器地址与设备 id |
| `src/renderer/src/lib/sync.ts` | 同步公共逻辑：时间戳、资料差异、冲突元数据、云端上传差异计算 |
| `src/renderer/src/lib/cloudSync.ts` | 云同步：增量拉清单、下载缺失图片、上传新增、资料与墓碑合并 |
| `src/renderer/src/lib/library.ts` | 增加 `cloudLogin/cloudRegister/cloudLogout/cloudSyncNow`，复用 `applyMetadataPatch` |
| `src/renderer/src/components/ProfilePage.tsx` | 「我的」个人页：账号、云端同步、图库概览与设备信息 |
| `src/renderer/src/components/SettingsPanel.tsx` | 只保留应用偏好；账号入口已迁到「我的」 |
| `src/renderer/src/platform/` | 云端同步不依赖平台，直接走 `fetch`；LAN 继续现有适配器 |

说明：LAN 的差异计算尚未抽成公共 `lib/sync.ts`；云端复用了资料合并与墓碑函数，图片差异逻辑与 LAN 保持同样的 hash / `updatedAt` / `deletedAt` 规则。

### 10.2 账号与同步 UI

- 独立「我的」页：侧边栏（桌面）与底部导航（手机）都有入口，设置面板不再放账号。
- 登录/注册、当前账号、退出登录；图库概览显示本地表情、合集、回收站与云端状态。
- 「立即同步」与上次同步时间；自动同步开关（启动/回前台静默检查，最多每 5 分钟）。
- 同步失败时明确提示网络、token 失效或服务器错误，错误信息保留在同步卡片。
- 有资料冲突时在「我的」页显示冲突副本，对比“云端版本 / 我的版本”，可保留云端或恢复我的版本。
- Android 与桌面共用；token 先存 `localStorage`（课设够用），生产环境应换安全存储。
- 手机连接本地后端时，USB 调试下先 `adb reverse tcp:8787 tcp:8787`，服务器地址填 `127.0.0.1:8787`；同一 Wi-Fi 则填电脑局域网 IP。

### 10.3 与 LAN 的关系

- 登录后默认用云端；未登录或云端不可用时，保留「手机互传」的 USB/局域网入口。
- 两者共用同一套资料合并、墓碑、时间戳、冲突元数据与上传差异计算（`lib/sync.ts`）；图片传输流程仍分别编排。
- 不在同一次操作里同时跑两套同步，避免重复写。

## 11. 服务端部署

### 11.1 目录与容器

```text
/server
  docker-compose.yml
  nginx.conf
  api/
  data/
    blobs/
    post-blobs/
```

```yaml
services:
  nginx:      # 443 入口，反代 api
  api:        # Fastify + SQLite，挂载 data 卷
```

- 数据卷：`data/`（内含 `happyemoji.db` 与 `blobs/`）。
- HTTPS 用 Certbot；若暂无域名，课设演示也可用内网或自签名，但正式演示建议域名。
- 环境变量：`PORT`、`DATA_DIR`、`JWT_SECRET`、`MAX_BLOB_BYTES`。
- 备份：停服后复制 SQLite 文件，或使用 `sqlite3 .backup`；blob 目录一起打包。至少答辩前手工备一份。
- 本地开发不需要 Docker/Postgres：`server/` 直接 `npm run dev`，数据落在 `server/data/`；ECS 恢复后把同一目录部署到服务器即可。

### 11.2 资源评估

- 2 核 2G 的单台云服务器足够：Fastify + SQLite + Nginx，不跑 Redis、不跑 MinIO、不跑 Postgres。
- 图片直接落盘，Nginx 负责下载；API 只做鉴权与签名 URL 时可后加。
- 课设不考虑并发与带宽，但仍保留上传大小限制与基础限流，避免误操作打满磁盘。

## 12. 安全、隐私与风险

| 风险 | 处理 |
| --- | --- |
| 密码泄露 | scrypt 加盐哈希；登录限流；不返回密码字段 |
| token 泄露 | token 7 天有效，支持刷新；后续可做退出失效 |
| 越权访问他人资产 | 所有查询强制 `user_id = 当前用户` |
| 伪造 blob | 服务端重算 SHA-256 校验 |
| 恶意大文件 | 单文件 50MB、JSON 请求 12MB、磁盘配额监控 |
| 社区内容风险 | 发布显式确认、管理后台隐藏、删除自己的帖子 |
| 时钟漂移 | 云端用服务端修订号拉取增量，资产时间戳只做删除/恢复比较 |
| 删除不同步 | 客户端与云端都已带墓碑；LAN 删除/恢复也已同步 |
| 数据丢失 | 数据库 + blob 定期备份；答辩前手工快照 |
| Android 明文流量 | 云端全部 HTTPS；仅 LAN 保留 `usesCleartextTraffic` |

## 13. 分期计划与验收

### 阶段 A：客户端收尾

- release 签名、安装包、README/使用说明。
- 验收：Windows 与 Android 都能安装启动。

### 阶段 B：服务端最小闭环 `已完成（本地）`

- 注册/登录、blob 上传下载、manifest 拉取、metadata 提交、墓碑；SQLite 本地运行，不依赖云服务器。
- 验收：`server/scripts/smoke.mjs` 完成“注册 → 上传一张图 → 提交资料 → 拉清单 → 冲突 → 下载 → 删除 → 恢复 → 社区发布/互动/导入包 → 鉴权隔离”。
- 后续只剩部署：ECS 恢复后把 `server/` 与 data 目录放到服务器，加 Nginx/HTTPS。

### 阶段 C：客户端接入云同步 `已完成（桌面 + Android 真机）`

- 新增 `lib/cloud.ts` 与 `lib/cloudSync.ts`，侧边栏/底部导航「我的」个人页支持注册/登录/退出/立即同步/自动同步开关，设置面板只保留应用偏好。
- 验收：已用桌面端端到端跑通“写入 → 注册 → 上传 → 清空本地 → 下载 → 删除墓碑 → 墓碑拉回”；失败时提示网络、token 或服务器错误。
- Android 真机用 `adb reverse` 连本地后端，注册、上传、自动同步与退出均通过。
- 额外：token 剩余不足 48 小时主动刷新；资料冲突保存成两版副本，可在「我的」恢复或保留云端。
- 原计划的 `lib/sync.ts` 公共抽取已完成（时间戳、资料比较、冲突元数据与上传差异）；图片传输流程仍分别编排。

### 阶段 D：社区 `已完成（最小闭环，本地）`

- 发布合集快照或单张/多选图片、Feed、搜索、最新/热门/我的收藏/我的发布、详情、点赞、收藏、评论、删除自己的帖子、导入兼容备份格式的 zip。
- 管理：`users.role` 区分普通用户与管理员；空库第一个注册用户自动为管理员，`ADMIN_USERNAMES` 可指定管理员。管理员有「管理」页签，可编辑任意帖子、隐藏/恢复、删除帖子与评论；作者可编辑/删除自己的帖子。
- 分享：详情栏复制 `${服务器}/share/<帖子ID>`，公开 HTML 分享页无需登录，隐藏后失效（404）。
- 验收：桌面端发布单张 → 详情 → 点赞/收藏/评论 → 切换热门/我的发布 → 清空本地库 → 导入为未分类图片；Android 端 Feed 与封面加载通过；管理员隐藏后公开 Feed 与分享页不可见，恢复后重新出现。
- 导入规则：多图帖子按标题建成合集；单图帖子导入为未分类图片，避免凭空多出一个合集。
- 统计：帖子详情记录浏览数与导入数，Feed 卡片与详情展示；热门按点赞/收藏/评论/导入加权并支持分页。
- 审核：帖子与评论可举报，管理员「举报」页签可忽略或隐藏内容；可开启“新帖先审后发”，默认关闭。
- 分享页评论：未登录访客可用昵称评论，服务端按 IP 限流，评论同步进 App 详情。
- 图片加速：发布时上传 WebP 封面缩略图，帖子/封面/分享图带缓存头，可选 `CDN_BASE_URL` 接 CDN。
- 我的收藏：`GET /api/my/favorites` 按收藏时间倒序返回公开帖子，社区新增「我的收藏」页签，取消收藏立即移除。
- 评论回复：`comments.parent_id` 记录回复关系，接口返回 `parentId`/`replyToName`，App 内以「回复 @某人」加一层缩进展示；管理员删除或隐藏父评论会级联处理回复并同步评论数。
- 标签逛同类：Feed 卡片与详情标签可点击筛选，新增 `/api/tags/popular` 与热门标签条，点标签统一回到「最新」。
- 未做：举报申诉与通知、审核日志。

### 阶段 E：额外项

- 桌面端 OCR（已完成）：本地 chi_sim+eng 离线识别，结果写入搜索并支持候选标签；Android 待接入。
- 桌面托盘（已完成）：关闭窗口隐藏到托盘，保留热键、剪贴板监听、互传与自动同步；托盘菜单可查看互传/同步状态、立即同步、开机自启与退出。
- 像素工坊（已完成，桌面端）：详情页打开内置 PixelsImage，静态表情可像素化、逐格手绘并保存为新表情；支持 `.pixproj` 像素草稿恢复与多选批量像素化；主题色跟随 HappyEmoji，Android 不开放入口。
- 新建空白表情（已完成）：尺寸可选 240/512/1024 或自定义 16–2048 px，背景支持透明/白色/自定义色；生成 PNG 入库后直接进入编辑器，可继续使用全部现有编辑与像素功能。
- 制作动图（已完成）：多选图库图片后按顺序合成 GIF，可调整帧顺序、每帧时长、画布尺寸与背景；生成后作为普通动图资产，可继续使用逐帧编辑与像素工坊。
- 制作套图（已完成）：多选底图后按行输入多条文案，批量套用同一种文字样式生成一组带字表情；复用编辑器文字模板与渲染，结果作为普通静图资产。
- 视频转 GIF（已完成）：选择或拖入 MP4/WebM/MOV，Android Motion Photo JPEG 自动切出内嵌视频；可调截取区间、FPS、输出尺寸与底色，抽帧后合成 GIF 入库；受 Chromium 解码限制，Apple Live Photo 需直接选 `.mov`。
- 自定义笔刷与图片贴纸（已完成）：画笔页可导入 PNG/WebP 笔尖，自由画笔按路径盖章，并可保存多套笔刷预设；贴纸页可从文件或图库导入图片贴纸，按原图比例缩放，保存的贴纸下次直接复用。
- 替换式导入与自动备份（已完成）：导入备份可选合并或替换，替换前二次确认并校验备份图片完整性；桌面端每 24 小时最多自动备份一次到默认保存位置下的「HappyEmoji 自动备份」，可保留 3/5/10 份并立即手动备份。
- 动图帧节奏曲线（已完成）：提供匀速、慢起快收、快起慢收、两头慢、中间慢五种预设和强度滑杆，另有「自由」模式可拖动 5 个控制点；可作用于全部帧或多选帧，按权重重分配总时长并实时预览折线，应用后进入撤销/重做。
- 搜索语法（已完成）：支持 `tag:猫`、`fav:`、`gif:`、`size:>500k`、`before:2026-01` 等前缀，在分词阶段解析并与文本搜索、拼音、收藏/合集/标签筛选叠加；解析失败自动落回普通搜索。
- 表情包体检（已完成）：扫描不是 1:1、超 500KB、GIF 超 3 秒、最长边超 240px、无标签、最长边超 1024px，逐项复用批量转换或批量加标签修复；GIF 可截到 3 秒。
- 描边与裁透明边（已完成）：基于 alpha 膨胀生成白/黑/彩描边，自动裁掉透明边距；批处理与编辑器导出都能用，动图共用裁剪框避免抖动。
- 拼图 / 九宫格（已完成）：多选图片拼 2×2–5×5 方形网格或 1 列竖排长图（最多 12 张），cover 裁切，可调间隔、圆角与底色，支持拖拽或列表重排，输出 720/1080/1440 宽 PNG。
- 回收站容量上限（已完成）：在保留期之外新增关闭/200MB/500MB/1GB 上限，超过时从最早删除的开始永久清理，设置行显示当前回收站张数与占用。
- 使用记录（已完成）：复制/保存/分享成功后累加次数并记录最近使用时间，详情展示，排序新增「最常用」；只存本机。
- 相似图与以图搜图（已完成）：本地 dHash 感知哈希，详情相似推荐、以图搜图、相似图整理；不上传、不引模型。
- 分享链接与发布统计（已完成）。
- 未做：二维码导入、AI 自动标签。

## 15. 现有代码复用清单

| 现有文件 | 复用点 |
| --- | --- |
| `src/renderer/src/lib/backup.ts` | `createManifest`、`createBackup(onlyHashes)`、`applyMetadataPatch`、`restoreBackup` |
| `src/renderer/src/lib/library.ts` | `sendLibraryToLan` / `receiveLibraryFromLan` 的差异逻辑抽到 sync 核心 |
| `src/main/lan.ts` | LAN 服务保留，作为离线通道 |
| `src/renderer/src/lib/db.ts` | 本地资产、blob、合集、草稿存储 |
| `src/renderer/src/platform/` | 平台能力抽象；云端走 `fetch`，不新增平台分支 |
| `src/renderer/src/lib/prefs.ts` | 账号、同步开关、上次同步修订号的本地持久化 |

## 16. 待定问题

| 问题 | 当前默认 |
| --- | --- |
| 登录方式 | 用户名 + 密码；不做邮箱验证与第三方登录 |
| 域名与 HTTPS | 建议准备一个域名；没有则演示用内网/自签名 |
| 社区审核 | 发布即公开 + 管理后台隐藏；不做先审后发 |
| 社区审核 | 默认发布即公开 + 管理后台隐藏；管理员可开启“新帖先审后发” |
| 举报处理 | 管理员可忽略或隐藏被举报的帖子/评论；不做申诉、通知与审核日志 |
| 分享页评论 | 未登录可用昵称评论，服务端按 IP 限流；不做登录墙 |
| 社区图片 | 默认同源直出 + 缓存头；发布时上传 WebP 封面；设置 `CDN_BASE_URL` 可切 CDN |
| 冲突处理 | 云端与 LAN 都保留较新版本；被覆盖的一版存入客户端 `conflicts`，可在「我的」改用对方版本或用我的版本 |
| 增量同步 | 客户端保存 `lastSyncRev`，只拉变更资产与墓碑；清单带全量 hash 索引用于上传去重；空白库或服务端换库自动全量 |
| 删除同步 | 云端与 LAN 都用墓碑同步删除/恢复 |
| 存储配额 | 课设不限制，单文件 50MB 上限 |
| 图片去重范围 | 按用户去重，不做全站去重 |
| 自动同步时机 | 启动、回到前台、手动；不做后台常驻轮询 |
| Android token 存储 | 课设用 `localStorage`；生产换安全存储 |
| 社区导入格式 | 直接复用现有备份 zip，客户端零改动接入 |
