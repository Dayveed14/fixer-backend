#!/usr/bin/env bash
# =====================================================================
# Backs up the Fixer database to backups/<db>-<UTC timestamp>.sql.gz
# with a .sha256 next to it.
#
#   npm run db:backup                      # uses DB_* from .env / env
#   BACKUP_DIR=/mnt/backups npm run db:backup
#
# The live site is never locked. It tries, in order:
#   1. one snapshot of every table (--single-transaction): MySQL, MariaDB
#   2. TiDB's own snapshot. TiDB fails step 1 with "SAVEPOINT sp does not
#      exist" (https://github.com/pingcap/tidb/issues/74398)
#   3. one table after another. A booking saved during those few seconds
#      could be in one table and not another.
# Keep copies off the server (e.g. the
# GitHub Actions artifact, S3, Google Drive) — see docs/OPERATIONS.md.
# =====================================================================
set -euo pipefail
cd "$(dirname "$0")/.."

# Load .env if present (only DB_* lines).
if [[ -f .env ]]; then
  set -a; source <(grep -E '^DB_[A-Z_]+=' .env); set +a
fi

: "${DB_HOST:?DB_HOST is required}"
: "${DB_USER:?DB_USER is required}"
: "${DB_NAME:?DB_NAME is required}"
DB_PORT="${DB_PORT:-3306}"
BACKUP_DIR="${BACKUP_DIR:-backups}"
mkdir -p "$BACKUP_DIR"

DUMP=$(command -v mysqldump || command -v mariadb-dump)
SSL_ARGS=()
if [[ "${DB_SSL:-true}" != "false" ]]; then
  # MySQL 8 client: --ssl-mode; MariaDB client: --ssl
  if "$DUMP" --help 2>/dev/null | grep -q -- '--ssl-mode'; then SSL_ARGS=(--ssl-mode=REQUIRED); else SSL_ARGS=(--ssl); fi
fi

STAMP=$(date -u +%Y%m%dT%H%M%SZ)
FILE="$BACKUP_DIR/${DB_NAME}-${STAMP}.sql.gz"

HELP=$("$DUMP" --help 2>/dev/null || true)
supports() { grep -q -- "$1" <<<"$HELP"; }

COMMON=(--quick --routines --triggers)
if supports --set-gtid-purged; then COMMON+=(--set-gtid-purged=OFF); fi
if supports --column-statistics; then COMMON+=(--column-statistics=0); fi
if supports --no-tablespaces; then COMMON+=(--no-tablespaces); fi

ERRORS=$(mktemp)
trap 'rm -f "$ERRORS"' EXIT

# attempt <name> <options…>: true if it wrote a complete backup.
attempt() {
  local name=$1; shift
  echo "== $name" >> "$ERRORS"
  if MYSQL_PWD="${DB_PASSWORD:-}" "$DUMP" \
       -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" "${SSL_ARGS[@]}" \
       "${COMMON[@]}" "$@" "$DB_NAME" 2>> "$ERRORS" | gzip -9 > "$FILE" \
     && gzip -dc "$FILE" | tail -n 3 | grep "Dump completed" > /dev/null \
     && gzip -dc "$FILE" | grep "^CREATE TABLE" > /dev/null; then
    echo "Backed up using: $name" >&2
    return 0
  fi
  rm -f "$FILE" # stopped early: never keep half a backup
  return 1
}

tidb_snapshot() {
  supports --init-command || { echo "== TiDB snapshot: not supported by this mysqldump" >> "$ERRORS"; return 1; }
  attempt "TiDB snapshot" --skip-lock-tables --init-command="SET SESSION tidb_snapshot = NOW(6)"
}

if ! attempt "single snapshot, with events" --single-transaction --events \
  && ! attempt "single snapshot" --single-transaction \
  && ! tidb_snapshot \
  && ! attempt "table by table" --skip-lock-tables; then
  echo "The backup failed. What the database said:" >&2
  cat "$ERRORS" >&2
  exit 1
fi

sha256sum "$FILE" > "$FILE.sha256"
echo "$FILE"
