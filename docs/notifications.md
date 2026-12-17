# Notifications, reminders and announcements

How the platform tells people things, what it sends outside the app, and how to set up delivery.

## Channels

| Channel | When it is used | Set up |
|---|---|---|
| In-app (bell icon) | Always stored, for every notification | Nothing to configure |
| Email | When the person allows email and that kind of notification | `EMAIL_PROVIDER` and its settings (below) |
| Browser push | When the person turned push on in their browser | VAPID keys (below) |
| SMS | Not integrated. `SMS_PROVIDER` accepts only `none` or `console` | — |

People choose in **Account settings** which kinds they receive outside the app: appointment reminders, medication reminders, order updates and announcements.

## What leaves the app

Notifications about health (prescriptions, appointments, medicines) are marked sensitive. For those, email and push show a generic preview, for example "Reminder: A scheduled reminder is due. Open the app to see it.", unless the person turned on **Show details in notifications**. The full text is shown only in the app, after signing in.

## The background worker

Emails, push messages, reminders and announcement notifications are sent by a background worker. Jobs are stored in MongoDB.

- **Development:** `RUN_JOBS_IN_PROCESS=true` runs the worker inside the API.
- **Production:** set it to `false` and run `npm run worker -w server` as its own process.
- A failed job is tried again after 30 seconds, then 1, 2 and 4 minutes (5 attempts in all). After that it shows as failed on the system status page, where it can be retried.
- Each worker reports a heartbeat every 30 seconds. If none has reported for 2 minutes, the system status page shows a critical problem: nothing is being sent.
- Jobs are claimed atomically, and reminders and announcement notifications carry de-duplication keys, so more than one worker should not send anything twice. This has only been tested with one worker.

## Email

| `EMAIL_PROVIDER` | Behaviour |
|---|---|
| `console` (default) | Prints each email to the server log, marked "not delivered". Development only. |
| `memory` | Keeps emails in memory. Automated tests only. |
| `smtp` | Sends through `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`. |
| `resend` | Sends through Resend with `RESEND_API_KEY`. |

`EMAIL_FROM` sets the sender. In production the server refuses to start with `console` or `memory`.

To check delivery, open **System status → Send test email**. Success means the provider accepted the message, not that it reached the inbox. Real SMTP and Resend delivery have not been tested.

## Browser push

1. Run `npm run vapid-keys -w server` and put the keys in `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`. Set `VAPID_SUBJECT` to a `mailto:` address you read.
2. People turn push on in **Account settings**. The browser asks for permission only when they press the button.

Without keys the setting says push is not configured. **Push delivery has not been tested live.** On the status page, "sent" means the browser's push service accepted the message. It does not confirm the device showed it.

## Medication reminders

- Reminders come only from the patient's own active prescriptions.
  - The prescriber's wording is shown read-only.
  - The patient must confirm that the reminders follow it.
  - The number of daily times must match the prescribed frequency.
  - Wording the app cannot read asks the patient to use the times their doctor or pharmacist gave them.
- Times are in the account's time zone (Asia/Kathmandu by default) and move with it when it changes. Reminders stop when the course ends.
- The worker checks for due doses every 30 seconds. In the live test the reminder arrived 29 seconds after its time.
- A dose not marked within the chosen time (30 minutes to 4 hours) is shown as "Not recorded". If the patient asked for it, an alert follows. The alert says to check the leaflet or ask a pharmacist or doctor, and never to change the dose or schedule on their own. **Nothing suggests taking a double or extra dose.**
- **When the doctor amends the prescription**, the reminders pause and the patient is asked to set them up from the new version.
- **When the doctor revokes it**, the reminders stop. Either way the patient gets an in-app notice.
- Appointment reminders go out 24 hours and 1 hour before the appointment.

## Announcements

Super Admins write announcements under **Announcements**, for example planned maintenance.

- **Audience:** everyone (including visitors), signed-in users, patients, doctors, or hospital and pharmacy staff.
- **Showing:** an announcement appears in a banner on the public pages and in every portal, from its start until its end or until it is archived. People can dismiss it on their device.
- **Sending as a notification:** this is optional. It goes out when the announcement starts, in batches of 200, and skips people who turned announcements off.
  - Archiving before the start cancels it. Once sent, it cannot be recalled.
  - After sending, the audience cannot be changed.
  - Large audiences mean one email per person who allows announcement emails, so check the email provider's sending limits first.
- Announcements are for service notices. Do not put health advice or personal information in them.

## System status

**System status** (Super Admin only) shows:
- the database;
- workers and the job queue, including recent failures with a Retry button;
- email and push delivery in the last 24 hours;
- maps, security settings and safety content.

At the top it lists what needs attention, most serious first.

It shows counts and settings only. Job contents are never returned, and error text is scrubbed of email addresses and long tokens.
