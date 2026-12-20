#!/usr/bin/env bash
# 首次签发 Let's Encrypt 证书：先以 HTTP 引导配置启动 api + nginx，再签证书并重启 nginx 切到 HTTPS。
# 用法：bash deploy/scripts/issue-cert.sh
set -euo pipefail

cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  echo "缺少 deploy/.env：请先 cp deploy/.env.example deploy/.env 并填写 DOMAIN、CERTBOT_EMAIL" >&2
  exit 1
fi

env_value() {
  grep -E "^$1=" .env | tail -n 1 | cut -d= -f2- | tr -d '\r' | sed -e 's/^"//' -e 's/"$//'
}

DOMAIN="$(env_value DOMAIN)"
EMAIL="$(env_value CERTBOT_EMAIL)"
if [ -z "$DOMAIN" ] || [ -z "$EMAIL" ]; then
  echo "deploy/.env 里的 DOMAIN 和 CERTBOT_EMAIL 不能为空" >&2
  exit 1
fi

echo "1/3 启动 api 与 nginx（HTTP 引导配置）..."
docker compose up -d api nginx

echo "2/3 申请证书：$DOMAIN"
docker compose run --rm --entrypoint certbot certbot certonly \
  --webroot -w /var/www/certbot \
  -d "$DOMAIN" \
  --email "$EMAIL" \
  --agree-tos --no-eff-email --non-interactive

echo "3/3 重启 nginx 启用 HTTPS..."
docker compose restart nginx

echo "完成：https://$DOMAIN"
echo "接着执行：docker compose up -d（启动 certbot 自动续期）"
