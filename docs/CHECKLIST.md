# Project checklist

Status of the build against the master specification. Update it at the end of every phase.

Legend: ✅ built and covered by automated tests · 🟡 built, only partly verified · ⬜ not started

Nothing here is production-ready. See "Known gaps" before relying on any part of it.

## Last verification — 23 Dec 2026 (data moved into MongoDB)

| Check | Command | Result |
|---|---|---|
| Lint (server, client, end-to-end tests) | `npm run lint` | clean |
| Server tests (Vitest, supertest, in-memory MongoDB) | `npm test -w server` | 32 files, 223 tests passed (91.9% of lines) |
| Client tests (Vitest, jsdom, Testing Library) | `npm test -w client` | 23 files, 69 tests passed (32.5% of all client source lines) |
| End-to-end tests (Playwright; Chromium, desktop and phone profile; production build) | `npm run test:e2e` | 25 tests passed (new: ordering against a prescription; two-factor sign-in) |
| Dependency audit | `npm audit` | 0 known vulnerabilities |
| Client production build | `npm run build` | succeeds |
| Live API smoke test of the pharmacy flow (Phase 5; synthetic accounts, local dev database) | script, not in the repo | 34 of 34 checks passed |
| Live API smoke test of expenses and maps (Phase 6) | script, not in the repo | 27 of 27 checks passed; live Overpass not reached (see below) |
| Production mode without Docker (Phase 9): API serving the built web app, separate worker, `NODE_ENV=production`, indexes built by script | script, not in the repo | Health and readiness 200 with the worker running; API docs off; pages, deep links and assets served with CSP, HSTS, `nosniff` and correct caching; sign-in with `Secure` cookies survives a reload; demo records show "Demo data" and no "Verified" badge or phone links |
| Seed and index scripts (Phase 9, temporary in-memory MongoDB) | `npm run seed`, `npm run db:indexes -w server` | Seed added 6 labelled accounts; a second run refused; production and remote databases refused; all declared indexes present |
| Docker build steps replayed without Docker (follow-up) | the Dockerfile's `npm ci` and build commands in a scratch folder | Client stage builds; server stage installs production dependencies only (no test or build tools); the index script and API (production mode, separate worker) start from that install; health and readiness 200, deep links served, http site address refused. Found and fixed: a missing `/assets/...` file returned 500 instead of 404. |
| CI on GitHub Actions (commit `2ade62b`, branch `phase-9`) | `.github/workflows/ci.yml` | All three jobs passed: lint, tests, build and audit; Playwright tests; Docker image build, which refuses an unsafe production configuration |
| docker-compose, Caddy, HTTPS on a real server | — | **Not run**: needs a server and a domain |
| Live API smoke test of Phase 7 (API and its in-process worker, synthetic accounts) | script, not in the repo | Medication reminders 31/31, announcements 7/7, system status 8/8. Health information failed on a real time-zone bug, then passed 11/11 after the fix. Audit entries for 9 admin actions present. |

Since Phase 8 the main flows run in a real (headless) Chromium browser against the production build. `docs/testing.md` lists what each test covers and what is still unverified: live email, push and map services, other browsers, screen readers and several server processes.

## Phases

### 1–2. Foundation, accounts, organisations ✅
- npm workspaces (`server`, `client`); Express 5, Mongoose, Zod; React 19, Vite, Tailwind, TanStack Query.
- Registration for patients, doctors and organisations; email verification; password reset; sign-in with a short-lived access token and a rotating refresh cookie (reuse detection).
- Roles (patient, doctor, super admin) and organisation memberships with per-role permissions, checked on the server. Organisations are isolated from each other.
- The first Super Admin is created by `npm run create-admin` (password from `SUPER_ADMIN_PASSWORD` or a prompt). There are no built-in credentials.
- Administrator verification of doctors and organisations; audit log; in-app notifications (previews of health-related ones are generic).
- File uploads, checked by content type.

### 3. Symptom assessment and emergency help ✅
- Rule-based assessment: danger signs first, then urgency levels. It never diagnoses. Free text is matched in English, romanised Nepali and Devanagari, including word stems and negation.
- The emergency page works without signing in and shows the danger-sign guidance immediately. Emergency numbers are added and verified by administrators, never built in.
- **The rule set is an unreviewed draft** (`2026.12-draft.1`). The app says so until a clinician review is recorded.

