#!/usr/bin/env bash
# LearnHouse Cloud Agent — dependency bootstrap.
#
# Idempotent: safe to run repeatedly and against a warm snapshot. Installs the
# system packages, toolchains, env files, and project dependencies that the
# three dev servers (api / web / collab) need. Runtime services are started by
# start.sh, not here.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

export PATH="$HOME/.bun/bin:$HOME/.local/bin:$PATH"

# ── System packages: Postgres 16 + pgvector + Redis ────────────────────────
if ! command -v psql >/dev/null 2>&1 \
   || ! dpkg -s postgresql-16-pgvector >/dev/null 2>&1 \
   || ! command -v redis-server >/dev/null 2>&1; then
  export DEBIAN_FRONTEND=noninteractive
  sudo apt-get update -qq
  sudo apt-get install -y -qq postgresql-16 postgresql-16-pgvector redis-server
fi

# ── bun (pinned via .bun-version so frozen lockfiles resolve cleanly) ──────
BUN_VER="$(cat .bun-version)"
if [ "$(bun --version 2>/dev/null || true)" != "$BUN_VER" ]; then
  curl -fsSL https://bun.sh/install | bash -s "bun-v$BUN_VER"
  export PATH="$HOME/.bun/bin:$PATH"
  hash -r
fi

# ── uv (Python toolchain manager; installs the pinned CPython) ──────────────
if ! command -v uv >/dev/null 2>&1; then
  curl -fsSL https://astral.sh/uv/install.sh | sh
  export PATH="$HOME/.local/bin:$PATH"
fi

# ── Env files (generated once; never overwrite existing local config) ──────
if [ ! -f apps/api/.env ]; then
  JWT="$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')"
  COLLAB_KEY="$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')"
  cat > apps/api/.env <<EOF
LEARNHOUSE_AUTH_JWT_SECRET_KEY=$JWT
COLLAB_INTERNAL_KEY=$COLLAB_KEY
LEARNHOUSE_INITIAL_ADMIN_EMAIL=admin@school.dev
LEARNHOUSE_INITIAL_ADMIN_PASSWORD=LearnhouseDev123!
EOF
fi

# Reuse the API's secrets so collab ↔ API auth matches.
JWT="$(grep '^LEARNHOUSE_AUTH_JWT_SECRET_KEY=' apps/api/.env | cut -d= -f2-)"
COLLAB_KEY="$(grep '^COLLAB_INTERNAL_KEY=' apps/api/.env | cut -d= -f2-)"

if [ ! -f apps/collab/.env ]; then
  cat > apps/collab/.env <<EOF
COLLAB_PORT=4000
LEARNHOUSE_API_URL=http://localhost:1338
LEARNHOUSE_AUTH_JWT_SECRET_KEY=$JWT
COLLAB_INTERNAL_KEY=$COLLAB_KEY
EOF
fi

if [ ! -f apps/web/.env.local ]; then
  cat > apps/web/.env.local <<EOF
NEXT_PUBLIC_LEARNHOUSE_BACKEND_URL=http://localhost:1338/
EOF
fi

# ── Project dependencies (frozen: manifests + lockfiles are authoritative) ──
( cd apps/api && uv sync )
( cd apps/web && bun install --frozen-lockfile )
( cd apps/collab && bun install --frozen-lockfile )

echo "install.sh complete."
