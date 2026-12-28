#!/usr/bin/env bash
# Opens a backup made by encrypt-backup.sh, writing <name>.sql.gz (and its
# .sha256, which restore-db.sh checks) next to it.
#   BACKUP_PASSPHRASE=… bash scripts/decrypt-backup.sh file.sql.gz.enc
set -euo pipefail
: "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE is required}"
export BACKUP_PASSPHRASE
IN=${1:?encrypted file}; OUT=${IN%.enc}
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -pass env:BACKUP_PASSPHRASE -in "$IN" -out "$OUT"
gzip -t "$OUT"
sha256sum "$OUT" > "$OUT.sha256"
echo "$OUT"
