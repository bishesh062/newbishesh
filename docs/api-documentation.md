# API documentation

The REST API is served under `/api`. Every route, with its parameters, request body and who may
call it, is described in an **OpenAPI 3.1** document generated from the code itself:

| | |
|---|---|
| Interactive reference (Swagger UI) | `http://localhost:4000/api/docs` |
| OpenAPI document (JSON) | `http://localhost:4000/api/openapi.json` |

Both are on in development and **off in production** unless `API_DOCS_ENABLED=true`. They are
built from the live route table and the Zod validation schemas
(`server/src/common/openapi.js`), so they cannot drift from the code; a test fails if any route is
missing from the document. Response bodies are not described field by field yet: see the services
and [database-reference.md](database-reference.md).

This page covers the conventions that apply to every route.

## Requests

- JSON bodies (`Content-Type: application/json`), at most 200 kB. Unknown fields are dropped.
- File uploads are `multipart/form-data` with one file field (usually `file`). PDFs and JPG, PNG or
  WebP images only, checked by their content; at most `MAX_UPLOAD_MB` (10 MB by default).
- Dates and times are ISO 8601 strings in UTC (`2026-12-17T04:15:00.000Z`); calendar days are
  `YYYY-MM-DD` in Nepal time unless a route says otherwise.
- Money is in rupees (NPR) in requests and responses; it is stored in paisa.
- Ids are MongoDB ObjectIds (24 hex characters). A malformed id returns 400, not 404.

## Responses

Success:

```json
{ "data": { "...": "..." } }
```

Lists that page:

```json
{ "data": [ ... ], "meta": { "page": 1, "limit": 20, "total": 57, "totalPages": 3 } }
```

`page` starts at 1; `limit` is 1–100 (default 20). `204 No Content` has no body.

