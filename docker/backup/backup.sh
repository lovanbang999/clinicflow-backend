#!/bin/sh
# One backup: database dump, lab result files, full copy once a week, and the
# WAL files since the last run. Everything is encrypted with age before it is
# written. Only the public key is here, so this server cannot read its backups.
set -eu
set -o pipefail
umask 077

DIR=/backups
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
KEEP_MINUTES=$((BACKUP_KEEP_DAYS * 1440))
mkdir -p "$DIR/dump" "$DIR/lab-files" "$DIR/base" "$DIR/wal"

# Reads stdin. A file gets its final name only when it is complete.
encrypt_to() {
  age -r "$BACKUP_AGE_RECIPIENT" -o "$1.part"
  mv "$1.part" "$1"
}

echo "[$STAMP] Database dump"
pg_dump --format=custom | encrypt_to "$DIR/dump/$STAMP.dump.age"

echo "[$STAMP] Lab result files"
tar -C /lab-files -czf - . | encrypt_to "$DIR/lab-files/$STAMP.tar.gz.age"

# A full copy, the starting point for restoring to a moment in time
if [ -z "$(find "$DIR/base" -name '*.tar.gz.age' -mmin -10000)" ]; then
  echo "[$STAMP] Weekly full copy"
  pg_basebackup --pgdata=- --format=tar --wal-method=fetch --checkpoint=fast |
    gzip | encrypt_to "$DIR/base/$STAMP.tar.gz.age"
fi

# Hand over the changes made up to now, then store the finished WAL files
psql -qAtc 'SELECT pg_switch_wal()' >/dev/null
sleep 5
count=0
for file in /wal-archive/*; do
  case $file in *.tmp | '/wal-archive/*') continue ;; esac
  gzip -c "$file" | encrypt_to "$DIR/wal/$(basename "$file").gz.age"
  rm -- "$file"
  count=$((count + 1))
done
echo "[$STAMP] $count WAL files"

# Old backups go only now, after the new ones are complete. Full copies and WAL
# stay a week longer, so every kept day has a full copy before it.
find "$DIR/dump" "$DIR/lab-files" -type f -mmin "+$KEEP_MINUTES" -delete
find "$DIR/base" "$DIR/wal" -type f -mmin "+$((KEEP_MINUTES + 11520))" -delete

if [ -n "$BACKUP_REMOTE" ]; then
  echo "[$STAMP] Copy to $BACKUP_REMOTE"
  # copy, not sync: deleting here must never delete the copy elsewhere
  rclone copy --exclude '*.part' "$DIR" "$BACKUP_REMOTE"
else
  echo "[$STAMP] WARNING: BACKUP_REMOTE is empty, the only copy is on this server" >&2
fi
echo "[$STAMP] Done"
