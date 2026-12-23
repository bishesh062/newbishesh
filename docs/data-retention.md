# Data retention, deletion and recovery

> **Proposal, not yet decided.** This page sets out what the platform does today and a proposed
> policy for the rest. The retention periods must be confirmed with a lawyer familiar with Nepal's
> rules on health records and personal data (including the Individual Privacy Act, 2075) and with
> the clinical organisations using the platform. Until then, nothing clinical is deleted.

## What happens today

| Data | Current behaviour |
|---|---|
| Email-verification and password-reset tokens | Deleted automatically when they expire (TTL index). |
| Sign-in sessions | Deleted automatically when they expire (TTL index). |
| Finished background jobs | Deleted 14 days after completion. |
| In-app notifications | Deleted after one year. |
| Medical records and uploaded files | Soft delete: the record is hidden from everyone (`deletedAt`) and kept; the uploaded file's bytes are deleted from storage at once and cannot be restored from the live system (only from a backup). |
| Prescriptions | Never deleted. Amendments create a new version; revocation is recorded. |
| Visit notes | Never deleted. Amendments keep the time and reason. |
| Appointments, pharmacy orders, stock movements | Never deleted; cancellations are recorded. |
| Expenses and budgets | Deleted when the patient deletes them (they are the patient's own notes). |
| Audit log | Never deleted. |
| Accounts | Can be suspended by an administrator. No self-service closure. |
| Backups | Whatever the operator configures ([backup.md](backup.md)). |

Patients can download everything held about them at any time: **Account settings → Your data →
Download my data** (`GET /api/me/export`). Each download is recorded in the audit log.

## Proposed policy

### Principles

- Keep clinical records (prescriptions, visit notes, dispensing records) as long as the law and
  the responsible clinicians require, because other people's safety and legal duties depend on
  them.
- Delete or anonymise everything else when it is no longer needed.
- A patient's request to close their account ends their use of the service. It does not erase
  records that a doctor, hospital or pharmacy must keep.
- Backups follow the same rules, delayed by the backup retention period.

### Proposed periods (to be confirmed)

| Data | Proposed retention | After that |
|---|---|---|
| Prescriptions, visit notes, dispensing records (orders with prescription items, stock movements) | The legal minimum for medical records in Nepal, or 10 years after the last entry if that is longer; longer for minors (until adulthood plus the same period) | Anonymise the patient or delete |
| Appointments without visit notes, cancelled orders | 2 years | Delete |
| Medical documents uploaded by the patient | Until the patient deletes them, or the account is closed | Soft delete, then remove the file after 30 days |
| Symptom checks | 1 year | Delete |
| Expenses, budgets, medication reminders and doses | Until the patient deletes them, or the account is closed | Delete |
| Consents | As long as the records they gave access to | Delete with them |
| Notifications | 1 year (current) | Delete |
| Audit log | 6 years | Delete |
| Server logs | 30–90 days | Delete |
| Closed accounts (name, contact details) | 30 days after closure, unless linked clinical records must be kept | Anonymise the user record; keep only what the clinical records need to stay attributable |
| Backups | 7 daily, 4 weekly, 12 monthly ([backup.md](backup.md)) | Delete |

### Account closure (to be built)

1. The patient asks to close their account and confirms with their password.
2. Sessions end immediately; the account can no longer sign in; reminders and notifications stop;
   active consents are revoked; open orders and future appointments are cancelled with a notice to
   the doctor or pharmacy.
3. Data the patient owns alone (expenses, reminders, symptom checks, self-uploaded documents) is
   deleted after a 30-day grace period in which the patient can change their mind.
4. Clinical records remain with the doctor, hospital or pharmacy for the retention period, linked
   to an anonymised account record.
5. The patient is offered a data download before closing.

### Recovery

- Soft-deleted records can be restored by an operator during the grace period; an uploaded
  file's contents cannot (they are deleted at once), except from a backup.
- After the grace period, only backups can bring data back, until they too expire.
- Restoring a backup can bring back data deleted since: after a restore, re-apply any deletions
  recorded after the backup date (keep a list of closure and deletion requests for this reason).

## Decisions needed

- [ ] Legal minimum retention for each kind of clinical record, and who is the record holder
      (the platform operator, or each hospital and pharmacy).
- [ ] Whether data must stay in Nepal (affects hosting and backups).
- [ ] Retention of the audit log and server logs.
- [ ] Process and response time for access, correction and deletion requests.
- [ ] Breach notification procedure.

Once decided, implement the scheduled clean-ups as periodic jobs (the job queue already supports
them) and account closure as described, and update this page.
