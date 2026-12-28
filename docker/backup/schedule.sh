#!/bin/sh
# Runs backup.sh every day at BACKUP_HOUR, Vietnam time.
set -eu

echo "Backups run every day at ${BACKUP_HOUR}:00 ($TZ)."
while true; do
  # The hour as a plain number: "08" would be read as octal
  now=$(($(date +%-H) * 3600 + $(date +%-M) * 60 + $(date +%-S)))
  wait=$((BACKUP_HOUR * 3600 - now))
  if [ "$wait" -le 0 ]; then wait=$((wait + 86400)); fi
  sleep "$wait"
  backup.sh || echo "BACKUP FAILED at $(date)" >&2
done
