# Database design

MongoDB 8 through Mongoose 9. This page explains how the collections fit together and the rules
that hold across them. The field-by-field reference, with every index, is generated from the models:
[database-reference.md](database-reference.md) (`npm run docs:db -w server`).

## Main entities

```
User ─┬─ PatientProfile            (role patient: medical profile)
      ├─ PractitionerProfile        (role doctor: licence, specialities, availability, verification)
      ├─ Session                    (one per signed-in device; hashed rotating refresh token)
      ├─ ActionToken                (hashed email-verification / password-reset tokens, auto-expire)
      ├─ Membership ── Organization (hospital or pharmacy staff, role + permissions)
      ├─ Notification, PushSubscription
      └─ AuditLog (actor)

Organization (type hospital | pharmacy, verification status)
      ├─ HospitalDetails            (departments, services, emergency availability)
      ├─ PharmacyDetails            (licence, delivery)
      ├─ DoctorAffiliation ── PractitionerProfile
      ├─ InventoryItem ── Medicine ── StockMovement (append-only history)
      └─ PharmacyOrder ── Prescription (optional)

Patient (User) ── Appointment ── Doctor (User)
                       └─ Consultation ── Prescription (versions, integrity hash)
Patient ── MedicalRecord ── FileObject     (documents; shared only through Consent)
Patient ── Consent ── Doctor               (active | revoked)
Patient ── MedicationSchedule ── MedicationDose  (reminders from a prescription)
Patient ── Expense, ExpenseBudget
Patient ── SymptomAssessment               (rule-set version recorded)

Medicine, HealthArticle, Announcement, EmergencyContact, RulesetReview   (admin-maintained)
Job, WorkerHeartbeat                                                     (background work)
```

All relations are stored as ObjectId references. The code does not rely on multi-document
transactions: state changes are conditional updates (for example "move this order to dispensed
only if it is still ready"), so two people acting at once cannot both succeed.

## Rules that apply across collections

- **Roles and organisations.** A `User` has platform roles (`patient`, `doctor`,
  `super_admin`; usually one). Hospital and pharmacy staff are ordinary users with a `Membership` that gives a
  role and permissions inside one organisation. Every organisation query is filtered by the
  organisation id from the membership, so organisations never see each other's data.
- **Verification.** Doctors and organisations start unverified and are listed publicly only after
  an administrator verifies them (`verifiedBy`, `verifiedAt` and the reviewed documents are kept).
- **Patient data.** Patient-owned documents (records, expenses, schedules, assessments) carry the
  patient's user id and are always queried with it. A doctor opens a patient's documents only
  while the patient has an active `Consent` for that doctor.
- **Money** is stored as integers in paisa (`…Minor` fields) and converted to rupees only at the
  API boundary, so totals never suffer floating-point rounding. Currency is NPR.
- **Stock** never goes below zero. Every change to an `InventoryItem` writes a `StockMovement` with
  the actor, reason and resulting quantity. Stock leaves only at dispensing, all or
  nothing, and an order cannot be dispensed twice.
- **Prescriptions** store a SHA-256 hash of their content, so a later change to the stored data
  can be detected. Amendments create a new version; revocation keeps the record.
- **Files** live in private storage under random keys; the `FileObject` holds the owner, content
  type and size. Deleting a file or record is a soft delete (`deletedAt`).
- **Tokens and passwords** are never stored in plain text: passwords with bcrypt, refresh and
  action tokens as SHA-256 hashes. These fields are excluded from queries unless asked for
  (`select: false`).
- **Times** are stored in UTC. Dates that belong to a day in Nepal (appointments, doses, reports)
  are computed in the account's time zone, `Asia/Kathmandu` by default.
- **Audit.** Administrative and other sensitive actions write an `AuditLog` entry (actor, action,
  target, request id) without health details.
- **Demo data.** Records created by `npm run seed` carry `isSeedData: true` and are shown with a
  "Demo data" badge. `npm run seed -- --remove` deletes them and nothing else.

## Indexes

Indexes are declared on the schemas next to the queries that need them. The test suite checks that
the 17 most common queries use an index (`server/tests/integration/query-plans.test.js`).

- Development builds indexes when the server starts (`MONGODB_AUTO_INDEX=true`).
- Production sets `MONGODB_AUTO_INDEX=false` and runs `npm run db:indexes -w server` at each
  deployment. The script creates missing indexes and lists any index in the database that no model
  declares, without dropping it.

Notable ones: a unique email on `users`; 2dsphere indexes for "near me" searches (organisations,
doctors' practice locations, pharmacy stock); TTL indexes that delete expired action tokens and
sessions, finished jobs after 14 days and notifications after a year; unique partial indexes that
stop a doctor's slot from being booked twice and an order from being added to expenses twice.

## Retention

Nothing is deleted automatically except expired tokens and sessions, finished jobs (after 14
days) and in-app notifications (after a year).
Patient records, prescriptions, orders and audit entries are kept. A retention policy that meets Nepal's legal requirements for health records has not been decided;
a proposal is in [data-retention.md](data-retention.md).

## Backups

See [backup.md](backup.md).
