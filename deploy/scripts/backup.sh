#!/usr/bin/env bash
# 在线备份：SQLite 一致性快照（VACUUM INTO）+ 图片 blob 目录，保留最近 KEEP 份（默认 14）。
# 用法：bash deploy/scripts/backup.sh（需 api 容器在运行；可放进服务器 crontab 每天执行）
set -euo pipefail

cd "$(dirname "$0")/.."
KEEP="${KEEP:-14}"
STAMP="$(date +%Y%m%d-%H%M%S)"
DEST="backups/${STAMP}"

mkdir -p "$DEST"

# 1) SQLite：VACUUM INTO 在 WAL 模式下也能得到一致的完整快照
docker compose exec -T api node --input-type=module <<'NODE'
import { rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

const dataDir = process.env.DATA_DIR
const out = `${dataDir}/.backup.db`
rmSync(out, { force: true })
const db = new DatabaseSync(`${dataDir}/happyemoji.db`)
db.exec(`VACUUM INTO '${out}'`)
db.close()
NODE

mv data/.backup.db "$DEST/happyemoji.db"

# 2) 图片：用户云同步 blob 与社区帖子快照
cp -a data/blobs "$DEST/blobs"
cp -a data/post-blobs "$DEST/post-blobs"

# 3) 只保留最近 KEEP 份
ls -1dt backups/*/ 2>/dev/null | tail -n +$((KEEP + 1)) | xargs -r rm -rf

echo "备份完成：$(pwd)/$DEST"
