# syntax=docker/dockerfile:1
# COUR Ponder indexer — production image.
# NOTE: Docker was not available in the build environment, so this image was
# NOT built/tested locally. Validate with `docker build .` before deploying.
FROM node:22-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable
WORKDIR /app

# ---- dependencies (cached layer) ----
FROM base AS deps
COPY package.json pnpm-lock.yaml* pnpm-workspace.yaml* ./
# NOTE: no BuildKit cache mount — Railway's builder requires a cacheKey-prefixed
# id, so a plain install is used for portability.
RUN pnpm install --frozen-lockfile || pnpm install

# ---- runtime ----
FROM base AS runner
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Ponder serves GraphQL + REST on 42069 by default.
EXPOSE 42069

# `ponder start` runs the indexer + HTTP server against Postgres (DATABASE_URL).
# Bind 0.0.0.0:$PORT explicitly in the image CMD too (not only railway.json's
# startCommand): Railway routes the public domain to $PORT, and if the platform ever
# falls back to the image CMD, a default-host/port bind makes the domain return
# 502 "Application failed to respond" even while the container shows "Online".
CMD ["sh", "-c", "pnpm start -- --schema public --hostname 0.0.0.0 --port ${PORT:-42069}"]
