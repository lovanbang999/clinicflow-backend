# Backup and restore

Every night at 02:00 Vietnam time the `backup` container stores, encrypted:

| What | Kept on the server | Used for |
|---|---|---|
| Database dump | 14 days | Going back to last night |
| Lab result files | 14 days | Restoring files together with the database |
| Full copy of the database, once a week | 22 days | Starting point for "any moment" |
| WAL files (every change) | 22 days | Going to a moment between two backups |

PostgreSQL also hands over its latest changes at least every 15 minutes. These
wait, not encrypted, in the volume `sclinic_wal_archive` until the next nightly
run. If the whole server is lost, you have what was copied elsewhere last night.

## Switch it on

1. Make a key pair on your own computer, **not on the server**:

   ```bash
   docker run --rm --entrypoint age-keygen sclinic-backup:local > sclinic-backup-key.txt
   ```

   Build the image first with `docker build -t sclinic-backup:local docker/backup`.
   Keep the file in a password manager. **Without it, no backup can be opened.**

2. Put the public key (the line `# public key: age1...`) in `.env`. On the
   server, set it as the GitHub secret `BACKUP_AGE_RECIPIENT` instead.

   ```bash
   COMPOSE_FILE=docker-compose.yml:docker-compose.backup.yml
   BACKUP_AGE_RECIPIENT=age1...
   ```

3. For the copy elsewhere, connect a storage service with rclone, then set
   `BACKUP_REMOTE`, for example `BACKUP_REMOTE=drive:sclinic`:

   ```bash
   docker compose run --rm backup rclone config
   ```

   Files are only ever added there. Set an expiry rule in the storage service.

4. Start, and make the first backup now:

   ```bash
   docker compose up -d
   docker compose exec backup backup.sh
   ```

A database created before `docker/postgres/allow-replication.sh` existed needs
that line added by hand, or the weekly full copy fails:

```bash
docker compose exec postgres sh -c 'echo "host replication all all scram-sha-256" >> "$PGDATA/pg_hba.conf"; psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT pg_reload_conf()"'
```

A failed run prints `BACKUP FAILED`: `docker compose logs backup`.

## Restore on another machine

You need Docker, this repository, `sclinic-backup-key.txt` in its folder, and
the backup files in a folder `restored/` with the subfolders `dump`,
`lab-files`, `base` and `wal`.

### Last night

```bash
cp .env.example .env
docker build -t sclinic-backup:local docker/backup
docker compose up -d --wait postgres
```

Database. It must be empty, so do this before starting the backend:

```bash
docker run --rm --network sclinic-backend-net -v "$PWD/restored:/backups:ro" -v "$PWD/sclinic-backup-key.txt:/key.txt:ro" -e PGHOST=postgres -e PGUSER=sclinic -e PGPASSWORD=sclinic_dev_password -e PGDATABASE=sclinic sclinic-backup:local restore.sh dump /backups/dump/FILE.dump.age
```

Lab result files:

```bash
docker run --rm -v "$PWD/restored:/backups:ro" -v "$PWD/sclinic-backup-key.txt:/key.txt:ro" -v sclinic_lab_files:/lab-files sclinic-backup:local restore.sh files /backups/lab-files/FILE.tar.gz.age
```

Then `docker compose up -d`, log in and open a lab result.

### A moment in time

For example just before someone deleted the wrong thing. Take the newest file in
`base/` from before that moment. This fills a new volume and leaves the running
database alone:

```bash
docker run --rm -v "$PWD/restored:/backups:ro" -v "$PWD/sclinic-backup-key.txt:/key.txt:ro" -v sclinic_restored:/pgdata sclinic-backup:local restore.sh point /backups/base/FILE.tar.gz.age "2026-12-28 09:30:00+07"
```

```bash
docker run -d --name sclinic-restored -v sclinic_restored:/var/lib/postgresql/data postgres:17-alpine
```

The log says `recovery stopping before commit` and then `database system is
ready to accept connections`. Look at the data, and take what you need with
`pg_dump` from this container. Leaving the time out goes to the last change.

## Practise

Restore last night's backup on another machine every three months, and write
down the date here.

| Date | Restored | Result |
|---|---|---|
