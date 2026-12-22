#!/usr/bin/env bash
# Build from this checkout and keep persistent state outside the source tree.
set -euo pipefail
umask 077
src=$(cd "$(dirname "$0")" && pwd)
root=${MCPHUB_HOME:-"$HOME/.local/share/yq-mcphub"}
mkdir -p "$root"
root=$(cd "$root" && pwd)
docker build --network="${BUILD_NETWORK:-default}" -f "$src/Dockerfile" -t lidaiyan/mcphub:http-tools "$src/../.."
cd "$root"
if [[ ! -f .env ]]; then
  if [[ -e data/mcp_settings.json ]]; then
    echo 'Restore the original .env with its encryption key before starting.' >&2
    exit 1
  fi
  command -v openssl >/dev/null
  {
    echo "HUB_UID=$(id -u)"
    echo "HUB_GID=$(id -g)"
    echo "ADMIN_PASSWORD=$(openssl rand -hex 32)"
    echo "JWT_SECRET=$(openssl rand -hex 32)"
    echo "MCPHUB_CREDENTIAL_ENCRYPTION_KEY=$(openssl rand -base64 32)"
  } >.env
fi
mkdir -p data
if [[ ! -e data/mcp_settings.json ]]; then
  printf '%s\n' '{"users":[],"mcpServers":{},"groups":[{"id":"e76d39d6-37d0-47af-884e-e262355612a2","name":"yq","servers":[]}],"systemConfig":{"routing":{"enableBearerAuth":true,"enableGroupNameRoute":true,"enableGlobalRoute":false},"oauthServer":{"enabled":false}}}' >data/mcp_settings.json
fi
if [[ -f compose.yaml ]]; then
  backup=$(mktemp -d "$root/backup-http.XXXXXX")
  cp -a .env data compose.yaml "$backup/"
  for file in compose.lan.yaml yq.conf; do
    if [[ -f "$file" ]]; then cp -a "$file" "$backup/"; fi
  done
  if docker compose images -q hub | grep -q .; then
    docker compose images -q hub | head -1 >"$backup/image-id"
  fi
  echo "Backup: $backup"
fi
cp "$src"/{compose.yaml,compose.lan.yaml,yq.conf} .
docker compose config --quiet
docker compose up -d --wait
