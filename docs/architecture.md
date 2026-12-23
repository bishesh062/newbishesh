# Architecture

## Overview

A MERN application in one repository with two npm workspaces:

```
Browser (React SPA, PWA-ready)
   │  HTTPS, JSON, short-lived bearer token + http-only refresh cookie
   ▼
Reverse proxy (Caddy in docker-compose: TLS, compression)
   ▼
API process (Express 5)  ── serves /api and, optionally, the built web app
   │                        │
   │ Mongoose
   ▼
MongoDB  (data, uploaded files in GridFS, shared rate-limit counters)
   ▲
   │  job queue (jobs collection), heartbeats
Worker process (same code base, src/worker.js): email, push, reminders, announcements
   │
   ▼
External services, all optional and server-side only: SMTP / Resend, Web Push,
OpenStreetMap (Nominatim, Overpass, OSRM) or Google Maps Platform
```

There is no microservice split and no message broker: one API process, one worker process and
MongoDB. MongoDB also holds the job queue, so nothing else needs to run. That is enough for the
expected load of a first deployment and keeps operations simple.

## Repository layout

```
server/
  src/
    app.js            Express app: security headers, CORS, body limits, sanitising, rate limit, routes
    server.js         starts the HTTP server (and the in-process worker when RUN_JOBS_IN_PROCESS=true)
    worker.js         background worker on its own
    routes.js         mounts every module under /api; health, readiness, OpenAPI
    config/           env (validated with Zod), logger (pino), db, models loader
    common/           errors, validation helpers, permissions, middleware, OpenAPI generator
    modules/<name>/   one folder per domain: model, validators, service, routes
    seed/             labelled demo data
  scripts/            create-admin, seed, db-indexes, db-reference, dev-db, vapid-keys
  tests/              Vitest: unit, integration (supertest + in-memory MongoDB)
client/
  src/
    pages/<area>/     public, auth, patient, doctor, org (hospital/pharmacy), admin, care, account
    components/       shared UI (ui/), feature components
    layouts/ routes/  portal layouts and route guards
    services/         API client (fetch wrapper with token refresh)
    hooks/ context/   TanStack Query hooks, auth context
e2e/                  Playwright tests and their test backend
deploy/               Caddyfile, production env template
docs/                 this documentation
```

## Server modules

Each module keeps its data model, input validation (Zod), business rules (service) and HTTP routes
together. Routes only parse input, check access and call the service.

| Area | Modules |
|---|---|
| Accounts | `auth` (registration, sign-in, sessions, email verification, password reset), `users`, `audit` |
| Organisations | `organizations` (hospitals and pharmacies, memberships, permissions), `affiliations`, `directory` |
| Clinical | `practitioners`, `appointments`, `consultations`, `prescriptions`, `records`, `consents`, `patients`, `medications` (reminders) |
| Triage | `symptoms` (rule-based assessment), `emergency` (contacts, nearby hospitals) |
| Pharmacy | `medicines`, `inventory`, `orders` |
| Other | `expenses`, `maps`, `content` (health articles), `announcements`, `notifications`, `files`, `jobs`, `admin`, `care` |

## Requests

1. `requestContext` gives every request an id (returned as `X-Request-Id` and in error bodies) and
   logs one line when it finishes: method, path without query string, status and duration. Bodies,
   headers and query strings are never logged.
2. `helmet` security headers, CORS restricted to `CORS_ORIGINS`, JSON bodies up to 200 kB.
3. `sanitizeBody` drops keys starting with `$` and prototype keys (`__proto__`, `constructor`).
4. A per-IP rate limit on `/api` (300 a minute), with stricter limits on sign-in, emails and map
   searches.
5. Route middleware: `authenticate` (bearer token), `requireRole`, organisation permission
   checks, `validate` (Zod schemas for body, query and params) and upload checks (file content
   sniffed, not trusted from the name).
6. The service applies the business rules and ownership checks (a patient sees only their own
   records; organisations are isolated from each other).
7. Errors become `{ error: { code, message, requestId, details? } }`. Unexpected errors are logged
   with their stack and return a generic message.

See [security.md](security.md) for the access model and [api-documentation.md](api-documentation.md)
for the conventions.

## Background jobs

Work that must not slow down a request, or that runs on a schedule, goes into the `jobs`
collection: emails, push notifications, announcement fan-out, medication reminders and missed-dose
checks. The worker claims jobs atomically, retries failures with back-off, recovers jobs left
running by a crashed worker and records a heartbeat every 30 seconds.

- Development: the worker runs inside the API (`RUN_JOBS_IN_PROCESS=true`).
- Production: run it as its own process (`node src/worker.js`); docker-compose does this.
- `GET /api/health/ready` returns 503 when no worker has reported in the last two minutes, and
  the admin **System status** page shows queue depth, failures and delivery results.

## Web app

- React 19 with React Router; TanStack Query caches server data; Tailwind for styling.
- The access token is kept in memory only. On a reload the app calls `POST /api/auth/refresh`,
  which reads the http-only refresh cookie (scoped to `/api/auth`) and rotates it.
- Each portal (patient, doctor, organisation, admin) has its own layout and route guard. Guards
  only shape the interface: every permission is checked again on the server.
- The emergency page is part of the main bundle and needs neither sign-in nor the network to show
  its first-aid guidance.
- Leaflet draws maps with tiles from `VITE_MAP_TILE_URL` (OpenStreetMap by default). All searches go through the API, so no provider key
  reaches the browser.

## Configuration

All server configuration comes from environment variables, validated once at start-up
(`server/src/config/env.js`). In production the server refuses to start with a weak JWT secret,
insecure cookies, the console email provider, a missing database address or a non-https site
address. Templates: `server/.env.example` (development), `deploy/production.env.example`
(docker-compose) and `client/.env.example` (build settings, never secrets).

## Scaling

The design starts with one API process and one worker. State that several API processes must
share is kept in MongoDB, so no process holds anything the others need:

- **File storage** – uploads are stored in MongoDB GridFS (bucket `uploads`, the default
  `STORAGE_DRIVER=gridfs`), so every API process sees the same files and a database backup
  includes them. The `local` driver (a disk directory) remains for development; files saved with
  it stay readable after switching, and `npm run storage:migrate -w server` copies them into
  GridFS, checking each file's SHA-256 first. GridFS suits documents of a few megabytes; for very
  large volumes an S3-compatible driver can be added in `server/src/modules/files/storage.js`.
- **Rate limits** – counters live in the `ratelimitcounters` collection (`RATE_LIMIT_STORE=mongo`,
  the default). Client addresses are stored only as SHA-256 hashes, an expiry index removes old
  windows, and if MongoDB cannot be reached requests are let through and a warning is logged
  rather than refusing everyone.
- **Map caches** – in memory per process; this costs extra upstream requests but stays
  correct.
- Running several API processes has **not** been tested beyond the shared-counter and GridFS
  integration tests.
- **Workers** – several workers are safe: jobs are claimed atomically.
- **Database** – use a MongoDB replica set (MongoDB Atlas, or three self-hosted members) for
  failover and backups without downtime. Indexes are declared in the models and built at deploy
  time with `npm run db:indexes -w server`.

None of this is needed for a single-server deployment.