Errors always have the same shape:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Some fields are missing or invalid",
    "details": [{ "path": "email", "message": "Enter a valid email address" }],
    "requestId": "6f1c…"
  }
}
```

| Status | `code` | Meaning |
|---|---|---|
| 400 | `VALIDATION_ERROR`, `BAD_REQUEST` | Input rejected. `details` lists each field (body fields by name, others as `query.page`, `params.id`). |
| 401 | `UNAUTHENTICATED` (and specific codes such as an expired token) | Sign in, or refresh the access token. |
| 403 | `FORBIDDEN` (and specific codes, e.g. unverified email) | Signed in but not allowed. |
| 404 | `NOT_FOUND` | Missing, or not visible to you. Other people's records return 404, not 403. |
| 409 | `CONFLICT`, `INVALID_STATE` | Duplicate, or the record is no longer in a state that allows this (e.g. the order was already dispensed). |
| 413 | `PAYLOAD_TOO_LARGE` | Body or file too large. |
| 429 | `RATE_LIMITED` | Too many requests; see `RateLimit` headers. |
| 500 | `INTERNAL_ERROR` | Unexpected; the message is generic. Quote the `requestId` to match server logs. |

Every response carries `X-Request-Id`. A client may send its own `X-Request-Id` (8–64 letters,
digits, `-` or `_`).

## Authentication

1. `POST /api/auth/login` with `{ email, password }` returns
   `{ data: { accessToken, user, ... } }` and sets the refresh cookie `hc_refresh`
   (http-only, `SameSite=Strict`, `Secure` in production, path `/api/auth`).
2. Send the access token on every call: `Authorization: Bearer <accessToken>`. It lives 15 minutes
   (`JWT_ACCESS_TTL_SECONDS`). Keep it in memory, not in local storage.
3. When it expires (401), call `POST /api/auth/refresh` with the cookie. It returns a new access
   token and rotates the cookie. Reusing an old refresh token signs that device out.
4. `POST /api/auth/logout` ends the session on this device; `GET /api/auth/sessions` lists devices.

Five failed sign-ins lock the account for 15 minutes. Some actions also need a verified email
address. The access rules of each route (public, signed in, role, organisation permission) are in
its description and in the `x-roles` field of the OpenAPI document.

## Rate limits

Counted per client IP address (set `TRUST_PROXY` correctly behind a proxy, or every visitor shares
the proxy's address):

| Scope | Limit |
|---|---|
| All of `/api` | 300 requests a minute |
| Sign-in, registration, password reset | 30 per 15 minutes |
| Emails sent on request (verification, password reset) | 10 an hour |
| Map searches (place search, directions, nearby hospitals) | 30 a minute |

Responses include the standard `RateLimit` and `RateLimit-Policy` headers. Counts are kept in
MongoDB (`RATE_LIMIT_STORE=mongo`), so they are shared by all API processes and survive a restart;
addresses are stored as SHA-256 hashes. If the store cannot be reached, requests are allowed and a
warning is logged.

## Route groups

| Prefix | What it covers | Access |
|---|---|---|
| `/health`, `/health/ready`, `/meta` | Liveness, readiness, public settings (including the specialisations currently offered) | Public |
| `/auth` | Registration, sign-in, refresh, email verification, password reset; two-factor sign-in (`/auth/login/mfa`, `/auth/mfa/...`) | Public (mostly) |
| `/me` | Own account, notification settings and `GET /me/export` (all of one's own data as a JSON file download, not wrapped in `data`; 5 an hour); sessions and password change are under `/auth` | Signed in |
| `/doctors` | Public doctor directory and slots; a doctor's own profile and availability | Mixed |
| `/organizations` | Hospital and pharmacy registration, profile, members; nested `affiliations`, `appointments`, `inventory`, `orders`, `reports` | Members with permissions |
| `/hospitals`, `/pharmacies`, `/medicines` | Public directory, availability and listed prices (verified sources only) | Public |
| `/appointments` (+ `/consultation`, `/prescriptions`) | Booking, visit notes, prescriptions | Patient, doctor |
| `/prescriptions`, `/medications` | Prescriptions, PDFs, medication reminders and doses | Patient, doctor |
| `/patients` | The patient's own profile, medical history, appointments, prescriptions, orders and consents (`/patients/me/...`); doctors see a patient's documents only with consent | Patient (doctor with consent) |
| `/files`, `/memberships`, `/notifications` | Private files, invitations, in-app notifications | Signed in |
| `/expenses` | Expenses, budgets, exports | Patient |
| `/symptoms` | Symptom assessment (works without sign-in) | Public, saved when signed in |
| `/emergency` | Emergency contacts (admin-verified) and nearby hospitals | Public |
| `/maps` | Place search, directions, travel times (through the server) | Public, rate limited |
| `/health-content`, `/announcements` | Published articles and notices | Public |
| `/site` | `GET /site/pages/:slug` (about, how-it-works, contact, privacy, terms: the published version, with whether a legal review covers it) and `GET /site/settings` (published contact address) | Public |
| `/admin` | Verification, users, medicines, content, emergency contacts, site pages (`/admin/site`: drafts, publishing, versions, legal review records, contact settings), specialisations (`/admin/specializations`), audit log, system status | Super Admin |

## Health checks

- `GET /api/health` – the process is up (no database call). Use it for container liveness checks.
- `GET /api/health/ready` – 200 when the database answers and a worker has reported in the last two
  minutes; otherwise 503 with what is wrong. Use it for load balancers and uptime monitors.

## Example

```bash
# sign in (stores the refresh cookie in cookies.txt)
curl -s -c cookies.txt -H 'Content-Type: application/json' \
  -d '{"email":"patient@demo.example.test","password":"<password>"}' \
  http://localhost:4000/api/auth/login

# call a protected route
curl -s -H "Authorization: Bearer <accessToken>" http://localhost:4000/api/me

# get a new access token
curl -s -b cookies.txt -c cookies.txt -X POST http://localhost:4000/api/auth/refresh
```