### 4. Care: appointments, consultations, prescriptions, records ✅
- Doctor availability and booking; hospital departments, services and doctor affiliations.
- Consultation notes; prescriptions written by a doctor, with an integrity check, a PDF, versions, amendment and revocation.
- Patient medical profile and documents, shared with doctors only with the patient's consent.

### 5. Hospitals, pharmacies, medicines, orders ✅
- Public directory of verified hospitals and pharmacies, with "near me" search.
- Medicine database maintained by administrators. Publishing an entry requires a cited source. Entries hold no doses. Pharmacies can suggest missing medicines.
- Pharmacy inventory with a full movement history. Stock never goes below zero, and expired stock must be written off before a new batch is added.
- Public availability and prices, from verified pharmacies with current stock only.
- Orders: request → quote → patient confirms → preparing → ready → dispensed.
  - Prescription-only items are dispensed only against a valid prescription, re-checked at the moment of dispensing.
  - Controlled medicines can't be ordered online.
  - Dispensing is all-or-nothing and safe against double-dispensing.
- Pharmacy reports (orders, recorded amounts, top products, stock alerts), in Nepal time.
- Since Phase 8 the end-to-end tests exercise inventory, medicine search, ordering, quoting and dispensing in a browser, both for an order without a prescription and for a prescription-only medicine ordered against a doctor's prescription (the medicine cannot be added without it; the pharmacy matches its product to the prescription line). The report and medicine-admin pages have component tests.

### 6. Expenses and maps ✅ (live hospital search 🟡, Google 🟡)
- **Expenses** (`/patient/expenses`, NPR):
  - Add, edit and delete expenses in nine categories, with an optional receipt (private to the patient) and links to the patient's own appointment, prescription or a medicine.
  - A dispensed pharmacy order can be added once, using the amount the pharmacy recorded. The patient can correct it, and the pharmacy's figure is kept.
  - Dashboard: this month, the year, monthly average, total; spending per month (chart with a table view); by category; medicines, consultations and hospital care; totals per year.
  - Monthly or yearly budgets, for all spending or one category, with status shown in words. Going over a budget gives one in-app notice per period with no amounts in it.
  - CSV (spreadsheet-safe) and PDF export. Both are live-tested.
  - Saving needs a verified email address.
- **Prices are labelled by kind:**
  - "listed price" from the pharmacy, with when it was set;
  - "estimate from listed prices" on the order form ("not the final price");
  - "price confirmed by the pharmacy" for its quote;
  - expenses as recorded amounts.
- **Nearby hospitals** (emergency page, no login):
  - Choose a location by device (permission asked only on the button), place search (on submit) or a tap on the map.
  - Verified hospitals and map hospitals, clearly labelled and never mixed up; duplicates merged; nearest first in a straight line; optional order by driving time.
  - Each hospital has Call, Directions (provider) and "Open in Google Maps" links and a route line on the map.
  - The page states that a listing says nothing about beds, staff or an open emergency department.
  - See `docs/maps.md`.
- **Map providers** (OpenStreetMap by default, Google, or none):
  - Keys stay on the server.
  - Locations are rounded before leaving it, with nothing stored or logged.
  - Caching, per-service request spacing, a 30-second pause after an upstream failure, and a rate limit per client.
  - Each source fails on its own: platform hospitals are still shown when the map service is down, and the other way round.
- **Live checks** (17 Dec 2026):
  - Place search (Nominatim) and driving times and routes (OSRM) worked against the public servers.
  - **Hospital search (Overpass) could not be checked live.**
    - The main public server answered 502 and then timed out.
    - Two other public instances reported a server-side database error.
    - The fallback and the pause worked as designed.
    - The Overpass request and response handling is covered only by tests against its documented format.
  - **The Google provider has never been run against the live APIs** (no key).

**What turned up and was fixed:**
- Organisation, medicine-source and emergency-contact links accepted `javascript:` URLs (`z.url()` allows any scheme). They are now http(s) only.
- Overpass reports timeouts as "200 OK" with a remark. That would have shown "no hospitals" and cached it. It is now treated as a failure.
- One flaky test (two appointments created in the same millisecond).

