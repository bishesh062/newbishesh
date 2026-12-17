import { Link } from 'react-router';
import { Activity, Building2, CalendarCheck, FileText, HeartPulse, Pill, Search, Siren, Stethoscope, Wallet, BellRing, ShieldCheck } from 'lucide-react';
import { Button } from '../../components/ui/index.js';
import { MedicalDisclaimer } from '../../components/common/MedicalDisclaimer.jsx';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';

const FEATURES = [
  { icon: Activity, title: 'Symptom guidance', text: 'Answer a few questions to understand how urgently you should seek care. Emergency warning signs are flagged immediately.', to: '/symptom-checker' },
  { icon: Stethoscope, title: 'Verified doctors', text: 'Search doctors whose registration has been checked by the platform, see fees and book appointments.', to: '/doctors' },
  { icon: Building2, title: 'Hospitals near you', text: 'Find hospitals on a map with contact details, services and directions.', to: '/hospitals' },
  { icon: Pill, title: 'Medicines & pharmacies', text: 'Compare prices and stock reported by verified pharmacies, and send your prescription to one.', to: '/medicines' },
  { icon: Wallet, title: 'Healthcare expenses', text: 'Track spending on medicines, consultations and tests in Nepalese Rupees, with monthly reports.', to: '/register' },
  { icon: BellRing, title: 'Reminders', text: 'Appointment and medication reminders based on your doctor’s prescription.', to: '/register' },
];

export default function HomePage() {
  useDocumentTitle(null);
  return (
    <>
      <section className="border-b border-slate-200 bg-gradient-to-b from-brand-50 to-white">
        <div className="container-page grid items-center gap-10 py-14 md:grid-cols-2 md:py-20">
          <div>
            <p className="mb-3 inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-xs font-medium text-brand-800 ring-1 ring-brand-200">
              <HeartPulse className="h-4 w-4" aria-hidden="true" /> Healthcare assistance for Nepal
            </p>
            <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
              Find the right care, at the right time.
            </h1>
            <p className="mt-4 text-lg text-slate-700">
              Check symptoms, consult verified doctors, receive digital prescriptions, find medicines at nearby pharmacies and keep your health records together.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Button to="/symptom-checker" size="lg" icon={Activity}>Check symptoms</Button>
              <Button to="/doctors" size="lg" variant="secondary" icon={Search}>Find a doctor</Button>
            </div>
          </div>
          <div className="rounded-xl border border-red-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3">
              <span className="rounded-full bg-red-100 p-3 text-red-700"><Siren className="h-6 w-6" aria-hidden="true" /></span>
              <h2 className="text-xl font-semibold">In an emergency?</h2>
            </div>
            <p className="mt-3 text-slate-700">
              Severe breathing difficulty, chest pain, signs of stroke, heavy bleeding or loss of consciousness need immediate help.
              Emergency assistance works without an account.
            </p>
            <Button to="/emergency" variant="danger" size="lg" className="mt-5 w-full" icon={Siren}>Get emergency help now</Button>
          </div>
        </div>
      </section>

      <section className="container-page py-14" aria-labelledby="features-heading">
        <h2 id="features-heading" className="text-2xl font-semibold">Everything in one place</h2>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <Link key={f.title} to={f.to} className="group rounded-lg border border-slate-200 bg-white p-5 shadow-sm hover:border-brand-600">
              <f.icon className="h-6 w-6 text-brand-700" aria-hidden="true" />
              <h3 className="mt-3 font-semibold group-hover:text-brand-800">{f.title}</h3>
              <p className="mt-1 text-sm text-slate-600">{f.text}</p>
            </Link>
          ))}
        </div>
      </section>

      <section className="border-y border-slate-200 bg-white" aria-labelledby="trust-heading">
        <div className="container-page grid gap-8 py-14 md:grid-cols-3">
          <div className="md:col-span-1">
            <h2 id="trust-heading" className="text-2xl font-semibold">Built around safety</h2>
            <p className="mt-2 text-slate-600">What you can expect from the platform.</p>
          </div>
          <ul className="grid gap-4 sm:grid-cols-2 md:col-span-2">
            {[
              [ShieldCheck, 'Verified professionals', 'Doctors, hospitals and pharmacies are reviewed by an administrator before being listed.'],
              [FileText, 'Your records, your consent', 'You decide which doctors can see your medical history, and you can see who accessed it.'],
              [CalendarCheck, 'Prescriptions from doctors only', 'Only verified doctors can issue prescriptions. The symptom checker never prescribes.'],
              [Siren, 'Emergency first', 'Emergency guidance appears instantly and never depends on an AI service or a sign-in.'],
            ].map(([Icon, title, text]) => (
              <li key={title} className="flex gap-3">
                <Icon className="mt-0.5 h-5 w-5 shrink-0 text-brand-700" aria-hidden="true" />
                <div>
                  <p className="font-medium">{title}</p>
                  <p className="text-sm text-slate-600">{text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="container-page py-14" aria-labelledby="pro-heading">
        <div className="grid gap-6 rounded-xl bg-slate-900 p-8 text-white md:grid-cols-2">
          <div>
            <h2 id="pro-heading" className="text-2xl font-semibold text-white">For doctors, hospitals and pharmacies</h2>
            <p className="mt-2 text-slate-300">Manage appointments, prescriptions, departments, staff, inventory and orders from dedicated dashboards.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3 md:justify-end">
            <Button to="/register/doctor" variant="secondary">Join as a doctor</Button>
            <Button to="/register/organization">Register an organization</Button>
          </div>
        </div>
        <div className="mt-8">
          <MedicalDisclaimer />
        </div>
      </section>
    </>
  );
}
