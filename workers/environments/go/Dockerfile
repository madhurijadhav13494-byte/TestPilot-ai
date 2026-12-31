FROM golang:1.23-alpine AS runner
WORKDIR /workspace

RUN addgroup -S worker && adduser -S worker -G worker \
  && mkdir -p /tmp/go-cache /tmp/go-path \
  && chown -R worker:worker /workspace /tmp/go-cache /tmp/go-path

USER worker

ENV GOCACHE=/tmp/go-cache \
    GOPATH=/tmp/go-path \
    CGO_ENABLED=0 \
    WORKER_LANGUAGE=go \
    WORKER_NETWORK_POLICY=none \
    WORKER_TIMEOUT_MS=300000 \
    WORKER_MEMORY_MB=512

CMD ["go", "test", "./..."]