### 7. Medication reminders, health information, announcements ✅ (browser push 🟡)
- **Medication reminders** (`/patient/medications`):
  - Reminders are set up only from the patient's own active prescriptions. The prescriber's wording is shown read-only, and the patient must confirm that the reminders follow it.
  - The frequency is read from the prescription in English, common abbreviations (OD, BD, TDS, 1-0-1, q8h…) and Nepali. The number of reminder times must match it; unclear wording asks the patient to set times their doctor or pharmacist gave them.
  - Times are in the account's time zone (Asia/Kathmandu by default) and follow it when it changes. The course ends with the prescribed duration.
  - Today view with Taken, Skip and Undo; "when needed" medicines are recorded without timed reminders; dose history with filters and reminder delivery status.
  - A dose not marked within the chosen grace time is shown as "Not recorded", with an optional alert that tells the patient to check the leaflet or ask a pharmacist or doctor. Nothing ever suggests taking a double or extra dose.
  - When the doctor amends a prescription the reminders pause until the patient sets them up from the new version; when it is revoked they stop. Both send an in-app notice.
  - Emails and push say only "Reminder" unless the patient turned on details in notifications.
- **Health information** (`/health`, `/admin/content`):
  - Articles by topic and audience, with search. Each shows its sources (links open in a new tab), warnings, when to get medical help (with an Emergency help button), clinician review and the date last checked against the sources. Text is plain text, never HTML.
  - Versioned editing: draft → clinician review recorded (name, qualification, registration number, date) → publish with three confirmations → revise as a new version, withdraw with a reason, or record a new "checked against sources" date. Changing the text after a review cancels the approval. The public page never shows the reviewer's registration number.
  - **No articles are included.** The page says so until reviewed articles are published.
- **Announcements** (`/admin/announcements`): notices for everyone, signed-in users, patients, doctors or organisation staff, with an optional start and end. A banner shows them on the public pages and in every portal (dismissible on that device). Publishing can also send them as a notification in batches, skipping people who turned announcements off.
- **System status** (`/admin/system`, Super Admin only): database, background workers (heartbeat), job queue (waiting, failed, by type, retry), email and push delivery in the last 24 hours, maps, security settings and safety content. It lists what needs attention, most serious first. It shows counts and settings only: no job contents, and error text is scrubbed of addresses and tokens. "Send test email" follows the job and says plainly when the provider does not deliver.
- **Live checks** (17 Dec 2026, local dev database, synthetic accounts):
  - A reminder set two minutes ahead arrived in the app 29 seconds after its time; the email said only "Reminder". Taken, amend (pause), move to the new version and revoke (stop) all worked through the running API and worker.
  - An announcement reached 5 synthetic patients 4 seconds after publishing, and disappeared when archived.
  - The test email was processed and printed to the server log (console provider). Real delivery was not tested.
  - Not checked live: the missed-dose alert (needs at least 30 minutes; covered by automated tests) and browser push (no VAPID keys).

**What turned up and was fixed:**
- **Dates that "cannot be in the future" were compared with the UTC clock.** In Nepal that rejected today's date for the first 5 hours 45 minutes of every day. It affected article source, review and verification dates, date of birth, health-record dates and the symptom-rule review date. All now use Nepal's day (one shared check), with a regression test. Found by the live smoke test at 01:16 Nepal time.
- An announcement whose start time was moved after publishing would have sent its notification at the old time. The queued notification now follows the start.
- The frequency reader misread "Twice daily for 1 week" as weekly and "for 5 day" as five times a day.
- A doctor who typed "Dr." in their name appeared as "Dr. Dr." on prescriptions. The title is now kept separately at registration and on profile updates.

### 8. Testing, security and refinement ✅
- **End-to-end tests** (Playwright, `e2e/`): 25 tests against the production build, with a test-only backend (in-memory MongoDB, the real API and worker, email kept in memory). The browser may not contact anything outside this machine. Flows covered:
  - patient registration, email confirmation, an expense and (since the Phase 9 follow-up) downloading their data;
  - doctor, pharmacy and hospital registration, documents, administrator verification, and a public listing only afterwards;
  - booking, confirmation, visit notes, a prescription and the patient's view of both;
  - inventory, medicine search, an order, the quote, confirmation, dispensing (stock goes down) and the expense;
  - emergency help and the symptom checker on a phone, also with the server unreachable;
  - axe accessibility checks on 14 public pages and on every page the flows reach.
