#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
if (( $# > 1 )) || [[ -n "${1:-}" && "$1" != --fresh ]]; then
  echo '用法: bash start.sh [--fresh]' >&2
  exit 2
fi

# Only a running Compose instance using a different data mount needs a handover.
# A --fresh handover never deletes, copies or resets an existing data directory.
if [[ ! -f runtime/data/mcp_settings.json ]]; then
  running=$(docker ps --filter label=com.docker.compose.project=yq-mcphub \
    --filter label=com.docker.compose.service=hub --format '{{.ID}}')
  for id in $running; do
    mounted=$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/app/data"}}{{.Source}}{{end}}{{end}}' "$id")
    if [[ -n "$mounted" && "$mounted" != "$(pwd -P)/runtime/data" ]]; then
      echo "正在运行的 MCPHub 使用其他数据目录：$mounted" >&2
      if [[ "${1:-}" != --fresh ]]; then
        echo '全新部署并替换旧容器（保留旧目录）：bash start.sh --fresh' >&2
        echo '要沿用原账号和工具，请按 deploy/http/README.md 迁移。' >&2
        exit 1
      fi
      echo '将用当前项目的空配置接管服务，旧数据目录保持不变。' >&2
    fi
  done
fi
mkdir -p runtime

if [[ ! -f .env ]]; then
  if [[ -f runtime/data/mcp_settings.json ]]; then
    echo '请从备份恢复与数据匹配的 .env，不能重新生成加密密钥。' >&2
    exit 1
  fi
  cp .env.example .env
fi
chmod 600 .env
command -v openssl >/dev/null
# Leave existing values untouched. Never evaluate .env as shell code.
ensure_setting() {
  local name=$1 value
  shift
  if grep -Eq "^[[:space:]]*${name}[[:space:]]*=" .env; then
    if ! grep -Eq "^[[:space:]]*${name}[[:space:]]*=[[:space:]]*[^[:space:]#]+" .env; then
      echo "$name 为空，请填写有效值或删除空行。" >&2
      exit 1
    fi
    return
  fi
  if [[ -f runtime/data/mcp_settings.json && "$name" == MCPHUB_CREDENTIAL_ENCRYPTION_KEY ]]; then
    echo '请从备份恢复原加密密钥。' >&2
    exit 1
  fi
  value=$("$@")
  printf '\n%s=%s\n' "$name" "$value" >>.env
}
ensure_setting HUB_UID id -u
ensure_setting HUB_GID id -g
ensure_setting MCPHUB_CREDENTIAL_ENCRYPTION_KEY openssl rand -base64 32
ensure_setting ADMIN_PASSWORD openssl rand -hex 32
ensure_setting JWT_SECRET openssl rand -hex 32

docker compose config --quiet
docker compose build hub
mkdir -p runtime/data
if [[ -f runtime/data/mcp_settings.json ]]; then
  mkdir -p runtime/backups
  backup=$(mktemp -d runtime/backups/http.XXXXXX)
  cp -a .env runtime/data "$backup/"
  echo "Backup: $backup"
else
  cp deploy/http/initial-settings.json runtime/data/mcp_settings.json
fi
docker compose up -d --wait
