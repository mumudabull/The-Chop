# syntax=docker/dockerfile:1
# File: apps/chop-api/Dockerfile
# Purpose: production container image for chop-api, The Chop's long-running market-data proxy. It holds a
# persistent WebSocket to Imperial (wss://api.imperial.trade/ws/market), so it must run as an always-on process
# (Railway, Render, Fly.io or a VPS), not as serverless functions. Host-agnostic: any platform that builds a
# Dockerfile can run it.
#
# Build from the REPOSITORY ROOT (the image needs the pnpm workspace, lockfile and packages/imperial-client):
#   docker build --file apps/chop-api/Dockerfile --tag the-chop/chop-api .
# Run:
#   docker run --rm -p 8787:8787 -e CHOP_API_ALLOWED_ORIGINS=https://thechop.fun the-chop/chop-api
#
# Configuration is environment variables only (documented in apps/chop-api/.env.example). No secrets are baked
# into the image.

ARG NODE_IMAGE=node:22-bookworm-slim

# ---------------------------------------------------------------------------------------------------------------
# Base: Node 22 (matches CI and the root "engines" range) with pnpm pinned through Corepack from the root
# package.json "packageManager" field.
# ---------------------------------------------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    CI=true
RUN corepack enable
WORKDIR /workspace

# ---------------------------------------------------------------------------------------------------------------
# Build: install only chop-api and its workspace dependencies (the "..." filter suffix), compile
# packages/imperial-client and chop-api to dist/, then prune development dependencies in place so the runtime
# stage copies production modules only.
# ---------------------------------------------------------------------------------------------------------------
FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile --filter "@the-chop/chop-api..."
RUN pnpm --filter "@the-chop/chop-api..." run build
# Production-only reinstall. `pnpm install --prod` over an existing tree leaves development packages in
# node_modules/.pnpm, so every node_modules folder is deleted first and rebuilt offline from the pnpm store
# filled by the first install. The result keeps pnpm's symlink layout, including the workspace link to
# packages/imperial-client, without TypeScript, Vitest, ESLint or tsx. Only the two runtime projects are selected:
# the "..." filter would also select packages/eslint-config, whose ESLint plugins are its production dependencies.
RUN find . -name node_modules -type d -prune -exec rm -rf {} + \
 && pnpm install --frozen-lockfile --prod --offline --filter @the-chop/chop-api --filter @the-chop/imperial-client

# ---------------------------------------------------------------------------------------------------------------
# Runtime: compiled JavaScript plus production node_modules, running as the unprivileged "node" user.
# The directory layout mirrors the workspace so pnpm's relative symlinks keep resolving.
# ---------------------------------------------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    CHOP_API_HOST=0.0.0.0 \
    CHOP_API_TRUST_PROXY=true
WORKDIR /workspace

COPY --from=build --chown=node:node /workspace/package.json ./package.json
COPY --from=build --chown=node:node /workspace/node_modules ./node_modules
COPY --from=build --chown=node:node /workspace/packages/imperial-client/package.json ./packages/imperial-client/package.json
COPY --from=build --chown=node:node /workspace/packages/imperial-client/dist ./packages/imperial-client/dist
COPY --from=build --chown=node:node /workspace/packages/imperial-client/node_modules ./packages/imperial-client/node_modules
COPY --from=build --chown=node:node /workspace/apps/chop-api/package.json ./apps/chop-api/package.json
COPY --from=build --chown=node:node /workspace/apps/chop-api/dist ./apps/chop-api/dist
COPY --from=build --chown=node:node /workspace/apps/chop-api/node_modules ./apps/chop-api/node_modules

USER node
EXPOSE 8787

# Container health: /health never calls Imperial and answers 200 while the process is up. Uses Node's built-in
# fetch so the slim image needs no curl. The port expression mirrors the start command below.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "const port = process.env.CHOP_API_PORT || process.env.PORT || 8787; fetch('http://127.0.0.1:' + port + '/health').then((response) => process.exit(response.ok ? 0 : 1), () => process.exit(1))"

# Hosting platforms (Railway, Render, Fly.io) announce the port to bind through PORT. chop-api reads
# CHOP_API_PORT, so an explicit CHOP_API_PORT wins, then the platform's PORT, then the default 8787.
# "exec" replaces the shell so Node receives SIGTERM directly and chop-api's graceful shutdown runs on redeploys.
CMD ["sh", "-c", "export CHOP_API_PORT=\"${CHOP_API_PORT:-${PORT:-8787}}\" && exec node --enable-source-maps apps/chop-api/dist/index.js"]
