#!/usr/bin/env bash
set -euo pipefail

# Manual Emergency / Bootstrap Fly.io Helper
#
# Routine production deployments are automated via `.github/workflows/deploy-production.yml`
# (Build & Push -> Migrations -> Worker -> API -> Smoke Tests).
#
# Use this script ONLY for:
#   1. Initial app bootstrap or out-of-band secret rotation (`--sync-secrets`), or
#   2. Emergency manual deployment when GitHub Actions is unavailable.
#
# Usage from repo root:
#   ./infra/fly/deploy.sh                 # Deploy Worker then API (no secret mutation)
#   ./infra/fly/deploy.sh --sync-secrets  # Also sync secrets from .env.production (opt-in)

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "${ROOT_DIR}"

SYNC_SECRETS=false
for arg in "$@"; do
  case "${arg}" in
    --sync-secrets)
      SYNC_SECRETS=true
      ;;
    *)
      echo "❌ Unknown argument: ${arg}"
      echo "Usage: ./infra/fly/deploy.sh [--sync-secrets]"
      exit 1
      ;;
  esac
done

if ! command -v fly >/dev/null 2>&1; then
  echo "❌ 'fly' CLI not found. Ensure ~/.fly/bin is in your PATH."
  exit 1
fi

APP_VERSION="$(git rev-parse HEAD 2>/dev/null || echo 'manual')"

ensure_app() {
  local config="$1"
  local app_name
  app_name=$(awk -F'"' '/^app[[:space:]]*=/{print $2; exit}' "${config}")
  if ! fly status --app "${app_name}" >/dev/null 2>&1; then
    echo "🆕 Creating Fly app '${app_name}'..."
    fly apps create "${app_name}"
  else
    echo "✓ Fly app '${app_name}' exists."
  fi
}

ensure_app "infra/fly/worker.toml"
ensure_app "infra/fly/api.toml"

if [[ "${SYNC_SECRETS}" == "true" ]]; then
  ENV_FILE="${ENV_FILE:-.env.production}"

  if [[ ! -f "${ENV_FILE}" ]]; then
    echo "❌ ${ENV_FILE} not found. Required when running with --sync-secrets."
    exit 1
  fi

  while IFS= read -r line || [[ -n "${line}" ]]; do
    [[ -z "${line}" || "${line}" =~ ^[[:space:]]*# ]] && continue
    key="${line%%=*}"
    val="${line#*=}"
    val="${val#\"}"
    val="${val%\"}"
    val="${val#\'}"
    val="${val%\'}"
    export "${key}=${val}"
  done < "${ENV_FILE}"

  echo "🔐 Syncing secrets to health-vitals-api..."
  fly secrets set --app health-vitals-api --stage \
    DATABASE_URL="${DATABASE_URL}" \
    RABBITMQ_URL="${RABBITMQ_URL}" \
    STORAGE_ENDPOINT="${STORAGE_ENDPOINT}" \
    STORAGE_REGION="${STORAGE_REGION}" \
    STORAGE_ACCESS_KEY="${STORAGE_ACCESS_KEY}" \
    STORAGE_SECRET_KEY="${STORAGE_SECRET_KEY}" \
    SECRET_JWT_KEY="${SECRET_JWT_KEY}" \
    WEB_URL="${WEB_URL:-https://binderlex.com}" \
    MAIL_PROVIDER="${MAIL_PROVIDER:-resend}" \
    MAIL_FROM="${MAIL_FROM:-HealthVitals <noreply@binderlex.com>}" \
    RESEND_API_KEY="${RESEND_API_KEY:-}"

  echo "🔐 Syncing secrets to health-vitals-worker..."
  fly secrets set --app health-vitals-worker --stage \
    DATABASE_URL="${DATABASE_URL}" \
    RABBITMQ_URL="${RABBITMQ_URL}" \
    STORAGE_ENDPOINT="${STORAGE_ENDPOINT}" \
    STORAGE_REGION="${STORAGE_REGION}" \
    STORAGE_ACCESS_KEY="${STORAGE_ACCESS_KEY}" \
    STORAGE_SECRET_KEY="${STORAGE_SECRET_KEY}" \
    GEMINI_API_KEY="${GEMINI_API_KEY}"
fi

echo "⚠️  Reminder: ensure database migrations have been applied against Neon (DATABASE_URL_DIRECT) before deploying."
echo "🚀 Deploying health-vitals-worker (${APP_VERSION})..."
fly deploy --ha=false --config infra/fly/worker.toml --dockerfile apps/worker/Dockerfile \
  --build-arg "APP_VERSION=${APP_VERSION}" --env "APP_VERSION=${APP_VERSION}" .

echo "🚀 Deploying health-vitals-api (${APP_VERSION})..."
fly deploy --ha=false --config infra/fly/api.toml --dockerfile apps/api/Dockerfile \
  --build-arg "APP_VERSION=${APP_VERSION}" --env "APP_VERSION=${APP_VERSION}" .

echo "✅ Manual Fly.io deployment complete (${APP_VERSION})!"
