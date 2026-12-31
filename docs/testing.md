# Testing

How the platform is tested, how to run the tests, and what they do and do not prove.

All test data is synthetic: names start with "Synthetic", emails use the reserved `example.test` domain, documents are tiny generated PDFs and PNGs. No test touches a real database, mailbox, map service or payment system. Never add real patient records to tests or fixtures.

## Running the tests

| What | Command | Notes |
|---|---|---|
| Lint (server, client, end-to-end) | `npm run lint` | ESLint 10 with React Hooks rules |
| Server unit and integration tests | `npm test -w server` | Vitest and supertest against an in-memory MongoDB (`mongodb-memory-server` downloads a MongoDB binary on first run) |
| Client component tests | `npm test -w client` | Vitest, jsdom, Testing Library |
| Both of the above | `npm test` | |
| End-to-end tests | `npm run test:e2e` | Builds the client, then runs Playwright. First time only: `npx playwright install chromium` |
| End-to-end report | `npx playwright show-report` | HTML report in `playwright-report/`; failure screenshots and traces in `test-results/` (both git-ignored) |
| Server coverage | `cd server && npx vitest run --coverage` | |
| Client coverage | `cd client && npx vitest run --coverage --coverage.include='src/**/*.{js,jsx}'` | The `include` makes untested files count too |

The end-to-end tests use ports 4310 (API), 4311 (test fixtures) and 5310 (web app); stop anything else on those ports first.

## How the end-to-end tests work

- `e2e/support/server.mjs` (started by Playwright, never by the app) runs the real API and its background worker against an in-memory MongoDB, with email kept in memory and maps switched off. Next to it, on 127.0.0.1 only, a small fixture server lets tests reset the database, read the email outbox, create synthetic accounts quickly and move an appointment to "now".
- The built web app is served by `vite preview`, which forwards `/api` to the test API. Everything else is the production build.
- Every browser request to anything other than this machine (map tiles, fonts, anything else) is blocked. Tests stay private and repeatable, and they show the app keeps working without outside services.
- `openAs(account)` opens a separate signed-in browser for each person, so a doctor and a patient (or a pharmacy and a patient) work side by side, as on two devices.
- `expectAccessible(page)` runs axe-core with the WCAG 2.1 A and AA rules and fails on serious or critical problems. It waits for colour transitions to finish first.
- Desktop tests run in Chrome. `*.mobile.spec.js` files run with a Pixel 7 profile (touch, small screen).

## Traceability to the specification (§30)

### Unit tests

| Required | Where |
|---|---|
| Utilities | `client/src/utils/format.test.js`, `server/tests/unit/maps.test.js`, `server/tests/unit/validation-dates.test.js` |
| Validation | `server/tests/unit/validation-dates.test.js`; field errors in `auth`, `expenses` and `organizations` integration tests; `client/src/hooks/useServerForm.test.jsx` |
| Authentication logic | `server/tests/integration/auth.test.js` (refresh-token rotation and reuse detection, lockout, origin check, sessions); `server/tests/unit/totp.test.js` (RFC 6238 test vectors) and `server/tests/integration/mfa.test.js` (two-factor setup, encrypted secret, codes accepted once, five-attempt limit, recovery codes, turning off, administrator reset) |
| Authorization logic | `server/tests/unit/permissions.test.js`, `server/tests/integration/security-matrix.test.js` |
| Business services | `server/tests/unit/error-handler.test.js`, `server/tests/integration/job-queue.test.js` and the integration tests per module |
| Medical-rule evaluation | `server/tests/unit/symptoms-engine.test.js`, `server/tests/integration/medical-safety.test.js`, `client/src/data/redFlags.test.js` |
| Expense calculations | `server/tests/integration/expenses.test.js` (totals by month, year and category; budgets), `client/src/pages/patient/PatientExpensesPage.test.jsx` |
| Medicine search | `server/tests/integration/pharmacy.test.js` (only published entries; availability only at verified pharmacies, cheapest first) |
| Notification scheduling | `server/tests/unit/medication-schedule.test.js`, `server/tests/integration/medications.test.js`, `server/tests/integration/job-queue.test.js` |

