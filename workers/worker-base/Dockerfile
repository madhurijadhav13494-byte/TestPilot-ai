FROM node:22-alpine AS runner
WORKDIR /app

# Run execution worker strictly as non-root with minimal privileges (T054)
RUN addgroup -S worker && adduser -S worker -G worker \
  && mkdir -p /tmp/worker-workspace \
  && chown -R worker:worker /app /tmp/worker-workspace

COPY workers/worker-base/package.json ./package.json
COPY workers/worker-base/src ./src

USER worker
EXPOSE 3001
STOPSIGNAL SIGTERM

ENV NODE_ENV=production \
    WORKER_HEALTH_PORT=3001 \
    WORKER_NETWORK_POLICY=none \
    WORKER_TIMEOUT_MS=300000 \
    WORKER_MEMORY_MB=512 \
    WORKER_CPU_LIMIT=1.0 \
    WORKER_MAX_PIDS=128 \
    NODE_OPTIONS="--max-old-space-size=384"

HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3001/health || exit 1

CMD ["node", "src/worker.js"]
