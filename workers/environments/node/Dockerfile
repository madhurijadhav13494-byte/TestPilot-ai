FROM node:22-alpine AS runner
WORKDIR /workspace

RUN addgroup -S worker && adduser -S worker -G worker \
  && chown -R worker:worker /workspace

USER worker

ENV NODE_ENV=test \
    WORKER_LANGUAGE=node \
    WORKER_NETWORK_POLICY=none \
    WORKER_TIMEOUT_MS=300000 \
    WORKER_MEMORY_MB=512 \
    NODE_OPTIONS="--max-old-space-size=384"

CMD ["node", "--test"]
