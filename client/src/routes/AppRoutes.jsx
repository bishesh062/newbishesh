/**
 * All application routes. Pages are lazy-loaded so each portal downloads only its own code (except
 * emergency help, which is always in the main bundle). Each layout wraps its pages in a
 * PageBoundary for loading and errors; the Suspense here only covers the very first render.
 */
import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { LoadingBlock } from '../components/ui/index.js';
import { PublicLayout } from '../layouts/PublicLayout.jsx';
import { DashboardLayout } from '../layouts/DashboardLayout.jsx';
import { useAuth } from '../hooks/useAuth.js';
import { PatientPortal, DoctorPortal, OrgPortal, AdminPortal } from '../layouts/portals.jsx';
import { RequireAuth, RequireOrgMember, RequireRole, RedirectIfAuthenticated } from './guards.jsx';
// Emergency help ships with the main bundle, so it works even if other page downloads fail.
import EmergencyPage from '../pages/public/EmergencyPage.jsx';

const named = (loader, name) => lazy(() => loader().then((m) => ({ default: m[name] })));

// Public
const HomePage = lazy(() => import('../pages/public/HomePage.jsx'));
const NotFoundPage = lazy(() => import('../pages/public/NotFoundPage.jsx'));
const staticPages = () => import('../pages/public/StaticPages.jsx');
const AboutPage = named(staticPages, 'AboutPage');
const HowItWorksPage = named(staticPages, 'HowItWorksPage');
const ContactPage = named(staticPages, 'ContactPage');
const PrivacyPage = named(staticPages, 'PrivacyPage');
const TermsPage = named(staticPages, 'TermsPage');
const SymptomCheckerPage = lazy(() => import('../pages/public/SymptomCheckerPage.jsx'));
const DoctorDirectoryPage = lazy(() => import('../pages/care/DoctorDirectoryPage.jsx'));
const DoctorPublicProfilePage = lazy(() => import('../pages/care/DoctorPublicProfilePage.jsx'));
const PrescriptionDetailPage = lazy(() => import('../pages/care/PrescriptionDetailPage.jsx'));
const directoryPages = () => import('../pages/care/OrganizationDirectoryPage.jsx');
const HospitalDirectoryPage = named(directoryPages, 'HospitalDirectoryPage');
const PharmacyDirectoryPage = named(directoryPages, 'PharmacyDirectoryPage');
const HospitalProfilePage = lazy(() => import('../pages/care/HospitalProfilePage.jsx'));
const PharmacyProfilePage = lazy(() => import('../pages/care/PharmacyProfilePage.jsx'));
const MedicineSearchPage = lazy(() => import('../pages/care/MedicineSearchPage.jsx'));
const MedicineDetailPage = lazy(() => import('../pages/care/MedicineDetailPage.jsx'));
const healthPages = () => import('../pages/public/HealthInfoPages.jsx');
const HealthInfoPage = named(healthPages, 'HealthInfoPage');
const HealthArticlePage = named(healthPages, 'HealthArticlePage');

// Auth
const LoginPage = lazy(() => import('../pages/auth/LoginPage.jsx'));
const RegisterPatientPage = lazy(() => import('../pages/auth/RegisterPatientPage.jsx'));
const RegisterDoctorPage = lazy(() => import('../pages/auth/RegisterDoctorPage.jsx'));
const RegisterOrganizationPage = lazy(() => import('../pages/auth/RegisterOrganizationPage.jsx'));
const VerifyEmailPage = lazy(() => import('../pages/auth/VerifyEmailPage.jsx'));
const passwordPages = () => import('../pages/auth/PasswordPages.jsx');
const ForgotPasswordPage = named(passwordPages, 'ForgotPasswordPage');
const ResetPasswordPage = named(passwordPages, 'ResetPasswordPage');
const PortalChooserPage = lazy(() => import('../pages/auth/PortalChooserPage.jsx'));
const InvitationsPage = lazy(() => import('../pages/auth/InvitationsPage.jsx'));
const AccountSettingsPage = lazy(() => import('../pages/account/AccountSettingsPage.jsx'));
const NotificationsPage = lazy(() => import('../pages/account/NotificationsPage.jsx'));

