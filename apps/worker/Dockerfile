# --- Stage 1: Base ---
FROM oven/bun:1.3.12-alpine AS base
WORKDIR /app

# --- Stage 2: Production Dependencies (cached unless manifests/lockfile change) ---
FROM base AS deps
COPY package.json bun.lock tsconfig.json ./
COPY packages/contracts/package.json ./packages/contracts/
COPY packages/emails/package.json ./packages/emails/
COPY packages/platform/package.json ./packages/platform/
COPY apps/api/package.json ./apps/api/
COPY apps/worker/package.json ./apps/worker/
COPY apps/web/package.json ./apps/web/
COPY apps/jobs/migrator/package.json ./apps/jobs/migrator/
RUN bun install --frozen-lockfile --production --filter='@health-vitals/worker'

# --- Stage 3: Runner ---
FROM deps AS runner
ARG APP_VERSION=dev
ENV APP_VERSION=$APP_VERSION

COPY packages/contracts ./packages/contracts
COPY packages/platform ./packages/platform
COPY apps/worker/tsconfig.json ./apps/worker/
COPY apps/worker/src ./apps/worker/src

USER bun
CMD ["bun", "run", "--cwd", "apps/worker", "src/worker.ts"]
