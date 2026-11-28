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
RUN bun install --frozen-lockfile --production --filter='@health-vitals/migrator'

# --- Stage 3: Runner ---
FROM deps AS runner
COPY packages/contracts ./packages/contracts
COPY packages/platform ./packages/platform
COPY apps/jobs/migrator/tsconfig.json ./apps/jobs/migrator/
COPY apps/jobs/migrator/src ./apps/jobs/migrator/src
COPY database/migrations ./database/migrations

ENV MIGRATIONS_DIR=/app/database/migrations

USER bun
ENTRYPOINT ["bun", "run", "--cwd", "apps/jobs/migrator", "src/index.ts"]
