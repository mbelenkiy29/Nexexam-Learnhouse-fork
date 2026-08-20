#!/usr/bin/env bash
# LearnHouse Cloud Agent — per-boot service reconciliation.
#
# Brings up the stateful infrastructure the app depends on (Postgres + Redis)
# and returns. Idempotent and safe to re-run: it tolerates already-running
# services. The api/web/collab dev servers run as `terminals`, not here.
set -euo pipefail

# ── Postgres 16 ─────────────────────────────────────────────────────────────
sudo pg_ctlcluster 16 main start 2>/dev/null || true

# Wait for the server to accept connections.
for _ in $(seq 1 30); do
  if sudo -u postgres pg_isready -q; then break; fi
  sleep 1
done

# Provision the learnhouse role / database / pgvector extension (idempotent).
sudo -u postgres psql -tc "SELECT 1 FROM pg_roles WHERE rolname='learnhouse'" | grep -q 1 \
  || sudo -u postgres psql -c "CREATE ROLE learnhouse LOGIN PASSWORD 'learnhouse' SUPERUSER;"
sudo -u postgres psql -tc "SELECT 1 FROM pg_database WHERE datname='learnhouse'" | grep -q 1 \
  || sudo -u postgres createdb -O learnhouse learnhouse
sudo -u postgres psql -d learnhouse -c "CREATE EXTENSION IF NOT EXISTS vector;" >/dev/null

# ── Redis (data dir kept out of the repo working tree) ─────────────────────
redis-cli ping >/dev/null 2>&1 || sudo redis-server --daemonize yes --dir /var/lib/redis

# Give Redis a moment to accept connections.
for _ in $(seq 1 15); do
  if redis-cli ping >/dev/null 2>&1; then break; fi
  sleep 1
done

echo "start.sh complete: Postgres + Redis ready."
