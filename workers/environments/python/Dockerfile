FROM python:3.12-alpine AS runner
WORKDIR /workspace

RUN --mount=type=cache,target=/root/.cache/pip addgroup -S worker && adduser -S worker -G worker \
  && pip install pytest==8.3.4 \
  && chown -R worker:worker /workspace

USER worker

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    WORKER_LANGUAGE=python \
    WORKER_NETWORK_POLICY=none \
    WORKER_TIMEOUT_MS=300000 \
    WORKER_MEMORY_MB=512

CMD ["pytest", "-q"]
