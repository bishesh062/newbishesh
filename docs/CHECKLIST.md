# Project checklist

Status of the build against the master specification. Update it at the end of every phase.

Legend: ✅ built and covered by automated tests · 🟡 built, only partly verified · ⬜ not started

Nothing here is production-ready. See "Known gaps" before relying on any part of it.

## Last verification — 17 Dec 2026

| Check | Command | Result |
|---|---|---|
| Lint (server, client, end-to-end tests) | `npm run lint` | clean |
| Server tests (Vitest, supertest, in-memory MongoDB) | `npm test -w server` | 24 files, 182 tests passed (90.5% of lines) |
| Client tests (Vitest, jsdom, Testing Library) | `npm test -w client` | 18 files, 56 tests passed (30.7% of lines) |
| End-to-end tests (Playwright; Chromium, desktop and phone profile; production build) | `npm run test:e2e` | 23 tests passed; run twice in a row, 46 of 46 passed |
| Dependency audit | `npm audit` | 0 known vulnerabilities |
| Client production build | `npm run build` | succeeds |
| Live API smoke test of the pharmacy flow (Phase 5; synthetic accounts, local dev database) | script, not in the repo | 34 of 34 checks passed |
| Live API smoke test of expenses and maps (Phase 6) | script, not in the repo | 27 of 27 checks passed; live Overpass not reached (see below) |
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

### 5. Hospitals, pharmacies, medicines, orders ✅ (prescription orders in the browser 🟡)
- Public directory of verified hospitals and pharmacies, with "near me" search.
- Medicine database maintained by administrators. Publishing an entry requires a cited source. Entries hold no doses. Pharmacies can suggest missing medicines.
- Pharmacy inventory with a full movement history. Stock never goes below zero, and expired stock must be written off before a new batch is added.
- Public availability and prices, from verified pharmacies with current stock only.
- Orders: request → quote → patient confirms → preparing → ready → dispensed.
  - Prescription-only items are dispensed only against a valid prescription, re-checked at the moment of dispensing.
  - Controlled medicines can't be ordered online.
  - Dispensing is all-or-nothing and safe against double-dispensing.
- Pharmacy reports (orders, recorded amounts, top products, stock alerts), in Nepal time.
- Since Phase 8 the end-to-end tests exercise inventory, medicine search, ordering, quoting and dispensing in a browser, for an order without a prescription. Ordering against a prescription is covered by API tests only. The report and medicine-admin pages have component tests.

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
- **End-to-end tests** (Playwright, `e2e/`): 23 tests against the production build, with a test-only backend (in-memory MongoDB, the real API and worker, email kept in memory). The browser may not contact anything outside this machine. Flows covered:
  - patient registration, email confirmation and an expense;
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

### 9. Deployment, seed data and documentation ⬜
- Seed script with clearly labelled demo data. It must refuse to run in production and add no emergency numbers. (`npm run seed` is declared but `server/scripts/seed.js` does not exist yet.)
- OpenAPI documentation at `/api/docs`.
- README, architecture, database, API, security, setup, deployment, backup and medical-safety documents.
- Production configuration (`.env.example` complete), index creation at deploy time, docker-compose, CI (lint, tests, build, end-to-end), monitoring and error logging.

## Running it locally

1. `npm install`
2. `npm run db:dev` starts a local MongoDB with its data kept in `server/.data/db`. Leave it running.
3. `npm run create-admin -- --email you@example.org` creates the first Super Admin.
4. `npm run dev` starts the API (http://localhost:4000/api) and the web app (http://localhost:5173).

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
- **Inventory expiry turns over at UTC midnight** (05:45 in Nepal) on the expiry date, not at Nepal midnight. The stock rules and the form check use the same cut-over, so they agree with each other, but it should move to Nepal's day.
- **No payments are processed.** Amounts in pharmacy reports are what staff recorded at hand-over.
- **Medical content needs review.** Symptom rules and medicine entries must be checked by qualified reviewers before any real use.
- **Synthetic accounts in the local dev database.** Smoke tests left accounts on the reserved `example.test` domain, a suspended test pharmacy, an archived test medicine and one budget notice in `server/.data` (git-ignored). The Phase 6 expenses were deleted after the test. Phase 7 left two deactivated test doctors, one test appointment, two revoked test prescriptions, a withdrawn test article, an archived test announcement and the in-app notices they produced; the test medication schedules were deleted.
- **The nearby-hospital list waits for a slow map service** for up to `MAPS_TIMEOUT_MS` (8 seconds by default) before showing verified hospitals only. The emergency instructions, first-aid steps and numbers on the same page never wait for it.
- **A danger sign written as negated ("no chest pain") is correctly ignored**, but it is not shown back in the list of symptoms the checker understood as absent.
- **Client component tests cover 31% of client code.** Most pages are exercised only by the end-to-end tests, in Chromium only.
- **`MONGODB_AUTO_INDEX` is not yet in `.env.example`.** Indexes are built at start-up by default; production should build them at deploy time instead (Phase 9).
- **`npm run seed` fails** because the seed script is not written yet (Phase 9).
