# Database Backup & Disaster Recovery Runbook (NFR-011)

This runbook documents the backup schedule, retention policy, and recovery objectives for TesyPilot AI PostgreSQL data.

## Recovery Objectives

| Metric | Target | Verification |
| --- | --- | --- |
| **Backup Frequency** | At least daily (every **24 hours**) | `BACKUP_SCHEDULE_INTERVAL_HOURS=24` |
| **Recovery Point Objective (RPO)** | **≤ 24 hours** | `BACKUP_RPO_HOURS=24` |
| **Recovery Time Objective (RTO)** | **≤ 4 hours** | `BACKUP_RTO_HOURS=4` |
| **Minimum Retention** | 14 days (configurable) | `BACKUP_RETENTION_DAYS` |

## Backup Procedure

Automated daily backups run `db/backup/backup.sh` with a SHA-256 checksum sidecar (`.sha256`):

```bash
export DATABASE_URL="postgresql://<user>:<password>@<host>:5432/<db>"
export BACKUP_DIR="/var/backups/teatpilot"
export BACKUP_RETENTION_DAYS=14
./db/backup/backup.sh
```

Dry-run verification:

```bash
./db/backup/backup.sh --dry-run
```

## Restore Procedure (Target RTO: ≤ 4 hours)

1. Provision or select a clean PostgreSQL 16 target database instance (~30 min).
2. Retrieve the latest verified backup archive (`*.dump` or `*.sql.gz`) and matching `.sha256` checksum (~15 min).
3. Verify archive integrity before restoring:
   ```bash
   ./db/backup/restore.sh --verify-only /var/backups/teatpilot/<archive>.dump
   ```
4. Restore the database:
   ```bash
   DATABASE_URL="postgresql://<user>:<password>@<target-host>:5432/<db>" \
     ./db/backup/restore.sh /var/backups/teatpilot/<archive>.dump
   ```
5. Verify API health, migrations, and compliance endpoints:
   ```bash
   curl -fsS https://<api-host>/api/v1/health/backup
   curl -fsS https://<api-host>/api/v1/health/nfr
   ```
6. Re-enable traffic and record verification timestamp in `backup_records`.
