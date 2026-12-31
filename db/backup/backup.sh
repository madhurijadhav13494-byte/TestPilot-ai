#!/usr/bin/env bash
set -euo pipefail

DRY_RUN="${DRY_RUN:-false}"
for arg in "$@"; do
  case "${arg}" in
    --dry-run)
      DRY_RUN="true"
      ;;
    -h|--help)
      echo "Usage: backup.sh [--dry-run]"
      echo "Env: DATABASE_URL (required), BACKUP_DIR (./backups), BACKUP_RETENTION_DAYS (14), BACKUP_PREFIX (teatpilot), BACKUP_FORMAT (custom|plain)"
      exit 0
      ;;
    *)
      echo "FAIL: unknown argument '${arg}'" >&2
      exit 1
      ;;
  esac
done

DATABASE_URL="${DATABASE_URL:-}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
BACKUP_PREFIX="${BACKUP_PREFIX:-teatpilot}"
BACKUP_FORMAT="${BACKUP_FORMAT:-custom}"

if [[ -z "${DATABASE_URL}" ]]; then
  echo "FAIL: DATABASE_URL is required" >&2
  exit 1
fi

case "${DATABASE_URL}" in
  postgres://*|postgresql://*)
    ;;
  *)
    echo "FAIL: DATABASE_URL must start with postgres:// or postgresql://" >&2
    exit 1
    ;;
esac

if [[ ! "${BACKUP_RETENTION_DAYS}" =~ ^[0-9]+$ ]] || [[ "${BACKUP_RETENTION_DAYS}" -lt 1 ]]; then
  echo "FAIL: BACKUP_RETENTION_DAYS must be a positive integer (got '${BACKUP_RETENTION_DAYS}')" >&2
  exit 1
fi

if [[ ! "${BACKUP_PREFIX}" =~ ^[a-zA-Z0-9._-]+$ ]]; then
  echo "FAIL: BACKUP_PREFIX contains unsafe characters: '${BACKUP_PREFIX}'" >&2
  exit 1
fi

case "${BACKUP_FORMAT}" in
  custom)
    EXT="dump"
    ;;
  plain)
    EXT="sql.gz"
    ;;
  *)
    echo "FAIL: BACKUP_FORMAT must be 'custom' or 'plain' (got '${BACKUP_FORMAT}')" >&2
    exit 1
    ;;
esac

mkdir -p "${BACKUP_DIR}"
if [[ ! -w "${BACKUP_DIR}" ]]; then
  echo "FAIL: BACKUP_DIR is not writable: ${BACKUP_DIR}" >&2
  exit 1
fi

TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP_FILE="${BACKUP_PREFIX}-${TIMESTAMP}.${EXT}"
BACKUP_PATH="${BACKUP_DIR%/}/${BACKUP_FILE}"
TMP_PATH="${BACKUP_PATH}.tmp.$$"
CHECKSUM_PATH="${BACKUP_PATH}.sha256"
META_PATH="${BACKUP_PATH}.meta.json"

cleanup_tmp() {
  rm -f "${TMP_PATH}"
}
trap cleanup_tmp EXIT

compute_sha256() {
  local target="$1"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "${target}" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "${target}" | awk '{print $1}'
  else
    echo "FAIL: neither sha256sum nor shasum is available" >&2
    return 1
  fi
}

prune_count="$(find "${BACKUP_DIR}" -maxdepth 1 -type f \
  \( -name "${BACKUP_PREFIX}-*.dump" -o -name "${BACKUP_PREFIX}-*.sql.gz" \) \
  -mtime "+${BACKUP_RETENTION_DAYS}" | wc -l | tr -d ' ')"

if [[ "${DRY_RUN}" == "true" ]]; then
  echo "DRY_RUN: backup target=${BACKUP_PATH} format=${BACKUP_FORMAT} retentionDays=${BACKUP_RETENTION_DAYS} eligibleForPrune=${prune_count}"
  exit 0
fi

command -v pg_dump >/dev/null 2>&1 || {
  echo "FAIL: pg_dump is not installed or not in PATH" >&2
  exit 1
}

echo "Starting database backup: file=${BACKUP_FILE} format=${BACKUP_FORMAT} dir=${BACKUP_DIR}"
if [[ "${BACKUP_FORMAT}" == "custom" ]]; then
  pg_dump --format=custom --no-owner --no-acl --dbname="${DATABASE_URL}" --file="${TMP_PATH}"
else
  command -v gzip >/dev/null 2>&1 || {
    echo "FAIL: gzip is required when BACKUP_FORMAT=plain" >&2
    exit 1
  }
  pg_dump --format=plain --no-owner --no-acl --dbname="${DATABASE_URL}" | gzip -9 > "${TMP_PATH}"
fi

if [[ ! -s "${TMP_PATH}" ]]; then
  echo "FAIL: backup archive is empty: ${TMP_PATH}" >&2
  exit 1
fi

SHA256="$(compute_sha256 "${TMP_PATH}")"
SIZE_BYTES="$(wc -c < "${TMP_PATH}" | tr -d ' ')"
mv "${TMP_PATH}" "${BACKUP_PATH}"
trap - EXIT

printf '%s  %s\n' "${SHA256}" "${BACKUP_FILE}" > "${CHECKSUM_PATH}"
cat > "${META_PATH}" <<EOF
{
  "file": "${BACKUP_FILE}",
  "format": "${BACKUP_FORMAT}",
  "createdAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "sizeBytes": ${SIZE_BYTES},
  "sha256": "${SHA256}",
  "retentionDays": ${BACKUP_RETENTION_DAYS}
}
EOF

pruned=0
while IFS= read -r expired; do
  [[ -n "${expired}" ]] || continue
  rm -f "${expired}" "${expired}.sha256" "${expired}.meta.json"
  pruned=$((pruned + 1))
done < <(find "${BACKUP_DIR}" -maxdepth 1 -type f \
  \( -name "${BACKUP_PREFIX}-*.dump" -o -name "${BACKUP_PREFIX}-*.sql.gz" \) \
  -mtime "+${BACKUP_RETENTION_DAYS}")

echo "PASS: backup created file=${BACKUP_FILE} sizeBytes=${SIZE_BYTES} sha256=${SHA256} pruned=${pruned}"