### Integration tests (`server/tests/integration/`)

| Required | Where |
|---|---|
| Authentication, registration | `auth.test.js`, `organizations.test.js` |
| Organization verification | `organizations.test.js`, `practitioners-admin.test.js` |
| Patient and doctor record access, consent | `care.test.js`, `security-matrix.test.js` |
| Prescriptions | `care.test.js` |
| Inventory and orders | `pharmacy.test.js` |
| Appointments | `appointments.test.js` |
| Notifications | `affiliations-notifications-patients.test.js`, `medications.test.js`, `announcements-system.test.js` |
| Expenses | `expenses.test.js` |
| Personal data export | `data-export.test.js`: own records only, finalised notes only, no secrets, deleted records or other people's data; audit entry; sign-in required |
| Data kept in MongoDB | `storage.test.js` (uploads in GridFS, old disk files still readable, migration with checksum check), `rate-limit-store.test.js` (counts shared between processes, hashed addresses, atomic increments, fails open), `site.test.js` (site pages: drafts, publishing, versions, stale-version conflict, legal review per version, contact settings, admin only), `specializations.test.js` (defaults inserted once, add, retire, reactivate, registration checked against the active list); client: `StaticPages.test.jsx`, `AdminSitePages.test.jsx`, `AdminSpecializationsPage.test.jsx` |
| Deployment | `deployment.test.js`: every route is in the OpenAPI document with the right access description; `/api/docs` served; readiness check (database and worker heartbeat); serving the built web app (caching, CSP, 404s, refuses without a build); seed rules (labelled, no emergency numbers or admin, idempotent, removal leaves real records alone, local databases only) |

### End-to-end tests (`e2e/tests/`)

| Required | Where |
|---|---|
| Patient registration and login | `patient.spec.js` |
| Doctor, hospital and pharmacy registration and verification | `verification.spec.js` |
| Appointment booking, consultation, prescription creation | `care.spec.js` |
| Medicine search, pharmacy order processing (without and with a prescription) | `pharmacy.spec.js` |
| Emergency hospital discovery (mobile) | `emergency.mobile.spec.js` |
| Expense tracking | `patient.spec.js`, `pharmacy.spec.js` |
| Personal data download | `patient.spec.js` |
| Two-factor sign-in (setup, code, wrong code, recovery code) | `two-factor.spec.js` |
| Accessibility of the public pages | `accessibility.spec.js` (14 pages), plus axe checks inside every flow |

### Security: attempts the backend must reject

All in `server/tests/integration/security-matrix.test.js`, against one shared synthetic world (two patients, two doctors, an unverified doctor, two pharmacies, two hospitals, staff and an administrator):

| Attempt | Result checked |
|---|---|
| A patient reads or changes another patient's records, appointments, prescriptions, schedules, doses, expenses, receipts or orders | 403/404, nothing returned, nothing changed |
| A doctor reads an unassigned patient's history | `CONSENT_REQUIRED`; each consent scope opens only its own data, and revoking closes it again |
| A pharmacy reads or changes another pharmacy's inventory or orders, including through its own URL with the other's IDs | 403/404; stock and order unchanged |
| A hospital reads another hospital's staff, audit log or invitations | 403 |
| An unverified or suspended doctor prescribes | `DOCTOR_NOT_VERIFIED` |
| Patients, doctors, pharmacy and hospital owners and pharmacy staff call 16 admin endpoints and an unknown admin path | `ROLE_REQUIRED` (401 when signed out); nothing changed. An administrator reaches the same pages |
| Opening someone else's uploaded file | Medical records: only the patient, and a doctor while the patient shares records (never administrators). Receipts: only the patient. Licences and registration certificates: only their owner and administrators, whose views are audited. Public photos stay public |
| Organization ID manipulation in the body, the query or the URL | ignored or denied; malformed and unknown IDs give 404 |

It also covers NoSQL operator injection, prototype pollution in JSON bodies, malformed and oversized bodies, security headers and CORS.

Three rules keep these tests from passing by accident: the owner first makes the same request successfully (so a denial is not just a broken route); a reply of "No route for …" fails the test; and the data is checked again afterwards to prove nothing changed.

