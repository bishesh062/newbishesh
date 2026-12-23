/**
 * First version of each site page, stored in MongoDB the first time the page is needed. After
 * that, administrators edit the pages in the app (Admin → Site pages); changing this file does not
 * change pages that already exist.
 *
 * Format (also used by the editor): "## " starts a heading, "- " a bullet point, and a blank line
 * separates paragraphs. "{appName}" is replaced with APP_NAME when the page is shown.
 */
export const DEFAULT_PAGES = Object.freeze({
  about: {
    title: 'About',
    intro: '{appName} connects patients, doctors, hospitals and pharmacies in Nepal through one secure platform.',
    body: `## What the platform does
- Preliminary symptom guidance that helps people decide how urgently to seek care.
- Verified doctor profiles, appointment booking and digital prescriptions issued only by verified doctors.
- Hospital and pharmacy discovery, reported medicine prices and prescription orders.
- Personal health records, medication reminders and healthcare expense tracking.

## What it does not do
It does not diagnose illness, does not prescribe medicine automatically and does not report live hospital bed or staff availability. Information marked as "Demo data" is synthetic and exists only for demonstration.

## Project status
This is an academic and portfolio project. Before real-world use it requires clinical validation of the symptom rules, professional verification processes, a security assessment and legal review.`,
  },
  'how-it-works': {
    title: 'How it works',
    intro: '',
    body: `## For patients
- Create an account and verify your email address.
- Add your medical history, allergies and emergency contacts.
- Use the symptom checker for preliminary guidance, then book a verified doctor if needed.
- Choose whether to share your records with the doctor for the appointment.
- Receive your prescription, send it to a verified pharmacy, set medication reminders and track expenses.

## For doctors
- Register with your Nepal Medical Council number and upload your credentials.
- After verification, set your availability, manage appointments, record consultations and issue prescriptions.
- Accept affiliation invitations from hospitals you work with.

## For hospitals and pharmacies
- Register the organization, set its location and upload registration documents.
- After verification, the organization appears publicly. Invite staff with role-based permissions.
- Hospitals manage departments, services and doctor affiliations; pharmacies manage inventory, prices and prescription orders.`,
  },
  contact: {
    title: 'Contact',
    intro: 'Questions about the platform, verification or your account.',
    body: `For questions about a specific doctor, hospital or pharmacy, please contact them directly using the details on their profile.`,
  },
  privacy: {
    title: 'Privacy policy',
    intro: '',
    legalReviewRequired: true,
    body: `## Information we collect
- Account details: name, email, phone number and password (stored only as a secure hash).
- Health information you choose to enter: history, allergies, conditions, documents, symptom assessments.
- Information created by your care: appointments, consultation notes, prescriptions and pharmacy orders.
- Expenses and receipts you record.

## How access is controlled
- Doctors can see your medical information only when you grant consent, and you can revoke it.
- Pharmacies see only the prescription and contact details needed to process an order you send them.
- Administrators verify professionals and organizations; they do not browse patient records.
- Access to medical records is logged and visible to you under Privacy & consent.

## Notifications
Emails and push notifications do not include medical details unless you enable that option.

## Your choices
You can update your information, manage consent, sign out other devices, change notification preferences and download all your data (Account settings) at any time.`,
  },
  terms: {
    title: 'Terms and conditions',
    intro: '',
    legalReviewRequired: true,
    body: `## Not a substitute for medical care
Symptom assessments and health information are preliminary guidance only. They are not a diagnosis. Always consult a qualified healthcare professional, and call emergency services in an emergency.

## Professional accounts
Doctors, hospitals and pharmacies must provide accurate registration information. Accounts may be suspended if information is false or misused.

## Prices and availability
Medicine prices and stock are reported by pharmacies and may change. A price is confirmed only when a pharmacy confirms your order. Hospital listings do not guarantee bed, staff or service availability.

## Acceptable use
Do not access information you are not authorized to see, upload harmful files, or misuse prescriptions.`,
  },
});

/**
 * Turns page text into blocks the web app renders as plain text (never as HTML):
 * { type: 'heading' | 'paragraph', text } and { type: 'list', items }.
 */
export function toBlocks(body) {
  const blocks = [];
  let paragraph = [];
  let list = null;
  const flush = () => {
    if (paragraph.length) blocks.push({ type: 'paragraph', text: paragraph.join(' ') });
    paragraph = [];
    if (list) blocks.push({ type: 'list', items: list });
    list = null;
  };
  for (const raw of String(body ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) {
      flush();
    } else if (line.startsWith('## ')) {
      flush();
      blocks.push({ type: 'heading', text: line.slice(3).trim() });
    } else if (/^[-*] /.test(line)) {
      if (paragraph.length) flush();
      (list ??= []).push(line.slice(2).trim());
    } else {
      if (list) flush();
      paragraph.push(line);
    }
  }
  flush();
  return blocks;
}