- **Security matrix** (`security-matrix.test.js`): every attack listed in the specification, against one synthetic world. Each check has an owner control and a guard against unknown routes, and confirms nothing changed. It also covers operator injection, prototype keys, malformed and oversized bodies, security headers and CORS.
- **Medical safety** (`medical-safety.test.js`): all danger signs; free text in English, romanised Nepali and Devanagari; missing and uncertain information; no medicine names or doses in guidance; guidance with outside services down; unverified information labelled and unlisted.
- **Performance:** the 17 common queries must use indexes (two indexes added). The emergency page now loads with the app instead of on demand.
- **Reliability:** job-queue tests (retries with back-off, unknown job types, stuck jobs, periodic tasks that keep running after a failure). An error boundary on every page offers a retry and a link to emergency help instead of a blank screen.
- **Unit tests** for permissions, the error handler, the doctor profile page, data tables, the dashboard layout and the error boundary.
- **Mutation checks:** five safeguards were removed one at a time to confirm the tests fail without them. The details are in `docs/testing.md`.

**What turned up and was fixed:**
- **The symptom checker refused anyone with an expired or unusable session** ("session expired" instead of guidance). It now runs anonymously and says the check was not saved.
- **Age was required even when a danger sign was reported.** Emergency guidance is no longer held back for missing details.
- **A doctor's profile page crashed after a credential upload.** The upload's reply (one file) replaced the cached profile. Organisation uploads had the same latent fault. Both now replace the cache only with a full profile, with a regression test.
- **Doctors never saw "Saved." after saving visit notes**, because the editor was rebuilt on every save. Fixed, and screen readers now announce the message.
- **Four layouts silently fell back to one column**, because classes with commas produced invalid CSS (`grid-template-columns: auto,1fr`). The affected layouts were opening hours, the search row on a pharmacy's stock list, and the rows of the pharmacy quote form.
- **Accessibility:**
  - The emergency heading was dark text on red (contrast 2.8:1); sidebar headings were too light.
  - Tabs, the account menu and the day picker claimed roles whose keyboard behaviour they did not have.
  - The account button had no name on phones.
  - Rows that open a page could not be reached by keyboard; they now have an "Open" button.
  - A malformed definition list on pharmacy pages.
  - "Sign in" visibly morphed into "My dashboard" after sign-in.
