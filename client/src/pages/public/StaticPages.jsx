import { Alert, Button } from '../../components/ui/index.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { APP_NAME } from '../../utils/config.js';

function StaticPage({ title, intro, children }) {
  useDocumentTitle(title);
  return (
    <article className="container-page max-w-3xl py-12">
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      {intro && <p className="mt-3 text-lg text-slate-600">{intro}</p>}
      <div className="prose-simple mt-8">{children}</div>
    </article>
  );
}

export function AboutPage() {
  return (
    <StaticPage title="About" intro={`${APP_NAME} connects patients, doctors, hospitals and pharmacies in Nepal through one secure platform.`}>
      <h2>What the platform does</h2>
      <ul>
        <li>Preliminary symptom guidance that helps people decide how urgently to seek care.</li>
        <li>Verified doctor profiles, appointment booking and digital prescriptions issued only by verified doctors.</li>
        <li>Hospital and pharmacy discovery, reported medicine prices and prescription orders.</li>
        <li>Personal health records, medication reminders and healthcare expense tracking.</li>
      </ul>
      <h2>What it does not do</h2>
      <p>It does not diagnose illness, does not prescribe medicine automatically and does not report live hospital bed or staff availability. Information marked as “Demo data” is synthetic and exists only for demonstration.</p>
      <h2>Project status</h2>
      <p>This is an academic and portfolio project. Before real-world use it requires clinical validation of the symptom rules, professional verification processes, a security assessment and legal review.</p>
    </StaticPage>
  );
}

export function HowItWorksPage() {
  return (
    <StaticPage title="How it works">
      <h2>For patients</h2>
      <ul>
        <li>Create an account and verify your email address.</li>
        <li>Add your medical history, allergies and emergency contacts.</li>
        <li>Use the symptom checker for preliminary guidance, then book a verified doctor if needed.</li>
        <li>Choose whether to share your records with the doctor for the appointment.</li>
        <li>Receive your prescription, send it to a verified pharmacy, set medication reminders and track expenses.</li>
      </ul>
      <h2>For doctors</h2>
      <ul>
        <li>Register with your Nepal Medical Council number and upload your credentials.</li>
        <li>After verification, set your availability, manage appointments, record consultations and issue prescriptions.</li>
        <li>Accept affiliation invitations from hospitals you work with.</li>
      </ul>
      <h2>For hospitals and pharmacies</h2>
      <ul>
        <li>Register the organization, set its location and upload registration documents.</li>
        <li>After verification, the organization appears publicly. Invite staff with role-based permissions.</li>
        <li>Hospitals manage departments, services and doctor affiliations; pharmacies manage inventory, prices and prescription orders.</li>
      </ul>
      <Button to="/register" className="mt-4">Create an account</Button>
    </StaticPage>
  );
}

export function ContactPage() {
  const email = import.meta.env.VITE_CONTACT_EMAIL ?? 'support@example.org';
  return (
    <StaticPage title="Contact" intro="Questions about the platform, verification or your account.">
      <Alert tone="error" title="Medical emergency?">Do not use this page. Open Emergency assistance or call emergency services immediately.</Alert>
      <h2>Email</h2>
      <p>
        <a className="text-brand-700 underline" href={`mailto:${email}`}>{email}</a>
      </p>
      <p>For questions about a specific doctor, hospital or pharmacy, please contact them directly using the details on their profile.</p>
    </StaticPage>
  );
}

export function PrivacyPage() {
  return (
    <StaticPage title="Privacy policy">
      <Alert tone="warning" title="Draft">This policy is a draft for an academic project and has not been reviewed by a lawyer. It must be reviewed against Nepal’s Individual Privacy Act, 2075 (2018) and related healthcare regulations before real use.</Alert>
      <h2>Information we collect</h2>
      <ul>
        <li>Account details: name, email, phone number and password (stored only as a secure hash).</li>
        <li>Health information you choose to enter: history, allergies, conditions, documents, symptom assessments.</li>
        <li>Information created by your care: appointments, consultation notes, prescriptions and pharmacy orders.</li>
        <li>Expenses and receipts you record.</li>
      </ul>
      <h2>How access is controlled</h2>
      <ul>
        <li>Doctors can see your medical information only when you grant consent, and you can revoke it.</li>
        <li>Pharmacies see only the prescription and contact details needed to process an order you send them.</li>
        <li>Administrators verify professionals and organizations; they do not browse patient records.</li>
        <li>Access to medical records is logged and visible to you under Privacy &amp; consent.</li>
      </ul>
      <h2>Notifications</h2>
      <p>Emails and push notifications do not include medical details unless you enable that option.</p>
      <h2>Your choices</h2>
      <p>You can update your information, manage consent, sign out other devices and change notification preferences at any time.</p>
    </StaticPage>
  );
}

export function TermsPage() {
  return (
    <StaticPage title="Terms and conditions">
      <Alert tone="warning" title="Draft">These terms are a draft for an academic project and require legal review before real use.</Alert>
      <h2>Not a substitute for medical care</h2>
      <p>Symptom assessments and health information are preliminary guidance only. They are not a diagnosis. Always consult a qualified healthcare professional, and call emergency services in an emergency.</p>
      <h2>Professional accounts</h2>
      <p>Doctors, hospitals and pharmacies must provide accurate registration information. Accounts may be suspended if information is false or misused.</p>
      <h2>Prices and availability</h2>
      <p>Medicine prices and stock are reported by pharmacies and may change. A price is confirmed only when a pharmacy confirms your order. Hospital listings do not guarantee bed, staff or service availability.</p>
      <h2>Acceptable use</h2>
      <p>Do not access information you are not authorized to see, upload harmful files, or misuse prescriptions.</p>
    </StaticPage>
  );
}
