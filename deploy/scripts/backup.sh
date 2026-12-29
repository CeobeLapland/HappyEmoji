#!/usr/bin/env bash
# 在线备份：SQLite 一致性快照（VACUUM INTO）+ 图片 blob 硬链接，保留最近 KEEP 份（默认 14）。
# 用法：bash deploy/scripts/backup.sh（需 api 容器在运行；可放进服务器 crontab 每天执行）
set -euo pipefail
umask 077

cd "$(dirname "$0")/.."
KEEP="${KEEP:-14}"
STAMP="$(date +%Y%m%d-%H%M%S)"
DEST="backups/${STAMP}"

mkdir -p backups "$DEST"
chmod 700 backups "$DEST" 2>/dev/null || true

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
chmod 600 "$DEST/happyemoji.db" 2>/dev/null || true

# 2) 图片：优先硬链接（同一文件系统），失败时回退完整复制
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
