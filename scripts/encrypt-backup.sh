#!/usr/bin/env bash
# =====================================================================
# Encrypts every *.sql.gz in one folder into another (AES-256), checks
# each can be opened again, then deletes the readable copy.
#
#   BACKUP_PASSPHRASE=… bash scripts/encrypt-backup.sh plain backups
#
# Open one again:
#   BACKUP_PASSPHRASE=… bash scripts/decrypt-backup.sh file.sql.gz.enc
# =====================================================================
set -euo pipefail
: "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE is required}"
export BACKUP_PASSPHRASE
FROM=${1:?from folder}; TO=${2:?to folder}
mkdir -p "$TO"
OPTIONS=(-aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -pass env:BACKUP_PASSPHRASE)
for file in "$FROM"/*.sql.gz; do
  out="$TO/$(basename "$file").enc"
  openssl enc -salt "${OPTIONS[@]}" -in "$file" -out "$out"
  if ! openssl enc -d "${OPTIONS[@]}" -in "$out" | cmp -s - "$file"; then
    echo "The encrypted copy of $file can't be opened again" >&2
    exit 1
  fi
  rm -f "$file" "$file.sha256"
  echo "$out"
done