// Portals
const PatientOverviewPage = lazy(() => import('../pages/patient/PatientOverviewPage.jsx'));
const PatientProfilePage = lazy(() => import('../pages/patient/PatientProfilePage.jsx'));
const PatientAppointmentsPage = lazy(() => import('../pages/patient/PatientAppointmentsPage.jsx'));
const PatientAppointmentDetailPage = lazy(() => import('../pages/patient/PatientAppointmentDetailPage.jsx'));
const PatientPrescriptionsPage = lazy(() => import('../pages/patient/PatientPrescriptionsPage.jsx'));
const PatientRecordsPage = lazy(() => import('../pages/patient/PatientRecordsPage.jsx'));
const patientAssessments = () => import('../pages/patient/PatientAssessmentsPage.jsx');
const PatientAssessmentsPage = lazy(patientAssessments);
const PatientAssessmentDetailPage = named(patientAssessments, 'PatientAssessmentDetailPage');
const PatientPrivacyPage = lazy(() => import('../pages/patient/PatientPrivacyPage.jsx'));
const PatientOrdersPage = lazy(() => import('../pages/patient/PatientOrdersPage.jsx'));
const NewOrderPage = lazy(() => import('../pages/patient/NewOrderPage.jsx'));
const PatientOrderDetailPage = lazy(() => import('../pages/patient/PatientOrderDetailPage.jsx'));
const PatientExpensesPage = lazy(() => import('../pages/patient/PatientExpensesPage.jsx'));
const PatientMedicationsPage = lazy(() => import('../pages/patient/PatientMedicationsPage.jsx'));
const DoctorOverviewPage = lazy(() => import('../pages/doctor/DoctorOverviewPage.jsx'));
const DoctorProfilePage = lazy(() => import('../pages/doctor/DoctorProfilePage.jsx'));
const DoctorAvailabilityPage = lazy(() => import('../pages/doctor/DoctorAvailabilityPage.jsx'));
const DoctorAffiliationsPage = lazy(() => import('../pages/doctor/DoctorAffiliationsPage.jsx'));
const DoctorAppointmentsPage = lazy(() => import('../pages/doctor/DoctorAppointmentsPage.jsx'));
const DoctorAppointmentDetailPage = lazy(() => import('../pages/doctor/DoctorAppointmentDetailPage.jsx'));
const DoctorPatientsPage = lazy(() => import('../pages/doctor/DoctorPatientsPage.jsx'));
const DoctorPatientDetailPage = lazy(() => import('../pages/doctor/DoctorPatientDetailPage.jsx'));
const DoctorPrescriptionsPage = lazy(() => import('../pages/doctor/DoctorPrescriptionsPage.jsx'));
const OrgOverviewPage = lazy(() => import('../pages/org/OrgOverviewPage.jsx'));
const OrgProfilePage = lazy(() => import('../pages/org/OrgProfilePage.jsx'));
const OrgStaffPage = lazy(() => import('../pages/org/OrgStaffPage.jsx'));
const OrgAuditPage = lazy(() => import('../pages/org/OrgAuditPage.jsx'));
const OrgServicesPage = lazy(() => import('../pages/org/OrgServicesPage.jsx'));
const OrgDoctorsPage = lazy(() => import('../pages/org/OrgDoctorsPage.jsx'));
const OrgAppointmentsPage = lazy(() => import('../pages/org/OrgAppointmentsPage.jsx'));
const OrgInventoryPage = lazy(() => import('../pages/org/OrgInventoryPage.jsx'));
const OrgOrdersPage = lazy(() => import('../pages/org/OrgOrdersPage.jsx'));
const OrgOrderDetailPage = lazy(() => import('../pages/org/OrgOrderDetailPage.jsx'));
const OrgReportsPage = lazy(() => import('../pages/org/OrgReportsPage.jsx'));
const AdminOverviewPage = lazy(() => import('../pages/admin/AdminOverviewPage.jsx'));
const AdminVerificationsPage = lazy(() => import('../pages/admin/AdminVerificationsPage.jsx'));
const AdminReviewPage = lazy(() => import('../pages/admin/AdminReviewPage.jsx'));
const AdminUsersPage = lazy(() => import('../pages/admin/AdminUsersPage.jsx'));
const AdminOrganizationsPage = lazy(() => import('../pages/admin/AdminOrganizationsPage.jsx'));
const AdminAuditPage = lazy(() => import('../pages/admin/AdminAuditPage.jsx'));
const AdminRulesPage = lazy(() => import('../pages/admin/AdminRulesPage.jsx'));
const AdminEmergencyContactsPage = lazy(() => import('../pages/admin/AdminEmergencyContactsPage.jsx'));
const AdminMedicinesPage = lazy(() => import('../pages/admin/AdminMedicinesPage.jsx'));
const AdminAnnouncementsPage = lazy(() => import('../pages/admin/AdminAnnouncementsPage.jsx'));
const AdminSystemPage = lazy(() => import('../pages/admin/AdminSystemPage.jsx'));
const adminContentPages = () => import('../pages/admin/AdminContentPages.jsx');
const AdminContentListPage = named(adminContentPages, 'AdminContentListPage');
const AdminContentEditorPage = named(adminContentPages, 'AdminContentEditorPage');
const AdminSpecializationsPage = lazy(() => import('../pages/admin/AdminSpecializationsPage.jsx'));
const adminSitePages = () => import('../pages/admin/AdminSitePages.jsx');
const AdminSitePagesPage = named(adminSitePages, 'AdminSitePagesPage');
const AdminSitePageEditor = named(adminSitePages, 'AdminSitePageEditor');

