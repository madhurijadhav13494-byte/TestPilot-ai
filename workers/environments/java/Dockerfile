FROM eclipse-temurin:21-jdk-alpine AS runner
WORKDIR /workspace

RUN addgroup -S worker && adduser -S worker -G worker \
  && chown -R worker:worker /workspace

USER worker

ENV WORKER_LANGUAGE=java \
    WORKER_NETWORK_POLICY=none \
    WORKER_TIMEOUT_MS=300000 \
    WORKER_MEMORY_MB=512 \
    JAVA_TOOL_OPTIONS="-Xmx384m"

CMD ["sh", "-c", "if [ -x ./gradlew ]; then ./gradlew test --no-daemon; elif [ -f pom.xml ]; then mvn -q test; else java -version; fi"]
