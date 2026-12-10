# syntax=docker/dockerfile:1
# COUR HyperIndex (Envio) + REST API — one Railway service.
FROM node:24-slim
RUN npm install -g pnpm@11.3.0
WORKDIR /app
ENV NODE_ENV=production
COPY package.json pnpm-lock.yaml* ./
# envio's Linux binary is an optionalDependency; dev deps (@types/node) are needed for the
# handler typecheck envio runs at start (v3.14+), so install everything.
RUN pnpm install --frozen-lockfile --prod=false || pnpm install --prod=false
COPY . .
# Fail the BUILD (not the running container) on a bad config/schema or a handler type error.
RUN NODE_ENV=development pnpm envio codegen && pnpm tsc --noEmit
EXPOSE 8080
CMD ["node", "server/start.mjs"]
