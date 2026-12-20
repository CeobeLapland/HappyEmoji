#!/usr/bin/env bash
# 测试机（Node 直跑、无 Docker）的在线备份：SQLite 一致性快照 + blob 目录，保留最近 KEEP 份（默认 14）。
# 用法：bash /opt/happyemoji/backup.sh；可放进 crontab 每天执行
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/happyemoji}"
KEEP="${KEEP:-14}"
STAMP="$(date +%Y%m%d-%H%M%S)"
DEST="backups/${STAMP}"

cd "$APP_DIR"
mkdir -p "$DEST"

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

# 2) 图片：云同步 blob 与社区帖子快照
cp -a data/blobs "$DEST/blobs"
cp -a data/post-blobs "$DEST/post-blobs"

# 3) 只保留最近 KEEP 份
ls -1dt backups/*/ 2>/dev/null | tail -n +$((KEEP + 1)) | xargs -r rm -rf

echo "备份完成：$(pwd)/$DEST"
