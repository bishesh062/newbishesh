# Sahayog Health — digital healthcare assistance platform (Nepal)

> "Sahayog Health" is a placeholder name.

A MERN web application that helps people in Nepal find care and manage their health
information, and helps doctors, hospitals and pharmacies serve them. It is an unfinished project:
**not production-ready, not a medical device, and not a substitute for a health professional.**
In an emergency, call your local emergency number or go to the nearest hospital.

## What it does

- **Emergency help without signing in:** danger signs and first aid first, verified emergency
  numbers (cached for offline use), nearby hospitals on a map.
- **Symptom assessment:** rule-based urgency guidance in English, romanised Nepali and Devanagari;
  never a diagnosis, never a medicine. The rule set is an unreviewed draft.
- **Appointments:** verified doctors' availability, booking, visit notes, prescriptions with PDF,
  versions and integrity check.
- **Patient records:** medical profile and documents, shared with doctors only by consent.
- **Pharmacies:** inventory with full stock history, public availability and listed prices,
  orders with quotes, prescription checks at dispensing, reports.
- **Hospitals:** departments, services, doctor affiliations, appointments.
- **Medication reminders** from the patient's own prescriptions, with dose tracking.
- **Health expenses** in NPR with budgets, charts and CSV/PDF export.
- **Health information** articles with sources and clinician review (none included yet).
- **Administration:** verification of doctors and organisations, medicines, emergency numbers,
  content, announcements, site pages (About, Privacy, Terms and others, with versions and a
  legal-review record), contact address, medical specialisations, audit log, system status.
- **Two-factor sign-in** with an authenticator app, recovery codes and an audited administrator reset.
- **Storage:** all data, including uploaded documents (GridFS) and rate-limit counters, is kept
  in MongoDB.

## Quick start

Needs Node.js 20.19 or newer.

```bash
npm install
cp server/.env.example server/.env
npm run db:dev                                    # local MongoDB; leave it running
# in a second terminal:
npm run create-admin -- --email you@example.org   # first Super Admin (no built-in accounts)
npm run seed                                      # optional, clearly labelled demo data
npm run dev
```

Web app: http://localhost:5173 · API: http://localhost:4000/api · API reference:
http://localhost:4000/api/docs

Details, demo data and troubleshooting: [docs/setup.md](docs/setup.md).

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | API and web app with reload |
| `npm run lint` | ESLint |
| `npm test` | Server and client tests (in-memory MongoDB) |
| `npm run test:e2e` | Production build + Playwright browser tests |
| `npm run build` | Build the web app into `client/dist` |
| `npm start` | Start the API (serves the web app when `CLIENT_DIST_DIR` is set) |
| `npm run seed` | Demo data (`--reset`, `--remove`); refuses production |
| `npm run create-admin` | Create a Super Admin |
| `npm run db:indexes -w server` | Create database indexes (run on each deployment) |
| `npm run docs:db -w server` | Regenerate the database reference |

## Technology

Node.js, Express 5, MongoDB with Mongoose, Zod, pino · React 19, Vite, Tailwind CSS, TanStack
Query, React Router, Leaflet · Vitest, Testing Library, supertest, Playwright with axe · Docker,
Caddy, GitHub Actions.

## Repository

```
server/   Express API, background worker, scripts, tests
client/   React web app
e2e/      Playwright browser tests
deploy/   Caddyfile and production settings template
docs/     documentation
```

## Documentation

| Document | Contents |
|---|---|
| [setup.md](docs/setup.md) | Local installation, demo data, commands |
| [architecture.md](docs/architecture.md) | Components, request flow, jobs, scaling |
| [database-design.md](docs/database-design.md) | Collections, relations, rules, indexes |
| [database-reference.md](docs/database-reference.md) | Every collection, field and index (generated) |
| [api-documentation.md](docs/api-documentation.md) | API conventions, authentication, errors, rate limits |
| [security.md](docs/security.md) | Security controls, production checklist, open items |
| [medical-safety.md](docs/medical-safety.md) | Safety rules and what needs clinical review |
| [testing.md](docs/testing.md) | Test suites and what they cover |
| [deployment.md](docs/deployment.md) | Docker Compose, HTTPS, Atlas, external services, monitoring |
| [backup.md](docs/backup.md) | Backup, restore and restore drills |
| [data-retention.md](docs/data-retention.md) | Retention, deletion and recovery (proposal) |
| [maps.md](docs/maps.md), [notifications.md](docs/notifications.md), [health-content.md](docs/health-content.md) | Maps, email and push, health articles |
| [CHECKLIST.md](docs/CHECKLIST.md) | Build status by phase and known gaps |

## Status and limitations

Built and tested: all nine phases of the specification, with about 250 automated server and
client tests and browser tests of the main flows ([CHECKLIST.md](docs/CHECKLIST.md) has the
current numbers). Before any real use:

- The symptom rules, medicine entries and safety wording need review by qualified clinicians;
  no health articles are included; no emergency numbers are built in.
- Email, push and map providers have not been tested live; the public OpenStreetMap servers are
  for development only.
- The Docker image builds in CI, but the Compose and HTTPS setup has not been run on a server ([deployment.md](docs/deployment.md)).
- No legal review (privacy law, consent, retention) and no independent security test.
- No payments; no SMS; no two-factor sign-in.

See "Known gaps" in [CHECKLIST.md](docs/CHECKLIST.md) for the full list.

## Contributing

Never commit `.env` files or real patient data; use synthetic data in tests. Run `npm run lint`,
`npm test` and `npm run test:e2e` before a pull request, and update the documentation with the
code.
