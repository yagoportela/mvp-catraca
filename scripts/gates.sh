#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if docker compose version >/dev/null 2>&1; then
  COMPOSE=(docker compose)
elif podman compose version >/dev/null 2>&1; then
  COMPOSE=(podman compose)
else
  echo "Erro: Docker Compose ou Podman Compose é obrigatório." >&2
  exit 1
fi

TEST_DB="catraca_test"
DB_STARTED=0

cleanup() {
  local status=$?
  "${COMPOSE[@]}" exec -T db psql -U catraca -d postgres -v ON_ERROR_STOP=1 \
    -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${TEST_DB}' AND pid <> pg_backend_pid();" \
    >/dev/null 2>&1 || true
  "${COMPOSE[@]}" exec -T db psql -U catraca -d postgres -v ON_ERROR_STOP=1 \
    -c "DROP DATABASE IF EXISTS ${TEST_DB};" >/dev/null 2>&1 || true
  if [[ "$DB_STARTED" == "1" ]]; then
    "${COMPOSE[@]}" down --remove-orphans >/dev/null 2>&1 || true
  fi
  exit "$status"
}
trap cleanup EXIT

if [[ -z "$("${COMPOSE[@]}" ps -q db 2>/dev/null || true)" ]]; then
  echo "Subindo PostgreSQL efêmero para os gates..."
  "${COMPOSE[@]}" up -d db
  DB_STARTED=1
fi

echo -n "Aguardando PostgreSQL"
for attempt in $(seq 1 60); do
  if "${COMPOSE[@]}" exec -T db pg_isready -U catraca -d catraca >/dev/null 2>&1; then
    echo
    break
  fi
  echo -n "."
  sleep 1
  if [[ "$attempt" == "60" ]]; then
    echo
    echo "Erro: PostgreSQL não ficou pronto para os gates." >&2
    exit 1
  fi
done

"${COMPOSE[@]}" exec -T db psql -U catraca -d postgres -v ON_ERROR_STOP=1 \
  -c "DROP DATABASE IF EXISTS ${TEST_DB};" >/dev/null
"${COMPOSE[@]}" exec -T db psql -U catraca -d postgres -v ON_ERROR_STOP=1 \
  -c "CREATE DATABASE ${TEST_DB};" >/dev/null

echo "Compilando imagem do app para os gates..."
"${COMPOSE[@]}" build app

echo "Rodando typecheck e testes automatizados..."
"${COMPOSE[@]}" run --rm --no-deps \
  -e DATABASE_URL="postgres://catraca:catraca@db:5432/${TEST_DB}" \
  -e TEST_DATABASE_URL="postgres://catraca:catraca@db:5432/${TEST_DB}" \
  -e NODE_ENV=test \
  -e GATEWAY_DELAY_SCALE=0.01 \
  -e TEST_GATEWAY_DELAY_SCALE=0.01 \
  --entrypoint sh app -lc 'npm run typecheck && npm test'

echo "Gates concluídos com sucesso."
