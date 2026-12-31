import { DatabaseSync } from 'node:sqlite'
import { config } from './config.js'

export type UserRow = {
  id: string
  username: string
  password_hash: string
  display_name: string
  role: string
  created_at: number
  token_version: number
  avatar: string
  bio: string
  disabled: number
  quota_bytes: number
  official: number
}

export type DeviceRow = {
  id: string
  user_id: string
  name: string
  platform: string
  last_seen_at: number | null
  created_at: number
  revoked: number
}

export type NotificationRow = {
  id: string
  user_id: string
  type: string
  actor_id: string
  actor_name: string
  post_id: string
  comment_id: string
  text: string
  read: number
  created_at: number
}

export type AdminLogRow = {
  id: string
  admin_id: string
  admin_name: string
  action: string
  target_type: string
  target_id: string
  detail: string
  created_at: number
}

export type SyncLogRow = {
  id: string
  user_id: string
  uploaded: number
  downloaded: number
  updated: number
  deleted: number
  conflicts: number
  failed: number
  duration_ms: number
  device_name: string
  created_at: number
}

export type AssetRow = {
  id: string
  user_id: string
  hash: string
  name: string
  type: string
  format: string
  width: number
  height: number
  bytes: number
  favorite: number
  tags: string
  note: string
  ocr_text: string
  collection_ids: string
  manual_order: number | null
  created_at: number
  updated_at: number
  deleted_at: number | null
  rev: number
}

export type CollectionRow = {
  id: string
  user_id: string
  name: string
  parent_id: string
  created_at: number
  rev: number
}

export type TombstoneRow = {
  user_id: string
  hash: string
  deleted_at: number
  rev: number
}

export type PostRow = {
  id: string
  user_id: string
  title: string
  description: string
  tags: string
  status: string
  created_at: number
  updated_at: number
  like_count: number
  favorite_count: number
  comment_count: number
  view_count: number
  import_count: number
  series: string
  pinned: number
  pinned_at: number | null
  scheduled_at: number | null
}

export type PostItemRow = {
  id: string
  post_id: string
  position: number
  name: string
  type: string
  format: string
  width: number
  height: number
  hash: string
  blob_path: string
  created_at: number
}

export type CommentRow = {
  id: string
  post_id: string
  user_id: string
  author_name: string
  content: string
  status: string
  parent_id: string | null
  created_at: number
}

export type ReportRow = {
  id: string
  target_type: string
  target_id: string
  reporter_id: string
  reason: string
  detail: string
  status: string
  created_at: number
  resolved_at: number | null
  resolved_by: string | null
}

