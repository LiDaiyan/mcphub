#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
mkdir -p runtime

# Do not silently replace a running legacy deployment with an empty instance.
if [[ ! -f runtime/data/mcp_settings.json ]]; then
  mounted=$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/app/data"}}{{.Source}}{{end}}{{end}}' yq-mcphub-hub-1 2>/dev/null || true)
  if [[ -n "$mounted" && "$mounted" != "$PWD/runtime/data" ]] || [[ -f "$HOME/.local/share/yq-mcphub/data/mcp_settings.json" ]]; then
    echo '检测到旧实例。请先按 deploy/http/README.md 安排升级，避免空配置覆盖已有服务。' >&2
    exit 1
  fi
fi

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
