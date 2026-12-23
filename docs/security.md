# Security

How the platform protects accounts and health information, what is tested, and what is still open.
It is a record of the current implementation, not a certification: the platform has not had an
independent security review or penetration test.

## Accounts and sessions

- **Passwords** are hashed with bcrypt (`BCRYPT_ROUNDS`, 12 by default): at least 8 characters
  with a letter and a number, at most 128. Plain-text passwords are never stored or logged.
- **Lockout:** five failed sign-ins lock an account for 15 minutes; sign-in, registration and
  reset requests are also rate-limited per IP.
- **Tokens:** a signed access token (HS256, issuer and audience checked) lives 15 minutes and is
  kept in browser memory only. The refresh token is a random value stored as a SHA-256 hash, sent
  in an http-only, `SameSite=Strict` cookie limited to `/api/auth` (`Secure` in production). It
  rotates on every use; reusing an old one revokes that session.
- **Email verification and password reset** use single-use, hashed, expiring tokens. The reset
  request answers the same whether or not the account exists. A password change or reset signs
  out other devices.
- Users can list and end their sessions (`/api/auth/sessions`).
- **Administrators:** there are no built-in accounts. The first Super Admin is created on the
  server with `npm run create-admin`.
- **Two-factor sign-in** (optional, per account, in Account settings) with an authenticator app
  (TOTP, RFC 6238):
  - The secret is encrypted with AES-256-GCM using `MFA_ENCRYPTION_KEY`, which is never stored in
    the database. Without the key, setup is switched off and the page says so.
  - Ten single-use recovery codes are shown once and stored only as SHA-256 hashes.
  - Each code is accepted once (a replayed code is refused). After the password, a sign-in token
    lasts 5 minutes and allows 5 wrong codes; then the password is needed again.
  - Turning it off or making new recovery codes needs the password and a code. Turning it on signs
    out other devices. The person is emailed when it is turned on or off, when a recovery code is
    used and when an administrator resets it; every change is in the audit log.
  - **Administrator reset** (Admin → Users) is for people who lost both their phone and their
    recovery codes. It needs a written reason and a confirmation that the person's identity was
    checked outside the platform (for example a video call or in person, not only by email). It
    is the weakest point of the scheme: decide who may do it and how identity is checked.
  - It is not required for any role yet. Ask Super Admins and organisation owners to turn it on.

## Access control

Every rule is enforced on the server; the web app only hides what a user cannot use.

- **Roles** (`patient`, `doctor`, `super_admin`) gate whole areas (`requireRole`).
- **Organisations:** staff act through a membership with a role and permissions (for example
  `pharmacy.inventory.manage`). Every organisation route checks the membership and the
  organisation type, and every query is filtered by that organisation, so one pharmacy or hospital
  never sees another's data.
- **Ownership:** patient data is always queried with the patient's id. Other people's records
  return 404, so ids cannot be probed.
- **Consent:** a doctor can open a patient's documents only while the patient's consent for that
  doctor is active. Patients can revoke it at any time.
- **Verification:** doctors, hospitals and pharmacies appear publicly only after an administrator
  has checked their documents. Unverified listings are never shown as verified, and demo data
  never carries a "Verified" badge.
- **Clinical actions:** only the prescribing doctor can amend or revoke a prescription;
  prescription-only medicines are dispensed only against a valid prescription, checked again at
  the moment of dispensing; controlled medicines cannot be ordered online.

## Input, files and output

- All input is validated with Zod schemas (types, lengths, enums, http(s)-only URLs). Unknown fields
  are dropped, and keys starting with `$` or naming prototypes are removed before validation,
  which blocks MongoDB operator injection.
- JSON bodies are limited to 200 kB, uploads to `MAX_UPLOAD_MB`.
- **Uploads:** PDFs and JPG/PNG/WebP images only, checked by their content (magic bytes), not by
  name or the declared type. Files are stored outside any public folder under random server-made
  keys and served only through access-checked routes with `Content-Disposition` and
  `X-Content-Type-Options: nosniff`.
- Text written by users (articles, notes, announcements) is rendered as text by React, never as
  HTML.
- **Security headers** (helmet): HSTS in production, `nosniff`, frame and referrer policies. When
  the API serves the web app it adds a Content Security Policy: scripts, styles and connections from
  the site only, images also from the map tile server (`MAP_TILE_ORIGIN`), no plugins, no framing by other
  sites.
