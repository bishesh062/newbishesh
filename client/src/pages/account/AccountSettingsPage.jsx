/**
 * Account settings shared by every portal: personal details, password, two-factor sign-in, notification
 * preferences, browser push and active sessions.
 */
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Laptop, LogOut } from 'lucide-react';
import { Alert, Button, Card, CheckboxField, LoadingBlock, PageHeader, SelectField, TextField } from '../../components/ui/index.js';
import { TwoFactorSection } from '../../components/account/TwoFactorSection.jsx';
import { PushNotificationsToggle } from '../../components/common/PushNotificationsToggle.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { api, apiErrorMessage, unwrap } from '../../services/api.js';
import { openPrivateFile } from '../../services/organizations.js';
import { applyServerErrors, passwordSchema, phoneSchema, requiredText } from '../../utils/validation.js';
import { formatRelative } from '../../utils/format.js';

export default function AccountSettingsPage() {
  useDocumentTitle('Account settings');
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Account settings" description="These settings apply to every portal you use with this account." />
      <ProfileSection />
      <PasswordSection />
      <TwoFactorSection />
      <NotificationPreferencesSection />
      <SessionsSection />
      <DataExportSection />
    </div>
  );
}

const TIMEZONES = ['Asia/Kathmandu', 'Asia/Kolkata', 'Asia/Dubai', 'Asia/Qatar', 'Asia/Tokyo', 'Australia/Sydney', 'Europe/London', 'America/New_York', 'UTC'];

function ProfileSection() {
  const { user, reloadAccount } = useAuth();
  const [saved, setSaved] = useState(false);
  const schema = z.object({ name: requiredText('Full name', 120), phone: phoneSchema, timezone: z.string() });
  const { register, handleSubmit, formState, setError } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { name: user?.name ?? '', phone: user?.phone ?? '', timezone: user?.timezone ?? 'Asia/Kathmandu' },
  });
  const [error, setErr] = useState(null);

  const onSubmit = async (values) => {
    setSaved(false);
    setErr(null);
    try {
      await api.patch('/me', values);
      await reloadAccount();
      setSaved(true);
    } catch (err) {
      if (!applyServerErrors(err, setError)) setErr(apiErrorMessage(err));
    }
  };

  return (
    <Card title="Personal details" description={`Signed in as ${user?.email}${user?.emailVerified ? ' (verified)' : ' (not verified yet)'}`}>
      <form onSubmit={handleSubmit(onSubmit)} className="grid gap-4 sm:grid-cols-2" noValidate>
        {saved && <Alert tone="success" className="sm:col-span-2">Saved.</Alert>}
        {error && <Alert tone="error" className="sm:col-span-2">{error}</Alert>}
        <TextField label="Full name" required {...register('name')} error={formState.errors.name?.message} />
        <TextField label="Mobile number" type="tel" required {...register('phone')} error={formState.errors.phone?.message} />
        <SelectField label="Time zone" hint="Used for appointment and reminder times." options={TIMEZONES} {...register('timezone')} />
        <div className="flex items-end justify-end sm:col-span-2">
          <Button type="submit" loading={formState.isSubmitting}>Save changes</Button>
        </div>
      </form>
    </Card>
  );
}

function PasswordSection() {
  const [done, setDone] = useState(false);
  const [error, setErr] = useState(null);
  const schema = z
    .object({ currentPassword: z.string().min(1, 'Enter your current password'), newPassword: passwordSchema, confirm: z.string() })
    .refine((v) => v.newPassword === v.confirm, { path: ['confirm'], message: 'Passwords do not match' });
  const { register, handleSubmit, formState, reset, setError } = useForm({ resolver: zodResolver(schema) });

  const onSubmit = async ({ currentPassword, newPassword }) => {
    setDone(false);
    setErr(null);
    try {
      await api.post('/auth/change-password', { currentPassword, newPassword });
      reset();
      setDone(true);
    } catch (err) {
      if (!applyServerErrors(err, setError)) setErr(apiErrorMessage(err));
    }
  };

  return (
    <Card title="Password" description="Changing your password signs out your other devices.">
      <form onSubmit={handleSubmit(onSubmit)} className="grid gap-4 sm:grid-cols-3" noValidate>
        {done && <Alert tone="success" className="sm:col-span-3">Password changed. Other devices were signed out.</Alert>}
        {error && <Alert tone="error" className="sm:col-span-3">{error}</Alert>}
        <TextField label="Current password" type="password" autoComplete="current-password" {...register('currentPassword')} error={formState.errors.currentPassword?.message} />
        <TextField label="New password" type="password" autoComplete="new-password" {...register('newPassword')} error={formState.errors.newPassword?.message} />
        <TextField label="Confirm new password" type="password" autoComplete="new-password" {...register('confirm')} error={formState.errors.confirm?.message} />
        <div className="flex justify-end sm:col-span-3">
          <Button type="submit" loading={formState.isSubmitting}>Change password</Button>
        </div>
      </form>
    </Card>
  );
}

