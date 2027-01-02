#!/bin/sh
# Restores from /backups. Needs the private key at /key.txt.
# Never overwrites: the target database or folder must be empty.
#
#   restore.sh dump  <file.dump.age>           into $PGDATABASE on $PGHOST
#   restore.sh files <file.tar.gz.age>         into /lab-files
#   restore.sh point <file.tar.gz.age> [time]  into /pgdata, up to a moment such
#                                              as "2026-12-28 09:30:00+07"
set -eu
set -o pipefail

decrypt() { age -d -i /key.txt "$1"; }
must_be_empty() {
  if [ -n "$(ls -A "$1")" ]; then echo "$1 is not empty, stopped." >&2; exit 1; fi
}

case ${1:-} in
  dump)
    tables=$(psql -qAtc "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")
    if [ "$tables" != 0 ]; then
      echo "$PGDATABASE already has $tables tables, stopped." >&2
      exit 1
    fi
    decrypt "$2" | pg_restore --no-owner --exit-on-error --single-transaction --dbname="$PGDATABASE"
    ;;
  files)
    must_be_empty /lab-files
    decrypt "$2" | tar -C /lab-files -xzf -
    ;;
  point)
    must_be_empty /pgdata
    decrypt "$2" | tar -C /pgdata -xzf -
    # Decrypted up front: the server then needs neither age nor the key
    mkdir /pgdata/wal-restore
    for file in /backups/wal/*.gz.age; do
      if [ -e "$file" ]; then
        decrypt "$file" | gunzip > "/pgdata/wal-restore/$(basename "$file" .gz.age)"
      fi
    done
    {
      # The backup server settings include archiving; the restored copy must not
      echo "archive_mode = off"
      echo "restore_command = 'cp \"\$PGDATA/wal-restore/%f\" \"%p\"'"
      if [ -n "${3:-}" ]; then
        echo "recovery_target_time = '$3'"
        echo "recovery_target_action = 'promote'"
      fi
    } >> /pgdata/postgresql.auto.conf
    touch /pgdata/recovery.signal
    chown -R 70:70 /pgdata
    chmod 700 /pgdata
    ;;
  *)
    sed -n '2,8s/^# \{0,1\}//p' "$0"
    exit 1
    ;;
esac
echo "Restored."
