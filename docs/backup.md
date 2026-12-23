# Backup and recovery

With the default settings everything is in **MongoDB**: accounts, appointments, prescriptions,
orders, site pages, and the uploaded documents themselves (records, licences, receipts) in the
GridFS collections `uploads.files` and `uploads.chunks`. One database backup covers all of it.

Only if you set `STORAGE_DRIVER=local`, or still have files saved with it before switching
(`npm run storage:migrate -w server --dry-run` lists them), do the files live on disk in
`STORAGE_LOCAL_DIR`. Then back up that directory together with the database (the optional file
step below): a database restored without its files leaves broken documents.

> The commands below use the standard MongoDB tools (`mongodump`, `mongorestore`) and Docker. They
> have **not** been run on the development machine, which has neither. Test them on your server
> with a restore drill before relying on them.

## Targets

Decide these with whoever is responsible for the service; the suggestions are a starting point.

| | Suggested |
|---|---|
| How often | Daily, plus before every update |
| Kept | 7 daily, 4 weekly, 12 monthly |
| Where | Off the server, in another location (object storage in another region or provider) |
| Protection | Encrypted before it leaves the server; storage bucket private, versioned or write-once |
| Restore test | Every 3 months, and after any change to this procedure |
| Acceptable loss | Up to 24 hours with daily backups. Shorter needs Atlas continuous backup or a replica set with point-in-time recovery. |

Backups contain health information. Treat them like the live database: encrypted, access limited
to named operators, deleted when past retention.

## MongoDB Atlas

Use Atlas's own backups (cloud backup with point-in-time restore on dedicated tiers): set the
schedule and retention in the cluster's **Backup** settings and run a test restore into a separate
cluster. Uploaded files are included, because they are stored in the database.

## Docker Compose (self-hosted MongoDB)

### Back up

Save as `backup.sh` in the repository folder on the server and run it as root (or a user in the
`docker` group). The mongo container already has `MONGO_INITDB_ROOT_PASSWORD` from
`deploy/production.env`.

```bash
#!/usr/bin/env bash
set -euo pipefail
stamp=$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p backups && chmod 700 backups

# 1. Database: one compressed archive, consistent per collection
docker compose exec -T mongo sh -c \
  'mongodump --username root --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin \
     --db healthcare --archive --gzip' > "backups/db-$stamp.archive.gz"

# 2. Encrypt before copying it anywhere (age, gpg or your storage's client-side encryption)
age -r <your-public-key> -o "backups/db-$stamp.archive.gz.age" "backups/db-$stamp.archive.gz"
rm "backups/db-$stamp.archive.gz"

# 3. Copy off the server (rclone, aws s3 cp, restic, ...), then prune old local copies
```

**Only with `STORAGE_DRIVER=local`:** the compose file has no storage volume any more, so first
add one (`storage:/data/storage` on `api` and `worker`). Then archive it right after the database dump, and
encrypt and copy it in the same way. Uploads made between the two steps may be in the files but
not the database; that is harmless (orphan files), whereas the reverse would not be.

```bash
docker compose run --rm --no-deps --user root -v "$PWD/backups:/backups" --entrypoint sh api \
  -c "tar -czf /backups/files-$stamp.tar.gz -C /data/storage ."
```

Schedule it with cron or a systemd timer, for example daily at 02:30 Nepal time (20:45 UTC):

```
45 20 * * * cd /srv/healthcare && ./backup.sh >> /var/log/healthcare-backup.log 2>&1
```

Alert someone when the job fails or when no new backup has arrived off-site for 26 hours.

A tool such as [restic](https://restic.net/) can replace steps 3–4: it encrypts, de-duplicates,
prunes by retention policy and copies to most storage services.

### Restore

```bash
# decrypt first, then stop writers
docker compose stop api worker

docker compose exec -T mongo sh -c \
  'mongorestore --username root --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin \
     --nsInclude "healthcare.*" --drop --archive --gzip' < backups/db-<stamp>.archive.gz

# only with STORAGE_DRIVER=local: restore the file archive too
# docker compose run --rm --no-deps --user root -v "$PWD/backups:/backups" --entrypoint sh api \
#   -c "find /data/storage -mindepth 1 -delete && tar -xzf /backups/files-<stamp>.tar.gz -C /data/storage && chown -R node:node /data/storage"

docker compose run --rm api node scripts/db-indexes.js
docker compose up -d api worker
curl -fsS https://<domain>/api/health/ready
```

`--drop` replaces each collection with the backup copy. Everything written after the backup is
lost, so decide first whether a partial restore (one collection, into a separate database) is
better. To restore into a separate database for inspection, add
`--nsFrom "healthcare.*" --nsTo "restore_check.*"` and leave out `--drop`.

### After a restore

- Sessions in the backup are restored too: users signed in after the backup must sign in again.
- Jobs that were waiting at backup time may run again (a reminder or email sent twice). Check the
  job queue on **System status** before starting the worker if that matters.
- Record the restore (when, which backup, why) in your operations log.

## Restore drill

Every three months:

1. Pick a recent off-site backup.
2. Restore it on a separate machine or into a separate database, never over production.
3. Start the app against it; sign in with a test admin; open a patient document and a prescription
   PDF to confirm files and database match.
4. Note how long it took and anything that was unclear, and fix this page.

## Local development

The development database lives in `server/.data/db` and uploaded files in `server/storage`
(both git-ignored). They contain synthetic data only; delete the folders to start again.
