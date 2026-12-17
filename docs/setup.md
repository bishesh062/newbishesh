# Local setup

How to run the platform on your own computer for development. For a server deployment see
[deployment.md](deployment.md).

## What you need

- **Node.js 20.19 or newer** (CI uses Node 24) and npm.
- Nothing else for a first run: `npm run db:dev` downloads and starts a local MongoDB for you.
  If you already run MongoDB (8.x recommended), point `MONGODB_URI` at it instead.
- For the browser tests only: Playwright's Chromium (`npx playwright install chromium`).

## First run

```bash
npm install                       # installs the server and client workspaces
cp server/.env.example server/.env
npm run db:dev                    # local MongoDB on port 27017, data in server/.data/db; leave it running
```

In a second terminal:

```bash
npm run create-admin -- --email you@example.org   # first Super Admin; you are asked for a password
npm run seed                                      # optional: labelled demo data (see below)
npm run dev                                       # API on http://localhost:4000/api, web app on http://localhost:5173
```

Open http://localhost:5173. The interactive API reference is at http://localhost:4000/api/docs.

`server/.env` works as copied for development. Every variable is checked at start-up by
`server/src/config/env.js`, which stops the server with a clear message when something is wrong.
The file is git-ignored: never commit it.

The client needs no `.env`. `client/.env.example` lists the three optional build settings.

## Demo data

`npm run seed` adds a small, clearly labelled demonstration set to an empty local database:

- one patient, two doctors, two hospitals, one pharmacy with stock, and six medicines;
- every record is flagged as seed data, every name starts with "Demo", and the app shows a purple
  **Demo data** badge on each one instead of a "Verified" badge;
- the six accounts use the reserved `demo.example.test` domain. The password comes from
  `SEED_PASSWORD`, or a random one is printed once.

It adds **no emergency numbers, no administrator, no phone numbers and no health articles**. Those
must come from real, checked sources.

| Command | What it does |
|---|---|
| `npm run seed` | Adds the demo set. Refuses if it already exists. |
| `npm run seed -- --reset` | Removes the demo set and adds it again. |
| `npm run seed -- --remove` | Removes only the demo set. Real records are never touched. |

The script refuses to run with `NODE_ENV=production`, and refuses a database that is not on this
computer unless you add `--allow-remote`.

## Everyday commands

| Command | What it does |
|---|---|
| `npm run dev` | API (restarts on change) and web app (hot reload) together. |
| `npm run lint` | ESLint for server, client and browser tests. |
| `npm test` | Server and client unit and integration tests (in-memory MongoDB, no setup). |
| `npm run test:e2e` | Builds the client and runs the Playwright browser tests. |
| `npm run build` | Production build of the web app into `client/dist`. |
| `npm run worker -w server` | Background worker on its own (when `RUN_JOBS_IN_PROCESS=false`). |
| `npm run db:indexes -w server` | Creates any missing database indexes and reports extra ones. |
| `npm run docs:db -w server` | Regenerates [database-reference.md](database-reference.md) from the models. |
| `npm run vapid-keys -w server` | Generates keys for browser push notifications. |

Testing is described in [testing.md](testing.md).

## Optional services in development

None of these is needed to run the app. Each one says plainly in the app when it is not set up.

- **Email** – the default `EMAIL_PROVIDER=console` prints each email (with its links) to the API's
  log and marks it "not delivered". To send real email, see
  [deployment.md](deployment.md#email).
- **Browser push** – run `npm run vapid-keys -w server` and copy the three values into
  `server/.env`. See [notifications.md](notifications.md).
- **Maps** – `MAPS_PROVIDER=osm` uses the public OpenStreetMap services, which are fine for light
  development use only. See [maps.md](maps.md).

## Production-like run on one machine

To try the production build without Docker:

```bash
npm run build
# in server/.env: NODE_ENV=production, CLIENT_DIST_DIR=../client/dist, a real JWT_ACCESS_SECRET,
# COOKIE_SECURE=true, EMAIL_PROVIDER=smtp (or resend) and an https CLIENT_URL
npm start
```

Production mode refuses unsafe settings at start-up (weak secret, insecure cookies, console email,
missing database address, http site address). Browsers send `Secure` cookies to `localhost` over
plain http, so you can sign in on http://localhost:4000 for a quick check.

## Troubleshooting

- **Port 27017 in use** – another MongoDB is running. Use it (set `MONGODB_URI`) or start the dev
  database on another port with `DEV_DB_PORT=27018 npm run db:dev`.
- **"Invalid environment configuration"** – the message lists each variable that is wrong.
- **Emails never arrive** – with the console provider they are printed, not sent. Reminders and
  notification emails also need a running worker: the admin **System status** page shows it.
