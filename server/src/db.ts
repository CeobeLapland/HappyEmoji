import { DatabaseSync } from 'node:sqlite'
import { config } from './config.js'

export type UserRow = {
  id: string
  username: string
  password_hash: string
  display_name: string
  role: string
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
  created_at: number
  updated_at: number
  deleted_at: number | null
  rev: number
}

export type CollectionRow = {
  id: string
  user_id: string
  name: string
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
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    platform TEXT NOT NULL,
    last_seen_at INTEGER,
    created_at INTEGER NOT NULL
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
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER,
    rev INTEGER NOT NULL,
    UNIQUE (user_id, hash)
  );

  CREATE INDEX IF NOT EXISTS assets_by_rev ON assets (user_id, rev);
  CREATE INDEX IF NOT EXISTS assets_by_hash ON assets (user_id, hash);

  CREATE TABLE IF NOT EXISTS collections (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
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
    import_count INTEGER NOT NULL DEFAULT 0
  );

  CREATE INDEX IF NOT EXISTS posts_by_feed ON posts (status, created_at);
  CREATE INDEX IF NOT EXISTS posts_by_user ON posts (user_id, created_at);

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
`)

const assetColumns = db.prepare('PRAGMA table_info(assets)').all() as { name: string }[]
if (!assetColumns.some((column) => column.name === 'ocr_text')) {
  db.exec("ALTER TABLE assets ADD COLUMN ocr_text TEXT NOT NULL DEFAULT ''")
}

const postColumns = db.prepare('PRAGMA table_info(posts)').all() as { name: string }[]
if (!postColumns.some((column) => column.name === 'view_count')) {
  db.exec('ALTER TABLE posts ADD COLUMN view_count INTEGER NOT NULL DEFAULT 0')
}
if (!postColumns.some((column) => column.name === 'import_count')) {
  db.exec('ALTER TABLE posts ADD COLUMN import_count INTEGER NOT NULL DEFAULT 0')
}

const commentColumns = db.prepare('PRAGMA table_info(comments)').all() as { name: string }[]
if (!commentColumns.some((column) => column.name === 'author_name')) {
  db.exec("ALTER TABLE comments ADD COLUMN author_name TEXT NOT NULL DEFAULT ''")
}
if (!commentColumns.some((column) => column.name === 'parent_id')) {
  db.exec('ALTER TABLE comments ADD COLUMN parent_id TEXT')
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
