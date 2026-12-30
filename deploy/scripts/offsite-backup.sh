#!/usr/bin/env bash
# 把在线备份同步到异地（另一台机器 / NAS / 对象存储挂载目录）。
# 建议先由 backup-node.sh（或 backup.sh）生成快照，再用本脚本同步：
#   RSYNC_TARGET=user@backup-host:/srv/happyemoji-backups bash deploy/scripts/offsite-backup.sh
#   RCLONE_REMOTE=myremote:happyemoji-backups bash deploy/scripts/offsite-backup.sh
# 可选环境变量：
#   APP_DIR=/opt/happyemoji   服务端目录（默认 /opt/happyemoji）
#   LATEST_ONLY=1             只同步最新一份快照（节省异地空间与流量）
set -euo pipefail
umask 077

APP_DIR="${APP_DIR:-/opt/happyemoji}"
BACKUP_DIR="${APP_DIR}/backups"
if [ ! -d "$BACKUP_DIR" ]; then
  echo "找不到备份目录：$BACKUP_DIR"
  exit 1
fi

SRC="$BACKUP_DIR"
if [ "${LATEST_ONLY:-0}" = "1" ]; then
  LATEST="$(ls -1dt "$BACKUP_DIR"/*/ 2>/dev/null | head -n 1 || true)"
  if [ -z "$LATEST" ]; then
    echo "没有可同步的备份快照"
    exit 1
  fi
  SRC="${LATEST%/}"
fi

if [ -n "${RCLONE_REMOTE:-}" ]; then
  command -v rclone >/dev/null 2>&1 || { echo "未安装 rclone"; exit 1; }
  rclone sync "$SRC" "$RCLONE_REMOTE" --fast-list
  echo "已通过 rclone 同步到 $RCLONE_REMOTE"
elif [ -n "${RSYNC_TARGET:-}" ]; then
  command -v rsync >/dev/null 2>&1 || { echo "未安装 rsync"; exit 1; }
  rsync -az --delete "$SRC/" "$RSYNC_TARGET/"
  echo "已通过 rsync 同步到 $RSYNC_TARGET"
else
  echo "请设置 RSYNC_TARGET 或 RCLONE_REMOTE 后重试。"
  echo "示例：RSYNC_TARGET=user@backup-host:/srv/happyemoji-backups bash deploy/scripts/offsite-backup.sh"
  exit 1
fi