export const db = new DatabaseSync(config.dbPath)

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA busy_timeout = 5000;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    created_at INTEGER NOT NULL,
    token_version INTEGER NOT NULL DEFAULT 0,
    avatar TEXT NOT NULL DEFAULT '',
    bio TEXT NOT NULL DEFAULT '',
    disabled INTEGER NOT NULL DEFAULT 0,
    official INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    platform TEXT NOT NULL,
    last_seen_at INTEGER,
    created_at INTEGER NOT NULL,
    revoked INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS user_state (
    user_id TEXT PRIMARY KEY,
    revision INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS blobs (
    user_id TEXT NOT NULL,
    hash TEXT NOT NULL,
    size INTEGER NOT NULL,
    path TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, hash)
  );

  CREATE TABLE IF NOT EXISTS assets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    hash TEXT NOT NULL,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    format TEXT NOT NULL,
    width INTEGER NOT NULL DEFAULT 0,
    height INTEGER NOT NULL DEFAULT 0,
    bytes INTEGER NOT NULL DEFAULT 0,
    favorite INTEGER NOT NULL DEFAULT 0,
    tags TEXT NOT NULL DEFAULT '[]',
    note TEXT NOT NULL DEFAULT '',
    ocr_text TEXT NOT NULL DEFAULT '',
    collection_ids TEXT NOT NULL DEFAULT '[]',
    manual_order REAL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER,
    rev INTEGER NOT NULL,
    UNIQUE (user_id, hash)
  );

  CREATE INDEX IF NOT EXISTS assets_by_rev ON assets (user_id, rev);
  CREATE INDEX IF NOT EXISTS assets_by_hash ON assets (user_id, hash);
  CREATE INDEX IF NOT EXISTS assets_by_library ON assets (user_id, deleted_at, created_at);

  CREATE TABLE IF NOT EXISTS collections (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    parent_id TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    rev INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS collections_by_rev ON collections (user_id, rev);

  CREATE TABLE IF NOT EXISTS tombstones (
    user_id TEXT NOT NULL,
    hash TEXT NOT NULL,
    deleted_at INTEGER NOT NULL,
    rev INTEGER NOT NULL,
    PRIMARY KEY (user_id, hash)
  );

  CREATE INDEX IF NOT EXISTS tombstones_by_rev ON tombstones (user_id, rev);

  CREATE TABLE IF NOT EXISTS posts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'published',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    like_count INTEGER NOT NULL DEFAULT 0,
    favorite_count INTEGER NOT NULL DEFAULT 0,
    comment_count INTEGER NOT NULL DEFAULT 0,
    view_count INTEGER NOT NULL DEFAULT 0,
    import_count INTEGER NOT NULL DEFAULT 0,
    series TEXT NOT NULL DEFAULT '',
    pinned INTEGER NOT NULL DEFAULT 0,
    pinned_at INTEGER,
    scheduled_at INTEGER
  );

  CREATE INDEX IF NOT EXISTS posts_by_feed ON posts (status, created_at);
  CREATE INDEX IF NOT EXISTS posts_by_user ON posts (user_id, created_at);
  CREATE INDEX IF NOT EXISTS posts_by_user_status ON posts (user_id, status, created_at);

  CREATE TABLE IF NOT EXISTS post_views (
    post_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (post_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS post_items (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL,
    position INTEGER NOT NULL,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    format TEXT NOT NULL,
    width INTEGER NOT NULL DEFAULT 0,
    height INTEGER NOT NULL DEFAULT 0,
    hash TEXT NOT NULL,
    blob_path TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS post_items_by_post ON post_items (post_id, position);

  CREATE TABLE IF NOT EXISTS post_likes (
    post_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (post_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS post_favorites (
    post_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (post_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS comments (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    author_name TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'visible',
    parent_id TEXT,
    created_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS comments_by_post ON comments (post_id, created_at);
  CREATE INDEX IF NOT EXISTS comments_by_post_status ON comments (post_id, status, created_at);
  CREATE INDEX IF NOT EXISTS comments_by_parent ON comments (parent_id);

  CREATE TABLE IF NOT EXISTS comment_likes (
    comment_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (comment_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS appeals (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    created_at INTEGER NOT NULL,
    resolved_at INTEGER,
    resolved_by TEXT
  );

  CREATE INDEX IF NOT EXISTS appeals_by_status ON appeals (status, created_at);

  CREATE TABLE IF NOT EXISTS reports (
    id TEXT PRIMARY KEY,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    reporter_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open',
    created_at INTEGER NOT NULL,
    resolved_at INTEGER,
    resolved_by TEXT,
    UNIQUE (target_type, target_id, reporter_id)
  );

  CREATE INDEX IF NOT EXISTS reports_by_status ON reports (status, created_at);

  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    type TEXT NOT NULL,
    actor_id TEXT NOT NULL DEFAULT '',
    actor_name TEXT NOT NULL DEFAULT '',
    post_id TEXT NOT NULL DEFAULT '',
    comment_id TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL DEFAULT '',
    read INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS notifications_by_user ON notifications (user_id, created_at);
  CREATE INDEX IF NOT EXISTS notifications_by_unread ON notifications (user_id, read, created_at);

  CREATE TABLE IF NOT EXISTS admin_logs (
    id TEXT PRIMARY KEY,
    admin_id TEXT NOT NULL,
    admin_name TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL,
    target_type TEXT NOT NULL DEFAULT '',
    target_id TEXT NOT NULL DEFAULT '',
    detail TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS admin_logs_by_time ON admin_logs (created_at);

  CREATE TABLE IF NOT EXISTS sync_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    uploaded INTEGER NOT NULL DEFAULT 0,
    downloaded INTEGER NOT NULL DEFAULT 0,
    updated INTEGER NOT NULL DEFAULT 0,
    deleted INTEGER NOT NULL DEFAULT 0,
    conflicts INTEGER NOT NULL DEFAULT 0,
    failed INTEGER NOT NULL DEFAULT 0,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    device_name TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS sync_logs_by_user ON sync_logs (user_id, created_at);
`)

const assetColumns = db.prepare('PRAGMA table_info(assets)').all() as { name: string }[]
if (!assetColumns.some((column) => column.name === 'ocr_text')) {
  db.exec("ALTER TABLE assets ADD COLUMN ocr_text TEXT NOT NULL DEFAULT ''")
}
if (!assetColumns.some((column) => column.name === 'manual_order')) {
  db.exec('ALTER TABLE assets ADD COLUMN manual_order REAL')
}

const collectionColumns = db.prepare('PRAGMA table_info(collections)').all() as {
  name: string
}[]
if (!collectionColumns.some((column) => column.name === 'parent_id')) {
  db.exec("ALTER TABLE collections ADD COLUMN parent_id TEXT NOT NULL DEFAULT ''")
}

const postColumns = db.prepare('PRAGMA table_info(posts)').all() as { name: string }[]
if (!postColumns.some((column) => column.name === 'view_count')) {
  db.exec('ALTER TABLE posts ADD COLUMN view_count INTEGER NOT NULL DEFAULT 0')
}
if (!postColumns.some((column) => column.name === 'import_count')) {
  db.exec('ALTER TABLE posts ADD COLUMN import_count INTEGER NOT NULL DEFAULT 0')
}
if (!postColumns.some((column) => column.name === 'series')) {
  db.exec("ALTER TABLE posts ADD COLUMN series TEXT NOT NULL DEFAULT ''")
}
if (!postColumns.some((column) => column.name === 'pinned')) {
  db.exec('ALTER TABLE posts ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0')
}
if (!postColumns.some((column) => column.name === 'pinned_at')) {
  db.exec('ALTER TABLE posts ADD COLUMN pinned_at INTEGER')
}
if (!postColumns.some((column) => column.name === 'scheduled_at')) {
  db.exec('ALTER TABLE posts ADD COLUMN scheduled_at INTEGER')
}

const commentColumns = db.prepare('PRAGMA table_info(comments)').all() as { name: string }[]
if (!commentColumns.some((column) => column.name === 'author_name')) {
  db.exec("ALTER TABLE comments ADD COLUMN author_name TEXT NOT NULL DEFAULT ''")
}
if (!commentColumns.some((column) => column.name === 'parent_id')) {
  db.exec('ALTER TABLE comments ADD COLUMN parent_id TEXT')
}

const userColumns = db.prepare('PRAGMA table_info(users)').all() as { name: string }[]
if (!userColumns.some((column) => column.name === 'token_version')) {
  db.exec('ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0')
}
if (!userColumns.some((column) => column.name === 'avatar')) {
  db.exec("ALTER TABLE users ADD COLUMN avatar TEXT NOT NULL DEFAULT ''")
}
if (!userColumns.some((column) => column.name === 'bio')) {
  db.exec("ALTER TABLE users ADD COLUMN bio TEXT NOT NULL DEFAULT ''")
}
if (!userColumns.some((column) => column.name === 'disabled')) {
  db.exec('ALTER TABLE users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0')
}
if (!userColumns.some((column) => column.name === 'quota_bytes')) {
  db.exec('ALTER TABLE users ADD COLUMN quota_bytes INTEGER NOT NULL DEFAULT 0')
}
if (!userColumns.some((column) => column.name === 'official')) {
  db.exec('ALTER TABLE users ADD COLUMN official INTEGER NOT NULL DEFAULT 0')
}

// 热点查询补索引（旧库启动时自动创建）
db.exec(`
  CREATE INDEX IF NOT EXISTS devices_by_user ON devices (user_id, revoked);
  CREATE INDEX IF NOT EXISTS post_likes_by_user ON post_likes (user_id);
  CREATE INDEX IF NOT EXISTS post_favorites_by_user ON post_favorites (user_id, created_at);
  CREATE INDEX IF NOT EXISTS post_views_by_post ON post_views (post_id);
  CREATE INDEX IF NOT EXISTS comment_likes_by_comment ON comment_likes (comment_id);
  CREATE INDEX IF NOT EXISTS comment_likes_by_user ON comment_likes (user_id);
  CREATE TABLE IF NOT EXISTS user_follows (
    follower_id TEXT NOT NULL,
    following_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    group_id TEXT,
    notify_posts INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (follower_id, following_id)
  );
  CREATE INDEX IF NOT EXISTS user_follows_by_following ON user_follows (following_id, created_at);
  CREATE INDEX IF NOT EXISTS user_follows_by_follower ON user_follows (follower_id, created_at);
  CREATE TABLE IF NOT EXISTS follow_groups (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS follow_groups_by_user ON follow_groups (user_id, created_at);
  CREATE TABLE IF NOT EXISTS user_notification_prefs (
    user_id TEXT PRIMARY KEY,
    prefs TEXT NOT NULL DEFAULT '{}',
    updated_at INTEGER NOT NULL
  );
  -- 用户自带 AI API Key（AES-256-GCM 密文，按用户 + 服务商各一份；只存尾号提示用于回显）
  CREATE TABLE IF NOT EXISTS user_ai_keys (
    user_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    key_cipher TEXT NOT NULL,
    key_hint TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, provider)
  );
  -- AI 工坊角色卡（image 为压缩后的 data URL；deleted_at 非空表示删除墓碑，用于多端同步）
  CREATE TABLE IF NOT EXISTS user_ai_cards (
    user_id TEXT NOT NULL,
    id TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    image TEXT NOT NULL DEFAULT '',
    prompt TEXT NOT NULL DEFAULT '',
    seed TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL DEFAULT 0,
    deleted_at INTEGER,
    PRIMARY KEY (user_id, id)
  );
`)

const followColumns = db.prepare('PRAGMA table_info(user_follows)').all() as { name: string }[]
if (!followColumns.some((column) => column.name === 'group_id')) {
  db.exec('ALTER TABLE user_follows ADD COLUMN group_id TEXT')
}
if (!followColumns.some((column) => column.name === 'notify_posts')) {
  db.exec('ALTER TABLE user_follows ADD COLUMN notify_posts INTEGER NOT NULL DEFAULT 1')
}
db.exec(
  'CREATE INDEX IF NOT EXISTS user_follows_by_group ON user_follows (follower_id, group_id)'
)

const deviceColumns = db.prepare('PRAGMA table_info(devices)').all() as { name: string }[]
if (!deviceColumns.some((column) => column.name === 'revoked')) {
  db.exec('ALTER TABLE devices ADD COLUMN revoked INTEGER NOT NULL DEFAULT 0')
}

// 帖子全文索引（FTS5 trigram 子串匹配，触发器自动同步增删改；首次创建时重建旧帖）
const ftsExisted = Boolean(
  db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'posts_fts'").get()
)
db.exec(`
  CREATE VIRTUAL TABLE IF NOT EXISTS posts_fts USING fts5(
    title, description, tags, series,
    content='posts', content_rowid='rowid', tokenize='trigram'
  );
  CREATE TRIGGER IF NOT EXISTS posts_fts_ai AFTER INSERT ON posts BEGIN
    INSERT INTO posts_fts(rowid, title, description, tags, series)
    VALUES (new.rowid, new.title, new.description, new.tags, new.series);
  END;
  CREATE TRIGGER IF NOT EXISTS posts_fts_ad AFTER DELETE ON posts BEGIN
    INSERT INTO posts_fts(posts_fts, rowid, title, description, tags, series)
    VALUES ('delete', old.rowid, old.title, old.description, old.tags, old.series);
  END;
  CREATE TRIGGER IF NOT EXISTS posts_fts_au AFTER UPDATE OF title, description, tags, series ON posts BEGIN
    INSERT INTO posts_fts(posts_fts, rowid, title, description, tags, series)
    VALUES ('delete', old.rowid, old.title, old.description, old.tags, old.series);
    INSERT INTO posts_fts(rowid, title, description, tags, series)
    VALUES (new.rowid, new.title, new.description, new.tags, new.series);
  END;
  CREATE INDEX IF NOT EXISTS posts_by_pinned ON posts (pinned, created_at);
  CREATE INDEX IF NOT EXISTS posts_by_series ON posts (status, series);
  CREATE INDEX IF NOT EXISTS posts_by_scheduled ON posts (status, scheduled_at);
`)
if (!ftsExisted) {
  db.exec("INSERT INTO posts_fts(posts_fts) VALUES('rebuild')")
}

// 梗百科：词条、关联帖子与修订历史；全文索引同样用 FTS5 trigram
db.exec(`
  CREATE TABLE IF NOT EXISTS wiki_entries (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    aliases TEXT NOT NULL DEFAULT '[]',
    definition TEXT NOT NULL,
    origin TEXT NOT NULL DEFAULT '',
    usage_text TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '[]',
    locked INTEGER NOT NULL DEFAULT 0,
    hidden INTEGER NOT NULL DEFAULT 0,
    created_by TEXT NOT NULL,
    updated_by TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS wiki_entries_by_updated ON wiki_entries (hidden, updated_at);
  CREATE INDEX IF NOT EXISTS wiki_entries_by_category ON wiki_entries (hidden, category);

  CREATE TABLE IF NOT EXISTS wiki_entry_posts (
    entry_id TEXT NOT NULL,
    post_id TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (entry_id, post_id)
  );

  CREATE INDEX IF NOT EXISTS wiki_entry_posts_by_post ON wiki_entry_posts (post_id);

  CREATE TABLE IF NOT EXISTS wiki_revisions (
    id TEXT PRIMARY KEY,
    entry_id TEXT NOT NULL,
    editor_id TEXT NOT NULL,
    editor_name TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    snapshot TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS wiki_revisions_by_entry ON wiki_revisions (entry_id, created_at);
`)

const wikiFtsExisted = Boolean(
  db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'wiki_entries_fts'").get()
)
db.exec(`
  CREATE VIRTUAL TABLE IF NOT EXISTS wiki_entries_fts USING fts5(
    name, aliases, definition, origin, usage_text, category, tags,
    content='wiki_entries', content_rowid='rowid', tokenize='trigram'
  );
  CREATE TRIGGER IF NOT EXISTS wiki_entries_fts_ai AFTER INSERT ON wiki_entries BEGIN
    INSERT INTO wiki_entries_fts(rowid, name, aliases, definition, origin, usage_text, category, tags)
    VALUES (new.rowid, new.name, new.aliases, new.definition, new.origin, new.usage_text, new.category, new.tags);
  END;
  CREATE TRIGGER IF NOT EXISTS wiki_entries_fts_ad AFTER DELETE ON wiki_entries BEGIN
    INSERT INTO wiki_entries_fts(wiki_entries_fts, rowid, name, aliases, definition, origin, usage_text, category, tags)
    VALUES ('delete', old.rowid, old.name, old.aliases, old.definition, old.origin, old.usage_text, old.category, old.tags);
  END;
  CREATE TRIGGER IF NOT EXISTS wiki_entries_fts_au AFTER UPDATE OF name, aliases, definition, origin, usage_text, category, tags ON wiki_entries BEGIN
    INSERT INTO wiki_entries_fts(wiki_entries_fts, rowid, name, aliases, definition, origin, usage_text, category, tags)
    VALUES ('delete', old.rowid, old.name, old.aliases, old.definition, old.origin, old.usage_text, old.category, old.tags);
    INSERT INTO wiki_entries_fts(rowid, name, aliases, definition, origin, usage_text, category, tags)
    VALUES (new.rowid, new.name, new.aliases, new.definition, new.origin, new.usage_text, new.category, new.tags);
  END;
`)
if (!wikiFtsExisted) {
  db.exec("INSERT INTO wiki_entries_fts(wiki_entries_fts) VALUES('rebuild')")
}

let txDepth = 0

// 同步事务封装：node:sqlite 是同步 API，嵌套调用直接复用外层事务
export function transaction<T>(fn: () => T): T {
  if (txDepth > 0) return fn()
  db.exec('BEGIN IMMEDIATE')
  txDepth += 1
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (error) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // 事务可能已被 SQLite 自动回滚
    }
    throw error
  } finally {
    txDepth -= 1
  }
}

export function getDeviceById(id: string): DeviceRow | undefined {
  return db.prepare('SELECT * FROM devices WHERE id = ?').get(id) as DeviceRow | undefined
}

export function unrevokeDevice(userId: string, deviceId: string | undefined): void {
  if (!deviceId) return
  db.prepare('UPDATE devices SET revoked = 0, last_seen_at = ? WHERE id = ? AND user_id = ?').run(
    Date.now(),
    deviceId,
    userId
  )
}

export function getRevision(userId: string): number {
  const row = db
    .prepare('SELECT revision FROM user_state WHERE user_id = ?')
    .get(userId) as { revision: number } | undefined
  return Number(row?.revision ?? 0)
}

export function bumpRevision(userId: string): number {
  db.prepare('UPDATE user_state SET revision = revision + 1 WHERE user_id = ?').run(userId)
  return getRevision(userId)
}

export function getUser(userId: string): UserRow | undefined {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined
}

export function getUserByUsername(username: string): UserRow | undefined {
  return db.prepare('SELECT * FROM users WHERE username = ?').get(username) as
    | UserRow
    | undefined
}

export function getAssetByHash(userId: string, hash: string): AssetRow | undefined {
  return db
    .prepare('SELECT * FROM assets WHERE user_id = ? AND hash = ?')
    .get(userId, hash) as AssetRow | undefined
}

export function getBlob(userId: string, hash: string): { path: string; size: number } | undefined {
  const row = db
    .prepare('SELECT path, size FROM blobs WHERE user_id = ? AND hash = ?')
    .get(userId, hash) as { path: string; size: number } | undefined
  return row
}
