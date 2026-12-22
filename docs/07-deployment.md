# Deployment

`compose.yml` runs the whole system on one Linux server: Caddy (HTTPS), web, API, worker, PostgreSQL and Redis. Only Caddy is reachable from outside.

## You need

- A server with 2 CPUs, 4 GB of memory and an encrypted disk, with Docker Engine and Compose v2.24 or later
- A host name that points at it, with ports 80 and 443 open. Caddy gets the certificate itself
- The server's clock kept right by its time service (the default on most systems), because two-factor codes depend on it
- An SMTP account, for reminders and password links
- A second place for backups

## First installation

```sh
git clone <repository> && cd <folder>
infrastructure/scripts/init-env.sh erp.example.com you@example.com   # writes .env with new secrets
```

1. **Copy `ENCRYPTION_KEY` from `.env` to a password manager.** Without it, uploaded files, staff bank details and backups cannot be read again by anyone.
2. Fill in the `SMTP_…` values in `.env`.
3. Start it and create the first administrator:

```sh
docker compose up -d --build --wait
docker compose run --rm seed        # prints a temporary password once
```

4. Open `https://erp.example.com`, sign in, and follow the [administrator guide](08-administrator-guide.md).

For a trial with a fictional firm instead of an empty system, run this on an empty database. Its passwords are public, so never do it on a server that will hold real data:

```sh
docker compose run --rm -e ALLOW_DEMO_DATA=true seed node dist/seed/seed.js --demo
```

## File storage

By default files are kept in a Docker volume, encrypted by the application. To use an S3-compatible service instead, create a **private** bucket and set `STORAGE_DRIVER=s3` with the `S3_…` values before anyone uploads. Set `S3_SSE=true` if the service supports it, because the application does not encrypt documents itself there. Existing files are not moved when you change the driver.

## Updates

```sh
docker compose exec -T worker node dist/backup.js      # a fresh database backup
infrastructure/scripts/backup.sh /mnt/offsite          # a copy of everything, off this server
git pull && docker compose up -d --build --wait
```

Migrations run before the new version starts. To go back, check out the previous version and, if the update changed the database, restore the backup taken before it.

## Backups

The worker backs up the database every day (Settings, Security and backups): a `pg_dump`, encrypted, with a checksum, kept for the number of days you choose. "Back up now" on the Backups page does it at once.

Those copies sit in file storage. If that is the server's own disk, they are lost with the server, so copy them off it daily:

```cron
30 2 * * * /srv/erp/infrastructure/scripts/backup.sh /mnt/offsite
```

This takes uploaded files and database backups together. It does not delete old copies.

## Recovery

**Restore the database on the same server.** Nothing is overwritten: the backup goes into a new database, which you then switch to.

```sh
infrastructure/scripts/restore.sh backups/2026-01-31T01-00-00-000Z.dump.enc   # or a file downloaded from the Backups page
# it prints the POSTGRES_DB value to put in .env
docker compose up -d
```

**Rebuild on a new server.**

1. Install as above, but put your saved `ENCRYPTION_KEY` in `.env` in place of the new one. Do not run the seed.
2. `docker compose up -d --build --wait`
3. Put the files back: `docker compose exec -T worker tar -C /data -xf - < files-….tar`
4. Restore the newest database backup as above. `docker compose exec worker ls /data/backups` lists them.

Practise this once before going live and twice a year after that. A backup that has never been restored is a guess.

## Watching it

- `docker compose ps` shows the health of each service, and `docker compose logs api` its log as JSON with a request ID on every line. Passwords, tokens and cookies are not logged.
- `GET /api/v1/health` answers 200 while the API can reach its database. Point an uptime monitor at it.
- Settings, Connections shows email, storage and queue state. Backups and Automation show the last result of each run.

## Without Compose

Any host that runs containers works. You need the two images, PostgreSQL 16, Redis with `maxmemory-policy noeviction`, and a proxy that sends `/api/*` to the API and the rest to the web app **on the same host name**. Set `TRUST_PROXY` to the number of proxies in front of the API. Run `node_modules/.bin/prisma migrate deploy` before each new version. Run one worker. The request limiter counts per API process, so with several API containers put a shared limit at the proxy too. If PostgreSQL is not on a private network, add `?sslmode=verify-full` to `DATABASE_URL`.
