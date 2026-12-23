# Deployment

How to run the platform on a server with HTTPS, and how to set up each outside service.

> **Status: partly verified.** The Docker image builds in CI (GitHub Actions, first passed on
> 17 Dec 2026) and refuses to start with an unsafe configuration. `docker-compose.yml`, Caddy, HTTPS
> and the steps below have **not** been run on a real server yet. The production mode itself was tested
> without Docker: built web app served by the API, separate worker, secure cookies, security
> headers, readiness check. The Dockerfile's install and build commands were also replayed outside
> Docker and work. Expect to fix small problems on the first real deployment, and do not
> store real patient data until [security.md](security.md#production-checklist) is complete.

## What runs in production

| Piece | What it is | Notes |
|---|---|---|
| API | `node src/server.js` from the Docker image | Serves `/api` **and** the built web app from the same origin. |
| Worker | `node src/worker.js`, same image | Sends email and push, runs reminders and announcements. Without it nothing is sent. |
| MongoDB 8 | `mongo` container, or MongoDB Atlas | Not reachable from the internet. Also holds uploaded documents (GridFS) and rate-limit counters. |
| Reverse proxy | Caddy | HTTPS certificates from Let's Encrypt, compression. |

The web app always calls `/api` on its own origin, so pages and API must share one origin. The
simplest way is the one used here: the API serves the web app (`CLIENT_DIST_DIR`). If you host the
static files elsewhere (a CDN or static host), that host must forward `/api/*` to the API.

Start with **one** API container. Uploaded files and rate-limit counters are kept in MongoDB, so
more containers share them, but running several has not been tested; see
[architecture.md](architecture.md#scaling). If you are upgrading an installation that stored files
on disk (`STORAGE_DRIVER=local`), keep that volume mounted, run
`docker compose run --rm api node scripts/storage-migrate.js --dry-run`, then without `--dry-run`,
and only then remove the volume.

## Option A: one server with Docker Compose (recommended start)

A small Linux VM is enough to start (2 vCPU, 4 GB RAM, 40 GB disk, Ubuntu LTS), with Docker
Engine and the Compose plugin installed. Choose a provider and region that fit your data
residency decision ([security.md](security.md#open-items)).

### 1. Domain and firewall

1. Create a DNS `A` record (and `AAAA` for IPv6) for your domain, e.g. `health.example.org`,
   pointing at the server.
2. Allow inbound TCP 22 (SSH, preferably from your address only), 80 and 443, and UDP 443.
   Block everything else, including 27017.

### 2. Configuration

```bash
git clone <your repository> healthcare && cd healthcare
cp deploy/production.env.example deploy/production.env
chmod 600 deploy/production.env
```

Fill in every value marked `CHANGE` in `deploy/production.env` (git-ignored):

- `DOMAIN`, `CLIENT_URL`, `CORS_ORIGINS`: your domain (`https://` for the last two).
- `APP_NAME` and `EMAIL_FROM`: your product name ("Sahayog Health" is a placeholder).
- `JWT_ACCESS_SECRET`: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.
- `MFA_ENCRYPTION_KEY`: `openssl rand -base64 32`. It encrypts two-factor secrets; store a copy
  with your other secrets, because without it nobody can use their authenticator app.
- `MONGO_INITDB_ROOT_PASSWORD` and the same password in `MONGODB_URI` (URL-encode special
  characters, or use letters and digits only).
- Email settings (see [Email](#email)).

The server checks everything at start-up and refuses unsafe production values.

The web app's name is fixed when the image is built:
`docker compose build --build-arg VITE_APP_NAME="…"`. The contact address and the text of the
About, How it works, Contact, Privacy and Terms pages are stored in MongoDB and edited after
deployment in **Admin → Site pages**.

### 3. First start

```bash
docker compose build
docker compose up -d mongo
docker compose run --rm api node scripts/db-indexes.js        # create indexes
docker compose up -d                                          # api, worker, caddy
docker compose run --rm api node scripts/create-admin.js --email you@your-domain.org
```

Caddy requests the certificate on first contact; this needs DNS to resolve and ports 80/443 open.
Then check:

```bash
curl -fsS https://health.example.org/api/health          # {"status":"ok",...}
curl -fsS https://health.example.org/api/health/ready    # 200 once the worker has reported in
docker compose logs -f api worker
```

Sign in as the Super Admin and open **System status**: it lists what still needs attention (email,
push, maps, emergency numbers, safety content).

### 4. Database user (recommended)

The template connects as the MongoDB root user, which is simplest but broader than needed. Create
an application user and switch `MONGODB_URI` to it:

```bash
docker compose exec mongo mongosh -u root -p --authenticationDatabase admin --eval '
  db.getSiblingDB("healthcare").createUser({ user: "app", pwd: passwordPrompt(),
    roles: [{ role: "readWrite", db: "healthcare" }] })'
# MONGODB_URI=mongodb://app:<password>@mongo:27017/healthcare?authSource=healthcare
docker compose up -d api worker
```

MongoDB's `readWrite` role includes creating collections and indexes, so `db-indexes.js` works
with this user too.

### 5. Updates and rollback

```bash
git pull
docker compose build
docker compose run --rm api node scripts/db-indexes.js
docker compose up -d
```

Take a backup first ([backup.md](backup.md)). To roll back, check out the previous commit and
run the same commands. Schema changes so far only add fields, so older code can read newer data;
check the release notes of a change before rolling back over it.

### 6. Logs and monitoring

- Logs are JSON lines (pino) on stdout: `docker compose logs api worker`. Configure Docker's log
  rotation (`/etc/docker/daemon.json`: `"log-opts": {"max-size": "20m", "max-file": "5"}`) or ship
  them to a log service. Every error line carries the `requestId` users see in error messages.
- Point an uptime monitor at `https://<domain>/api/health/ready` (every 1–5 minutes; alert on
  non-200). It fails when the database is unreachable or no worker is running.
- The admin **System status** page shows the job queue, failed jobs, email and push delivery,
  and settings that need attention.
- Error tracking services (such as Sentry) are not integrated. If you add one, scrub request
  bodies and never send health data.

## Option B: MongoDB Atlas instead of the mongo container

1. Create a project and a cluster (a dedicated tier for real data; choose the region
   deliberately). Turn on backups.
2. **Database Access:** add a user with `readWrite` on `healthcare`. **Network Access:** allow only
   your server's public IP.
3. Copy the `mongodb+srv://…` connection string into `MONGODB_URI` (with `/healthcare` as the
   database) and remove the `mongo` service and the `MONGO_INITDB_*` lines.
4. Run `db-indexes.js` as above.

## Option C: a platform service (Render, Railway, Fly.io, …)

Not tested. In general:

- One **web service** built from the `Dockerfile`, with the variables from
  `deploy/production.env.example` set in the platform's secret settings, `TRUST_PROXY=1` and
  health check path `/api/health`.
- One **background worker** from the same image with the command `node src/worker.js` and
  `RUN_JOBS_IN_PROCESS=false` on both.
- No persistent disk is needed: uploaded documents are stored in MongoDB (GridFS). Do not set
  `STORAGE_DRIVER=local` on a platform without one, or uploads disappear on every deploy.
- MongoDB Atlas for the database.
- Run `node scripts/db-indexes.js` as a release or pre-deploy command.

Alternatively, use `RUN_JOBS_IN_PROCESS=true` with a single web service if the platform cannot run
a worker; reminders then stop whenever the web service sleeps.

## Without Docker

On a server with Node 20.19+ and a reverse proxy: `npm ci`, `npm run build`, set the variables
from `server/.env.example` (with `NODE_ENV=production`, `CLIENT_DIST_DIR=../client/dist`,
`RUN_JOBS_IN_PROCESS=false`), run `npm run db:indexes -w server`, then keep `npm start -w server`
and `npm run worker -w server` running under systemd or another supervisor.

## External services

Each is optional except email. When one is not configured, the app says so plainly; nothing
pretends to work.

### Email

Needed for email verification, password reset and notification emails. Production refuses the
console provider.

- **SMTP** (any provider, or your organisation's mail server): `EMAIL_PROVIDER=smtp`,
  `SMTP_HOST`, `SMTP_PORT` (587 with `SMTP_SECURE=false` for STARTTLS, or 465 with `true`),
  `SMTP_USER`, `SMTP_PASS`.
- **Resend:** create an account, verify your sending domain, create an API key with sending access
  only: `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`.
- Either way: `EMAIL_FROM` must use a domain you have verified, with SPF, DKIM and DMARC records
  set in DNS as the provider describes. Check sending limits before publishing announcements to
  many users.
- Test it: **System status → Send test email**, which follows the job to the provider's answer.

Live delivery has not been tested with either provider.

### Browser push

`npm run vapid-keys -w server` (or `docker compose run --rm api node scripts/generate-vapid-keys.js`)
prints `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`; set `VAPID_SUBJECT` to a `mailto:` address you
read. Keep the same keys for the life of the deployment: changing them invalidates every
subscription. Push needs HTTPS. Live delivery has not been tested. See
[notifications.md](notifications.md).

### Maps

`MAPS_PROVIDER=none` is the safe production default: only hospitals verified on the platform are
listed. To add map search ([maps.md](maps.md)):

- **OpenStreetMap:** the public Nominatim, Overpass and OSRM servers do not allow production
  traffic. Run your own (or use a commercial host), set `NOMINATIM_URL`, `OVERPASS_URL`,
  `OSRM_URL`, and set `OSM_USER_AGENT` to your app name and a contact URL.
- **Google Maps Platform:** create a billing-enabled project, enable Places API (New) and Routes
  API only, create a server key restricted to those two APIs and your server's IP, set quotas and
  budget alerts, then `MAPS_PROVIDER=google` and `GOOGLE_MAPS_SERVER_API_KEY`. Never tested live.
- **Map tiles:** the web app loads tiles from `tile.openstreetmap.org`, whose
  [tile usage policy](https://operations.osmfoundation.org/policies/tiles/) forbids heavy use.
  For real traffic use a tile provider or your own tile server: build the image with
  `--build-arg VITE_MAP_TILE_URL=https://tiles.example.com/{z}/{x}/{y}.png` (and
  `VITE_MAP_TILE_ATTRIBUTION` as the provider requires), and set `MAP_TILE_ORIGIN` to the same
  origin so the Content Security Policy allows the tiles.

### SMS

No SMS provider is integrated (`SMS_PROVIDER=none`).

## After deploying

1. Create the Super Admin, and only the admin accounts you need.
2. Add **verified** emergency numbers (Admin → Emergency contacts), each checked against an
   official source. The platform ships with none.
3. Record the clinician review of the symptom rules, or keep the "unreviewed draft" notice.
4. Publish health articles only after clinician review ([health-content.md](health-content.md)).
5. Verify real doctors, hospitals and pharmacies from their documents.
6. Schedule backups and test a restore ([backup.md](backup.md)).
7. Do **not** run `npm run seed` against production; it refuses to.