const PREFERENCES = [
  ['email', 'Email notifications', 'Account, appointment, prescription and order emails.'],
  ['appointmentReminders', 'Appointment reminders', 'A reminder the day before and an hour before.'],
  ['medicationReminders', 'Medication reminders', 'Reminders at the dose times you set from a prescription.'],
  ['orderUpdates', 'Pharmacy order updates', 'When a pharmacy confirms, prepares or completes your order.'],
  ['announcements', 'Platform announcements', 'Important service information from the administrators.'],
  ['showDetailsInNotifications', 'Show medical details in notification previews', 'Off by default. When off, emails and push messages only say that something changed — details are visible after you sign in.'],
];

function NotificationPreferencesSection() {
  const { user, reloadAccount } = useAuth();
  const [saved, setSaved] = useState(false);
  const mutation = useMutation({
    mutationFn: (prefs) => api.put('/me/notification-preferences', prefs),
    onSuccess: async () => {
      await reloadAccount();
      setSaved(true);
    },
  });
  const { register, handleSubmit } = useForm({ defaultValues: user?.notificationPreferences ?? {} });

  return (
    <Card title="Notifications" description="In-app notifications are always on. Choose what else you receive.">
      <form onSubmit={handleSubmit((v) => { setSaved(false); mutation.mutate(v); })} className="space-y-3">
        {saved && <Alert tone="success">Preferences saved.</Alert>}
        {mutation.isError && <Alert tone="error">{apiErrorMessage(mutation.error)}</Alert>}
        {PREFERENCES.map(([key, label, hint]) => (
          <CheckboxField key={key} label={label} hint={hint} {...register(key)} />
        ))}
        <div className="border-t border-slate-100 pt-4">
          <PushNotificationsToggle />
        </div>
        <div className="flex justify-end">
          <Button type="submit" loading={mutation.isPending}>Save preferences</Button>
        </div>
      </form>
    </Card>
  );
}

function SessionsSection() {
  const queryClient = useQueryClient();
  const { logout } = useAuth();
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: async () => unwrap(await api.get('/auth/sessions')) });
  const revoke = useMutation({
    mutationFn: (id) => api.delete(`/auth/sessions/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['sessions'] }),
  });
  const logoutAll = useMutation({
    mutationFn: () => api.post('/auth/logout-all'),
    onSuccess: () => logout(),
  });

  return (
    <Card
      title="Signed-in devices"
      description="Sign out devices you do not recognise."
      actions={<Button variant="secondary" size="sm" icon={LogOut} onClick={() => logoutAll.mutate()} loading={logoutAll.isPending}>Sign out everywhere</Button>}
    >
      {sessions.isPending ? (
        <LoadingBlock />
      ) : (
        <ul className="divide-y divide-slate-100">
          {sessions.data?.map((s) => (
            <li key={s.id} className="flex items-center gap-3 py-3">
              <Laptop className="h-5 w-5 text-slate-400" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{s.userAgent}</p>
                <p className="text-xs text-slate-500">
                  {s.current ? 'This device · ' : ''}Last active {formatRelative(s.lastUsedAt)}{s.ip ? ` · ${s.ip}` : ''}
                </p>
              </div>
              {!s.current && (
                <Button variant="secondary" size="sm" onClick={() => revoke.mutate(s.id)} loading={revoke.isPending && revoke.variables === s.id}>
                  Sign out
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function DataExportSection() {
  const download = useMutation({
    mutationFn: () => openPrivateFile('/api/me/export', `my-health-data-${new Date().toISOString().slice(0, 10)}.json`),
  });
  return (
    <Card title="Your data" description="Download everything this service holds about you as a patient and account holder, as one file (JSON).">
      <p className="text-sm text-slate-700">
        It includes your profile, appointments, finalised visit notes, prescriptions, records, consents, expenses, medication reminders, orders and symptom checks. Uploaded documents are listed by name and can be downloaded where they appear in the app. The file contains health information: keep it somewhere safe.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button variant="secondary" icon={Download} loading={download.isPending} onClick={() => download.mutate()}>Download my data</Button>
        {download.isSuccess && <span role="status" className="text-sm text-slate-600">Download started.</span>}
      </div>
      {download.isError && <Alert tone="error" className="mt-3">{apiErrorMessage(download.error)}</Alert>}
    </Card>
  );
}
