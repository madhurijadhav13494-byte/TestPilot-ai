FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/e2e/package.json apps/e2e/package.json
COPY workers/worker-base/package.json workers/worker-base/package.json

RUN --mount=type=cache,target=/root/.npm npm install --workspace=@teatpilot/api --include-workspace-root

COPY apps/api apps/api
RUN npm run build --workspace=@teatpilot/api

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/e2e/package.json apps/e2e/package.json
COPY workers/worker-base/package.json workers/worker-base/package.json

RUN --mount=type=cache,target=/root/.npm npm install --omit=dev --workspace=@teatpilot/api --include-workspace-root

COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY db/migrations ./db/migrations
COPY db/backup ./db/backup
COPY .github/workflows/deploy.yml ./.github/workflows/deploy.yml

WORKDIR /app/apps/api
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/v1/health || exit 1

CMD ["node", "dist/main.js"]