export function AppRoutes() {
  return (
    <Suspense fallback={<LoadingBlock />}>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route index element={<HomePage />} />
          <Route path="about" element={<AboutPage />} />
          <Route path="how-it-works" element={<HowItWorksPage />} />
          <Route path="contact" element={<ContactPage />} />
          <Route path="privacy" element={<PrivacyPage />} />
          <Route path="terms" element={<TermsPage />} />
          <Route path="emergency" element={<EmergencyPage />} />
          <Route path="symptom-checker" element={<SymptomCheckerPage />} />
          <Route path="doctors" element={<DoctorDirectoryPage />} />
          <Route path="doctors/:id" element={<DoctorPublicProfilePage />} />
          <Route path="hospitals" element={<HospitalDirectoryPage />} />
          <Route path="hospitals/:id" element={<HospitalProfilePage />} />
          <Route path="pharmacies" element={<PharmacyDirectoryPage />} />
          <Route path="pharmacies/:id" element={<PharmacyProfilePage />} />
          <Route path="medicines" element={<MedicineSearchPage />} />
          <Route path="medicines/:id" element={<MedicineDetailPage />} />
          <Route path="health" element={<HealthInfoPage />} />
          <Route path="health/:slug" element={<HealthArticlePage />} />

          <Route path="login" element={<RedirectIfAuthenticated><LoginPage /></RedirectIfAuthenticated>} />
          <Route path="register" element={<RedirectIfAuthenticated><RegisterPatientPage /></RedirectIfAuthenticated>} />
          <Route path="register/doctor" element={<RedirectIfAuthenticated><RegisterDoctorPage /></RedirectIfAuthenticated>} />
          <Route path="register/organization" element={<RegisterOrganizationPage />} />
          <Route path="verify-email" element={<VerifyEmailPage />} />
          <Route path="forgot-password" element={<ForgotPasswordPage />} />
          <Route path="reset-password" element={<ResetPasswordPage />} />

          <Route element={<RequireAuth />}>
            <Route path="portals" element={<PortalChooserPage />} />
            <Route path="invitations" element={<InvitationsPage />} />
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Route>

        <Route element={<RequireAuth />}>
          <Route element={<PatientOrGenericShell />}>
            <Route path="account" element={<AccountSettingsPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
          </Route>

          <Route path="patient" element={<RequireRole role="patient" profile="patient" />}>
            <Route element={<PatientPortal />}>
              <Route index element={<PatientOverviewPage />} />
              <Route path="profile" element={<PatientProfilePage />} />
              <Route path="assessments" element={<PatientAssessmentsPage />} />
              <Route path="assessments/new" element={<Navigate to="/symptom-checker" replace />} />
              <Route path="assessments/:id" element={<PatientAssessmentDetailPage />} />
              <Route path="records" element={<PatientRecordsPage />} />
              <Route path="appointments" element={<PatientAppointmentsPage />} />
              <Route path="appointments/:id" element={<PatientAppointmentDetailPage />} />
              <Route path="prescriptions" element={<PatientPrescriptionsPage />} />
              <Route path="prescriptions/:id" element={<PrescriptionDetailPage portal="patient" />} />
              <Route path="orders" element={<PatientOrdersPage />} />
              <Route path="orders/new" element={<NewOrderPage />} />
              <Route path="orders/:id" element={<PatientOrderDetailPage />} />
              <Route path="expenses" element={<PatientExpensesPage />} />
              <Route path="medications" element={<PatientMedicationsPage />} />
              <Route path="privacy" element={<PatientPrivacyPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>

          <Route path="doctor" element={<RequireRole role="doctor" profile="practitioner" />}>
            <Route element={<DoctorPortal />}>
              <Route index element={<DoctorOverviewPage />} />
              <Route path="profile" element={<DoctorProfilePage />} />
              <Route path="availability" element={<DoctorAvailabilityPage />} />
              <Route path="affiliations" element={<DoctorAffiliationsPage />} />
              <Route path="appointments" element={<DoctorAppointmentsPage />} />
              <Route path="appointments/:id" element={<DoctorAppointmentDetailPage />} />
              <Route path="patients" element={<DoctorPatientsPage />} />
              <Route path="patients/:patientId" element={<DoctorPatientDetailPage />} />
              <Route path="prescriptions" element={<DoctorPrescriptionsPage />} />
              <Route path="prescriptions/:id" element={<PrescriptionDetailPage portal="doctor" />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>

          <Route path="org/:orgId" element={<RequireOrgMember />}>
            <Route element={<OrgPortal />}>
              <Route index element={<OrgOverviewPage />} />
              <Route path="profile" element={<OrgProfilePage />} />
              <Route path="services" element={<OrgServicesPage />} />
              <Route path="doctors" element={<OrgDoctorsPage />} />
              <Route path="appointments" element={<OrgAppointmentsPage />} />
              <Route path="inventory" element={<OrgInventoryPage />} />
              <Route path="orders" element={<OrgOrdersPage />} />
              <Route path="orders/:id" element={<OrgOrderDetailPage />} />
              <Route path="reports" element={<OrgReportsPage />} />
              <Route path="staff" element={<OrgStaffPage />} />
              <Route path="audit" element={<OrgAuditPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>

          <Route path="admin" element={<RequireRole role="super_admin" />}>
            <Route element={<AdminPortal />}>
              <Route index element={<AdminOverviewPage />} />
              <Route path="verifications" element={<AdminVerificationsPage />} />
              <Route path="verifications/:kind/:id" element={<AdminReviewPage />} />
              <Route path="users" element={<AdminUsersPage />} />
              <Route path="organizations" element={<AdminOrganizationsPage />} />
              <Route path="audit" element={<AdminAuditPage />} />
              <Route path="announcements" element={<AdminAnnouncementsPage />} />
              <Route path="system" element={<AdminSystemPage />} />
              <Route path="rules" element={<AdminRulesPage />} />
              <Route path="emergency-contacts" element={<AdminEmergencyContactsPage />} />
              <Route path="medicines" element={<AdminMedicinesPage />} />
              <Route path="content" element={<AdminContentListPage />} />
              <Route path="content/:id" element={<AdminContentEditorPage />} />
              <Route path="site" element={<AdminSitePagesPage />} />
              <Route path="site/:slug" element={<AdminSitePageEditor />} />
              <Route path="specializations" element={<AdminSpecializationsPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>
        </Route>
      </Routes>
    </Suspense>
  );
}

/** Account settings and notifications live inside whichever portal shell fits the user best. */
function PatientOrGenericShell() {
  const { account } = useAuth();
  const keys = account?.portals?.map((p) => p.key) ?? [];
  if (keys.includes('patient')) return <PatientPortal />;
  if (keys.includes('doctor')) return <DoctorPortal />;
  if (keys.includes('admin')) return <AdminPortal />;
  return <DashboardLayout portalLabel="My account" nav={(account?.portals ?? []).map((p) => ({ to: p.path, label: p.label }))} />;
}