- **Two frequent queries scanned whole collections** (a doctor's appointments, the admin audit log). Indexes added.
- A membership's stored permissions now count only where the organisation type allows them.
- The organisation profile used its own upload button, which allowed a second upload while one was running.

### 9. Deployment, seed data and documentation ✅ (docker-compose and HTTPS 🟡 not run on a server)
- **Production build:** the API can serve the built web app itself (`CLIENT_DIST_DIR`): one origin, so cookies stay `SameSite=Strict` and no CORS is needed. Hashed assets are cached for a year, `index.html` never; deep links fall back to the app; unknown `/api` paths stay JSON 404s. A Content Security Policy allows only the site itself and the OpenStreetMap tile server.
- **Configuration:** `server/.env.example`, `client/.env.example` and `deploy/production.env.example` cover every variable. Production refuses an http `CLIENT_URL` (new), on top of the existing checks (secret length, secure cookies, database address, real email provider). API docs are off in production unless `API_DOCS_ENABLED=true`.
- **Database:** `npm run db:indexes -w server` creates declared indexes at deploy time (with `MONGODB_AUTO_INDEX=false`) and lists undeclared ones without dropping them. `npm run docs:db -w server` generates `docs/database-reference.md` from the models.
- **Demo data:** `npm run seed` (`--reset`, `--remove`) adds 1 patient, 2 doctors, 2 hospitals, 1 pharmacy with stock and 6 medicines citing the WHO Model List, all flagged as seed data, named "Demo …" and on the reserved `demo.example.test` domain. No emergency numbers, phone numbers, administrator or articles. It refuses production and non-local databases.
  - Demo records now show a "Demo data" badge **instead of** "Verified", and a demo pharmacy's licence says it has not been checked.
- **Hosting:** multi-stage `Dockerfile` (API and worker from one image, non-root, health check); `docker-compose.yml` with MongoDB (no published port), API, worker and Caddy (automatic HTTPS); `deploy/Caddyfile`.
- **Monitoring:** `GET /api/health` (liveness) and new `GET /api/health/ready` (database and a worker heartbeat in the last 2 minutes, else 503). Logs are JSON with request ids; bodies, headers, cookies and query strings are never logged.
- **CI:** `.github/workflows/ci.yml` runs lint, tests, build, `npm audit --audit-level=high`, the Playwright tests and a Docker build that checks the image refuses an unsafe configuration.
- **API documentation:** OpenAPI 3.1 generated from the route table and Zod schemas (211 operations), Swagger UI at `/api/docs`. A test fails if a route is missing.
- **Documents:** `README.md`; `docs/setup.md`, `architecture.md`, `database-design.md`, `database-reference.md`, `api-documentation.md`, `security.md`, `medical-safety.md`, `deployment.md` (including every external service), `backup.md`; `testing.md` updated.

**What turned up and was fixed:**
- **Demo and seed records showed a "Verified" badge** wherever they were verified, which would have presented demonstration data as checked. Fixed in the doctor, hospital and pharmacy directories and profiles and in nearby hospitals, with a client test that fails without the fix.
- Disconnecting from the database left a listener behind, which logged a spurious "disconnected" warning after scripts finished.

### Data moved into MongoDB ✅ (23 Dec 2026)

- **Uploaded files** are stored in GridFS by default (`STORAGE_DRIVER=gridfs`); files saved on disk earlier stay readable, and `npm run storage:migrate -w server` moves them after checking each SHA-256. The compose file no longer needs a storage volume.
- **Rate-limit counters** are kept in MongoDB (`RATE_LIMIT_STORE=mongo`), shared between processes, with addresses stored as hashes. If the store fails, requests are allowed and a warning is logged.
- **Site pages** (About, How it works, Contact, Privacy, Terms) and the contact address are edited in Admin → Site pages: drafts with a live preview, publishing with a version check, every published version kept, and a legal-review record that covers only the version it reviewed. The texts were moved from the code unchanged; Privacy and Terms say they are not reviewed by a lawyer. `VITE_CONTACT_EMAIL` is gone.
- **Medical specialisations** are managed in Admin → Specialisations: add, retire (doctors keep theirs), offer again, reorder. Registration and profile changes accept only active ones; the last active one cannot be retired.
- **Kept in code on purpose:** the symptom rules (clinical content, changed only through reviewed code) and the emergency red-flag list bundled in the web app (it must work offline).

### Two-factor sign-in ✅ (23 Dec 2026)

- Optional for every account, in Account settings. Codes come from an authenticator app (TOTP, checked against the RFC 6238 test vectors); QR code drawn in the browser; secret encrypted with `MFA_ENCRYPTION_KEY`; ten single-use recovery codes stored as hashes.
- Each code is accepted once; a sign-in token allows five wrong codes in five minutes. Turning it off or making new codes needs the password and a code. Emails and audit entries for every change.
- Super Admins can reset it for someone who lost their phone and recovery codes, with a reason and an identity-check confirmation.
- Not yet required for any role. Browser-tested in Chromium; not tested with every authenticator app (any RFC 6238 app should work).

### Follow-up after Phase 9 ✅
- **Expiry dates follow Nepal's day.** Medicine batches and pharmacy licences used to expire at UTC midnight (05:45 in Nepal); all checks now share one cut-over at Nepal midnight (stock levels, public availability, quoting, dispensing, form checks, licence status), with a regression test at 23:59 and 00:01 Kathmandu time.
- **Negated danger signs are shown back.** "No chest pain" is still not counted, but the checker and the result now show it in the person's own words, so a misreading can be caught.
- **Download my data:** Account settings → Your data downloads everything held about the person as one JSON file: account, profiles, appointments, finalised visit notes, prescriptions, records, consents, expenses, reminders, orders, symptom checks, notifications and sessions. It contains no secrets, drafts, deleted records or other people's data, is limited to 5 an hour and is recorded in the audit log.
- **Configurable map tiles** (`VITE_MAP_TILE_URL`, `VITE_MAP_TILE_ATTRIBUTION`, `MAP_TILE_ORIGIN`), with the Content Security Policy following the setting.
- Download errors now show the server's message instead of "Something went wrong".
- **A missing `/assets/...` file returned 500** (and logged an "Unhandled error") when the API served the web app, for example after a release replaced the file names. It is now a plain 404; the test now uses the app's real error handler, which is how the earlier test missed it.
- `docs/data-retention.md`: current behaviour and a proposed retention, closure and recovery policy (needs legal review).

## Running it locally

1. `npm install`
2. `npm run db:dev` starts a local MongoDB with its data kept in `server/.data/db`. Leave it running.
3. `npm run create-admin -- --email you@example.org` creates the first Super Admin.
4. Optional: `npm run seed` adds clearly labelled demo data (see `docs/setup.md`).
5. `npm run dev` starts the API (http://localhost:4000/api) and the web app (http://localhost:5173).

Tests: `npm test` (server and client) and `npm run test:e2e` (browser). See `docs/testing.md`.

Reminders, notification emails and announcements are sent by the background worker. With `RUN_JOBS_IN_PROCESS=true` (the development default) it runs inside the API; otherwise start it with `npm run worker -w server`. The system status page shows whether a worker is running.

## Known gaps

- **No health information is published.** Articles must be written from identifiable, evidence-based sources and reviewed by a licensed clinician before publishing. The platform includes none.
- **Reminders depend on the background worker.** If no worker runs, no reminders, emails or announcements go out (the system status page shows this as critical). Reminders are checked every 30 seconds.
- **Public OpenStreetMap servers are for development only.** Production needs its own Nominatim, Overpass and OSRM servers (or a commercial host) and its own `OSM_USER_AGENT`. See `docs/maps.md`.
- **"Sahayog Health" is a placeholder name.**
- **Development email is printed, not sent.** The console provider prints emails to the server log ("not delivered"). Real delivery needs SMTP settings.
- **Browser push needs VAPID keys.** Without them the UI says push is not configured. Push delivery has never been tested live.
- **Large announcement notifications** send one email per person who allows announcement emails, through the job queue. Check the email provider's sending limits before notifying many users.
- **No payments are processed.** Amounts in pharmacy reports are what staff recorded at hand-over.
- **Medical content needs review.** Symptom rules and medicine entries must be checked by qualified reviewers before any real use.
- **Synthetic accounts in the local dev database.** Smoke tests left accounts on the reserved `example.test` domain, a suspended test pharmacy, an archived test medicine and one budget notice in `server/.data` (git-ignored). The Phase 6 expenses were deleted after the test. Phase 7 left two deactivated test doctors, one test appointment, two revoked test prescriptions, a withdrawn test article, an archived test announcement and the in-app notices they produced; the test medication schedules were deleted.
- **The nearby-hospital list waits for a slow map service** for up to `MAPS_TIMEOUT_MS` (8 seconds by default) before showing verified hospitals only. The emergency instructions, first-aid steps and numbers on the same page never wait for it.
- **Client component tests cover 32% of client code.** Most pages are exercised only by the end-to-end tests, in Chromium only.
- **docker-compose, Caddy and HTTPS have never run on a real server.** The Docker image builds and passes its check in CI, but nothing has been deployed. The backup and restore commands in `docs/backup.md` are also untested (no MongoDB tools locally). The production mode itself was tested without Docker.
- **No hosting, domain or email provider is set up.** Deploying needs a server or platform account, a domain, an SMTP or Resend account and, optionally, VAPID keys and map servers. `docs/deployment.md` lists each step.
- **Several API processes are untested.** Uploaded files (GridFS) and rate-limit counters are now shared in MongoDB, but running more than one API process has only been exercised by integration tests (`docs/architecture.md#scaling`).
- **Site page texts are not legally reviewed.** Privacy and Terms show "Draft: not reviewed by a lawyer" until an admin records a review for the published version. The texts are moved from the code unchanged.
- **Map tiles come from `tile.openstreetmap.org` by default,** whose usage policy forbids heavy use. Production traffic needs a tile provider, set with `VITE_MAP_TILE_URL` and `MAP_TILE_ORIGIN`.
- **The application connects as the MongoDB root user** in the compose template until an app user is created (`docs/deployment.md`, step 4).
- **No error-tracking service** (such as Sentry) and no log shipping are integrated; logs go to stdout.
- **No self-service account closure**, no decided retention period (proposal in `docs/data-retention.md`) and no legal review of privacy, consent or retention. Patients can download all their data.
- **Response bodies are not described in the OpenAPI document**, only parameters, request bodies and access rules.
