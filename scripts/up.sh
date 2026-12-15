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

if [[ ! -f .env ]]; then
  cp .env.example .env
  echo "Arquivo .env criado a partir de .env.example."
fi

echo "Subindo Catraca (PostgreSQL 16 + app)..."
"${COMPOSE[@]}" up -d --build

echo -n "Aguardando o produto responder em http://localhost:3000"
for _ in $(seq 1 180); do
  if curl -fsS --max-time 2 "http://localhost:3000/health/ready" >/dev/null 2>&1; then
    echo
    echo "Catraca pronta: http://localhost:3000"
    exit 0
  fi
  echo -n "."
  sleep 1
done

echo
echo "Erro: o produto não respondeu em 180 segundos." >&2
"${COMPOSE[@]}" ps >&2 || true
"${COMPOSE[@]}" logs --tail=120 app db >&2 || true
exit 1