### Medical safety

| Required | Where and what |
|---|---|
| Emergency warning signs | All 15 danger signs give emergency guidance, including free text in English, romanised Nepali and Devanagari (`medical-safety.test.js`, `symptoms-engine.test.js`) |
| Uncertain symptoms, unsupported descriptions | Advise seeing a clinician soon; no diagnosis, no self-care list |
| Missing information | Clear 400 errors; age is required except for an emergency, which is never blocked |
| AI provider unavailable | The checker is rule-based and needs no outside service. With every outside call failing, guidance still arrives in under 2 seconds; in the browser it appears with the API unreachable (`emergency.mobile.spec.js`) |
| Dangerous medication requests | Across nine sample inputs, including requests for medicines, guidance names no medicine and no dose |
| Unauthorized prescription attempts | `security-matrix.test.js`, `care.test.js` |
| Unverified medical information | The rule set is labelled a draft, the catalogue "not clinically reviewed"; unverified organizations and draft medicines are never listed |
| Expired or invalid session | The symptom check still runs (anonymously) instead of failing |

### Performance

`server/tests/integration/query-plans.test.js` asks MongoDB how it would run 17 common queries (lists, dashboards, reminders, availability) and fails on a full collection scan.

## Checking that the tests can fail

A test that cannot fail proves nothing. Key safeguards were removed one at a time, the relevant test was run and seen to fail, and the code was restored byte for byte:

| Safeguard removed | Caught by |
|---|---|
| Patient filter on the medication schedule lookup | `security-matrix.test.js` |
| Organization filter on the inventory item lookup | `security-matrix.test.js` |
| Symptom check accepting an expired session | `medical-safety.test.js` |
| Age optional for an emergency | `medical-safety.test.js` |
| Doctor profile cache fix (credential upload) | `DoctorProfilePage.test.jsx` |
| Offline emergency numbers fallback | `EmergencyPage.test.jsx` |
| Prescription warning tick limited to the warned medicines | `PrescriptionWriter.test.jsx` |

This was done by hand; there is no automated mutation testing.

## Coverage (17 December 2026)

- **Server:** 91.9% of lines, 74.7% of branches, 90.2% of functions (32 files, 223 tests).
- **Client components:** 37.1% of lines across all client source files (27 files, 88 tests; 31 Dec 2026, up from 32.5%). Most pages are exercised by the end-to-end tests instead, which coverage does not count. Added on 31 Dec: the emergency numbers, two-factor settings, the users admin page and the prescription writer.

## Continuous integration

`.github/workflows/ci.yml` runs on every push and pull request: lint, server and client tests,
build and `npm audit --audit-level=high`; the Playwright tests (report uploaded on failure); and a
Docker image build that checks the image refuses an unsafe production configuration. First run on
17 Dec 2026 (commit `2ade62b`): all three jobs passed.

## What the tests do not cover

- **Live outside services:** SMTP email, browser push, OpenStreetMap servers and Google Maps. Tests use the in-memory email provider and switched-off or failing map providers. See `docs/notifications.md` and `docs/maps.md`.
- **Other browsers and real devices:** end-to-end tests run in Chromium only (desktop and a phone profile), one test at a time.
- **Several API or worker processes** sharing one database. Job locking is tested in one process.
- **Load and response times** under real traffic.
- **The Docker image and Compose setup**, backups and restores: not run on the development machine (no Docker). The production mode was tested without Docker. See `docs/deployment.md`.
- **Screen readers and full keyboard walkthroughs.** Automated checks find only part of accessibility problems; a manual review is still needed.
- **Clinical correctness.** The tests prove the safety behaviours work as written, not that the symptom rules or medicine entries are clinically right. Those are unreviewed drafts.

## Writing new tests

- Synthetic data only.
- For every "must be denied" test, first show the owner succeeding, then check nothing changed.
- In Playwright, find elements by role and accessible name. Required fields show an asterisk hidden from screen readers, so use the `field(scope, name)` helper rather than `getByLabel`.
- Run `expectAccessible` on every new page a flow reaches.
