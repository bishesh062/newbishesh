# Medical safety

The platform helps people find care and organise their health information. It does **not**
diagnose, prescribe or replace a health professional. This page records the safety rules built
into it, what still needs qualified review, and how the rules are tested.

## Principles

1. **Emergency help first.** The emergency page needs no sign-in, loads with the app and shows
   danger signs and first-aid guidance before anything else. Nothing (sign-in, maps, the network)
   may delay it.
2. **No diagnosis, no prescribing by software.** Symptom assessment gives an urgency level and
   what to do next, never a disease name presented as a diagnosis and never a medicine or dose.
   Only verified doctors write prescriptions.
3. **Nothing invented.** Doctors, hospitals, pharmacies, emergency numbers, medicine information,
   availability and prices come from verified people and organisations or from administrators
   citing a source. Unverified or demonstration data is labelled as such and never shown as
   verified.
4. **Say what is uncertain.** Estimates say they are estimates; a listing says nothing about beds
   or staff; an unreviewed rule set says it is unreviewed.

## Symptom assessment

- A local rule engine (`server/src/modules/symptoms/ruleset.js`); no external AI service, and no
  health information leaves the server.
- **Danger signs are checked first.** If one is reported (15 in the current set, including
  unresponsiveness, severe breathing difficulty, chest pain, stroke signs, severe bleeding,
  seizures, thoughts of self-harm, poisoning, anaphylaxis and pregnancy danger signs), the answer
  is emergency guidance at once, even when age or other details are missing.
- Free text is matched in English, romanised Nepali and Devanagari, including word stems and
  negation ("no chest pain" is not a danger sign). A danger sign written as negated is shown back
  in the person's own words, with a prompt to go back to the danger-sign questions if it was
  misread.
- Results are one of four urgency levels (emergency, urgent, see a doctor soon, self-care with
  warning signs); every matching rule counts and the most urgent wins. Each result has
  plain-language next steps and "get help immediately if…" warnings.
- Missing information is asked for instead of guessed (but never holds back a danger sign).
  Descriptions the rules do not recognise lead to "see a doctor", never to self-care.
- It runs without sign-in; when signed in, the assessment is saved with the rule-set version.
- **The rule set is an unreviewed draft (`2026.12-draft.1`).** The app shows this until a
  clinician review is recorded by an administrator (name, qualification, registration number,
  date). The rules must be reviewed by qualified clinicians familiar with Nepal before real use.

## Emergency numbers

- None are built in. Administrators add them with the source they checked; numbers not yet
  verified are shown with a "not yet verified" label.
- When none are configured, or the server cannot be reached, the page says so and tells people to
  call their local emergency number or go to the nearest hospital. The last loaded numbers are
  kept on the device and shown, with the date they were saved, when the server cannot be reached
  (until 31 Dec 2026 the page said this but showed an empty list; fixed and covered by
  `EmergencyPage.test.jsx`).
- Nearby hospitals: verified platform hospitals and map results are labelled separately. The page
  states that a listing says nothing about beds, staff or an open emergency department. A slow map
  service never delays the instructions on the same page.

## Doctors, hospitals and pharmacies

- Registration does not make anyone public. An administrator checks the submitted licence and
  registration documents (for example Nepal Medical Council registration for doctors, Department
  of Drug Administration registration for pharmacies) and records the decision.
- Only verified doctors can be booked and can prescribe; only verified pharmacies appear in
  medicine availability.
- Demo records created by `npm run seed` show a "Demo data" badge and never a "Verified" badge.

## Medicines and orders

- Medicine entries are maintained by administrators. Publishing requires a cited source; entries
  hold no doses (dosing comes from the prescriber and the leaflet).
- Prescription-only medicines are dispensed only against a valid prescription from a verified
  doctor, re-checked at the moment of dispensing. Controlled medicines cannot be ordered online.
- Prices are labelled by what they are: a pharmacy's listed price and when it was set, an estimate
  ("not the final price"), a price confirmed by the pharmacy, or an amount recorded at hand-over.
  No amount is presented as a guaranteed bill.

## Prescriptions and reminders

- Prescriptions carry an integrity hash; amendments create new versions; revocation is recorded
  and shown.
- Before issuing, the server compares the medicines with the patient's recorded allergies and
  current medicines and flags duplicates (by name only). The doctor must tick that they reviewed
  the warnings. The tick covers only the medicines it was given for: if the doctor changes a
  medicine, the server checks again and any new warning needs its own tick (fixed 31 Dec 2026;
  before, the old tick let new warnings through unseen).
- Medication reminders are created only from the patient's own active prescription, with the
  prescriber's wording shown read-only, and the patient confirms the times match it. Unclear
  frequencies ask the patient to use times their doctor or pharmacist gave them.
- A missed dose is shown as "Not recorded", with advice to check the leaflet or ask a pharmacist or
  doctor. Nothing ever suggests a double or extra dose.
- Amending a prescription pauses its reminders; revoking it stops them.

## Health information

- Articles must cite identifiable, evidence-based sources and be reviewed by a licensed clinician
  before publishing; editing after review cancels the approval. See
  [health-content.md](health-content.md).
- **No articles are included.** The page says so until reviewed articles are published.

## Notifications

Health-related email, push and lock-screen previews are generic ("Reminder") unless the patient
turns on details. See [notifications.md](notifications.md).

## Tests

`server/tests/integration/medical-safety.test.js` checks every danger sign; free text in all three
scripts; missing and uncertain information; that guidance never names medicines or doses; that
guidance still works with outside services down; and that unverified information is labelled and
unlisted. The browser tests run the emergency page and symptom checker on a phone, also with the
server unreachable. See [testing.md](testing.md).

## Before real use

- [ ] Clinical review of the symptom rules, danger signs and wording (English and Nepali), recorded
      in the app.
- [ ] Emergency numbers added from official sources and checked regularly.
- [ ] Medicine entries reviewed against Department of Drug Administration rules (prescription
      status, controlled medicines).
- [ ] Health articles written and clinically reviewed.
- [ ] Legal review of the service's medical disclaimers and consent texts.
- [ ] A named clinical safety lead and a way for users and staff to report safety concerns.
