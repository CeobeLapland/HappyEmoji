#!/usr/bin/env bash
# 测试机（Node 直跑、无 Docker）的在线备份：SQLite 一致性快照 + blob 硬链接，保留最近 KEEP 份（默认 14）。
# blob 文件写入均为「临时文件 + rename」不可变，硬链接备份只占增量空间；数据库快照每次独立。
# 用法：bash /opt/happyemoji/backup.sh；可放进 crontab 每天执行
set -euo pipefail
umask 077

APP_DIR="${APP_DIR:-/opt/happyemoji}"
KEEP="${KEEP:-14}"
STAMP="$(date +%Y%m%d-%H%M%S)"
DEST="backups/${STAMP}"

cd "$APP_DIR"
mkdir -p backups "$DEST"
chmod 700 backups "$DEST" 2>/dev/null || true

# 1) SQLite：VACUUM INTO 在 WAL 模式下也能得到一致的完整快照
APP_DIR="$APP_DIR" node --input-type=module <<'NODE'
import { rmSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const dataDir = path.join(process.env.APP_DIR, 'data')
const out = path.join(dataDir, '.backup.db')
rmSync(out, { force: true })
const db = new DatabaseSync(path.join(dataDir, 'happyemoji.db'))
db.exec(`VACUUM INTO '${out.replaceAll("'", "''")}'`)
db.close()
NODE

mv data/.backup.db "$DEST/happyemoji.db"
chmod 600 "$DEST/happyemoji.db" 2>/dev/null || true

# 2) 图片：优先硬链接（同一文件系统），失败时回退完整复制（跨文件系统 / 不支持硬链接）
link_dir() {
  local name="$1"
  if [ ! -d "data/$name" ]; then
    mkdir -p "$DEST/$name"
    return
  fi
  if ! cp -al "data/$name" "$DEST/$name" 2>/dev/null; then
    rm -rf "$DEST/$name"
    cp -a "data/$name" "$DEST/$name"
  fi
}

link_dir blobs
link_dir post-blobs

# 3) 只保留最近 KEEP 份
ls -1dt backups/*/ 2>/dev/null | tail -n +$((KEEP + 1)) | xargs -r rm -rf

echo "备份完成：$(pwd)/$DEST"
