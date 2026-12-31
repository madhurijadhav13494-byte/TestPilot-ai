#!/usr/bin/env bash
set -euo pipefail

VERIFY_ONLY="false"
BACKUP_PATH=""

for arg in "$@"; do
  case "${arg}" in
    --verify-only)
      VERIFY_ONLY="true"
      ;;
    -h|--help)
      echo "Usage: restore.sh [--verify-only] <backup-file>"
      echo "Env: DATABASE_URL (required unless --verify-only)"
      exit 0
      ;;
    -*)
      echo "FAIL: unknown option '${arg}'" >&2
      exit 1
      ;;
    *)
      if [[ -n "${BACKUP_PATH}" ]]; then
        echo "FAIL: unexpected extra argument '${arg}'" >&2
        exit 1
      fi
      BACKUP_PATH="${arg}"
      ;;
  esac
done

if [[ -z "${BACKUP_PATH}" ]]; then
  echo "FAIL: backup file path is required" >&2
  exit 1
fi

if [[ ! -f "${BACKUP_PATH}" || ! -s "${BACKUP_PATH}" ]]; then
  echo "FAIL: backup file does not exist or is empty: ${BACKUP_PATH}" >&2
  exit 1
fi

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

CHECKSUM_PATH="${BACKUP_PATH}.sha256"
if [[ -f "${CHECKSUM_PATH}" ]]; then
  expected="$(awk '{print $1}' "${CHECKSUM_PATH}" | head -n 1)"
  actual="$(compute_sha256 "${BACKUP_PATH}")"
  if [[ -z "${expected}" || "${expected}" != "${actual}" ]]; then
    echo "FAIL: checksum mismatch for ${BACKUP_PATH} (expected=${expected}, actual=${actual})" >&2
    exit 1
  fi
  echo "Verified SHA-256 checksum for ${BACKUP_PATH}"
fi

if [[ "${BACKUP_PATH}" == *.sql.gz ]]; then
  FORMAT="plain"
else
  FORMAT="custom"
fi

if [[ "${VERIFY_ONLY}" == "true" ]]; then
  if [[ "${FORMAT}" == "plain" ]]; then
    command -v gzip >/dev/null 2>&1 || { echo "FAIL: gzip is required to verify ${BACKUP_PATH}" >&2; exit 1; }
    gzip -t "${BACKUP_PATH}"
  else
    command -v pg_restore >/dev/null 2>&1 || { echo "FAIL: pg_restore is required to verify ${BACKUP_PATH}" >&2; exit 1; }
    pg_restore --list "${BACKUP_PATH}" >/dev/null
  fi
  echo "PASS: backup archive verified: ${BACKUP_PATH}"
  exit 0
fi

DATABASE_URL="${DATABASE_URL:-}"
if [[ -z "${DATABASE_URL}" ]]; then
  echo "FAIL: DATABASE_URL is required for restore" >&2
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

if [[ "${FORMAT}" == "plain" ]]; then
  command -v psql >/dev/null 2>&1 || { echo "FAIL: psql is not installed or not in PATH" >&2; exit 1; }
  command -v gzip >/dev/null 2>&1 || { echo "FAIL: gzip is not installed or not in PATH" >&2; exit 1; }
  gzip -dc "${BACKUP_PATH}" | psql --set ON_ERROR_STOP=1 --dbname="${DATABASE_URL}"
else
  command -v pg_restore >/dev/null 2>&1 || { echo "FAIL: pg_restore is not installed or not in PATH" >&2; exit 1; }
  pg_restore --clean --if-exists --no-owner --no-acl --dbname="${DATABASE_URL}" "${BACKUP_PATH}"
fi

echo "PASS: database restored from ${BACKUP_PATH}"