- **CORS** allows only the origins in `CORS_ORIGINS`, with credentials.

## Privacy

- **No external AI service is used.** Symptom assessment is a local, rule-based engine; no health
  information leaves the server for analysis.
- **Location:** the browser asks for permission only when the user presses the location button.
  Coordinates are rounded (about 100 m) before any map provider sees them, and they are neither
  stored nor logged. Provider keys stay on the server.
- **Notifications:** email, push and lock-screen previews of health-related notifications are
  generic ("Reminder", "You have a new update") unless the user has turned on details.
- **Logs** record the method, path (no query string), status, duration and request id. Request
  bodies, headers, cookies and tokens are not logged, and the logger redacts `authorization`,
  `cookie`, `password`, `token` and `refreshToken` fields if they ever appear. The admin system page
  scrubs addresses and long tokens from job error text.
- **Audit log:** verification decisions, role and membership changes, content publishing and
  other administrative actions are recorded with actor, target and request id, without health
  details.

## Secrets and configuration

- Secrets come only from environment variables. `server/.env` and `deploy/production.env` are
  git-ignored; the committed templates contain placeholders only.
- Nothing secret is built into the web app: every `VITE_` value ends up in public JavaScript, and
  `client/.env.example` says so.
- In production the server refuses to start with a JWT secret shorter than 32 characters,
  insecure cookies, the console email provider, a missing database address or an http site
  address. API docs are off by default in production.

## Testing

- `server/tests/integration/security-matrix.test.js` runs every attack in the specification
  against one synthetic data set: patients reading each other's records, cross-organisation access,
  unverified doctors prescribing, role escalation through mass assignment, forged and expired
  tokens, refresh-token reuse, operator injection, prototype keys, oversized and malformed bodies,
  disguised uploads, headers and CORS. Each check also confirms that nothing changed in the
  database.
- Five safeguards were removed one at a time to confirm the tests fail without them
  ([testing.md](testing.md)).
- CI runs `npm audit --audit-level=high` on every push. The last local audit found
  0 known vulnerabilities.

## Production checklist

- [ ] `MFA_ENCRYPTION_KEY` set (`openssl rand -base64 32`), kept with the other secrets and in
      the secrets backup, different per environment. Super Admins have two-factor sign-in on.
- [ ] Long random `JWT_ACCESS_SECRET`, different per environment; rotate it if leaked (this signs
      everyone out after at most 15 minutes).
- [ ] HTTPS only; `COOKIE_SECURE=true`; `TRUST_PROXY` matches the number of proxies.
- [ ] MongoDB not reachable from the internet; its own user and password; TLS for remote
      connections; encrypted disk or Atlas encryption at rest.
- [ ] Uploaded files are in MongoDB (GridFS) by default and covered by the database's encryption
      and backups. If `STORAGE_DRIVER=local` is used instead, the storage volume is private,
      encrypted at rest and backed up with the database.
- [ ] Real email provider with SPF, DKIM and DMARC for the sending domain.
- [ ] Super Admin accounts limited to the people who need them, with strong unique passwords.
- [ ] Backups encrypted and a restore tested ([backup.md](backup.md)).
- [ ] Log retention set, and logs kept where only operators can read them.
- [ ] Dependencies updated and `npm audit` clean before each release.

## Open items

- **Legal review.** Storing health information in Nepal is subject to national law, including the
  Individual Privacy Act, 2075 (2018). Consent texts, retention periods, data residency and breach
  procedures have not been reviewed by a lawyer.
- **Retention and deletion.** Patients can download all their data (Account settings → Your data),
  but there is no self-service account closure, and retention periods are not decided. A proposed
  policy is in [data-retention.md](data-retention.md).
- **Two-factor sign-in is optional** for every role, including Super Admins. Losing `MFA_ENCRYPTION_KEY` means
  every person with it on needs a recovery code or an administrator reset.
- **Field-level encryption** is not used; protection at rest depends on the database and disk.
- **Rate limits fail open.** Counters are shared in MongoDB; if the database is unreachable,
  requests are allowed (and logged) instead of refused, so limits do not apply during an outage.
- **No independent penetration test** has been done.

## Reporting a problem

Report suspected vulnerabilities privately to the operators of the deployment (the contact address
shown on the site), not in a public issue. Include steps to reproduce and the `X-Request-Id` of a
failing request if you have one.
