FROM node:22-alpine AS runner
WORKDIR /app

RUN addgroup -S worker && adduser -S worker -G worker

COPY workers/worker-base/package.json ./package.json
COPY workers/worker-base/src ./src

USER worker
EXPOSE 3001

ENV WORKER_HEALTH_PORT=3001
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3001/health || exit 1

CMD ["node", "src/worker.js"]
