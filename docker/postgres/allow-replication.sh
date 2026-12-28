#!/bin/sh
# Runs once, when the database is created. The image lets other containers log
# in, but not take the full copy (pg_basebackup) that backups start from.
set -e
echo 'host replication all all scram-sha-256' >> "$PGDATA/pg_hba.conf"
