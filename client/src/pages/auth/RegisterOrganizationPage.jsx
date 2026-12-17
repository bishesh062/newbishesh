import { useState } from 'react';
import { Link } from 'react-router';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Building2, Pill } from 'lucide-react';
import clsx from 'clsx';
import { Alert, Button, CheckboxField, SelectField, TextField } from '../../components/ui/index.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { useMeta } from '../../hooks/useMeta.js';
import { api, apiErrorMessage } from '../../services/api.js';
import { applyServerErrors, compact, emailSchema, optionalText, passwordSchema, phoneSchema, requiredText } from '../../utils/validation.js';
import { AuthCard } from './AuthCard.jsx';
import { RegistrationSuccess } from './RegisterPatientPage.jsx';

const schema = z
  .object({
    account: z.object({
      name: requiredText('Your full name', 120),
      email: emailSchema,
      phone: phoneSchema,
      password: passwordSchema,
      acceptTerms: z.literal(true, { error: 'Please accept the terms to continue' }),
    }),
    organization: z.object({
      type: z.enum(['hospital', 'pharmacy']),
      name: requiredText('Organization name', 160),
      registrationNumber: requiredText('Registration number', 80),
      contact: z.object({ phone: phoneSchema, email: emailSchema }),
      address: z.object({
        province: requiredText('Province'),
        district: requiredText('District'),
        municipality: requiredText('Municipality', 120),
        ward: optionalText(10),
        locality: optionalText(120),
      }),
    }),
    hospital: z.object({ hospitalType: z.string().optional() }).optional(),
    pharmacy: z.object({ licenseNumber: z.string().optional(), ownerName: optionalText(120) }).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.organization.type === 'pharmacy' && !v.pharmacy?.licenseNumber?.trim()) {
      ctx.addIssue({ code: 'custom', path: ['pharmacy', 'licenseNumber'], message: 'Pharmacy licence number is required' });
    }
  });

const HOSPITAL_TYPES = [
  { value: 'government', label: 'Government' },
  { value: 'private', label: 'Private' },
  { value: 'community', label: 'Community' },
  { value: 'teaching', label: 'Teaching' },
  { value: 'nonprofit', label: 'Non-profit' },
  { value: 'other', label: 'Other' },
];

export default function RegisterOrganizationPage() {
  useDocumentTitle('Register an organization');
  const { data: meta } = useMeta();
  const [done, setDone] = useState(null);
  const [error, setError] = useState(null);
  const { register, handleSubmit, formState, control, setValue, setError: setFieldError } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { organization: { type: 'hospital', address: { province: '', district: '' } }, hospital: { hospitalType: 'private' }, account: { acceptTerms: false } },
  });
  const type = useWatch({ control, name: 'organization.type' });
  const province = useWatch({ control, name: 'organization.address.province' });
  const districts = province ? meta?.provinces?.[province] ?? [] : [];
  const e = formState.errors;

  const onSubmit = async (values) => {
    setError(null);
    const payload = compact({ ...values, hospital: values.organization.type === 'hospital' ? values.hospital : undefined, pharmacy: values.organization.type === 'pharmacy' ? values.pharmacy : undefined });
    try {
      await api.post('/organizations/register', payload);
      setDone(values.account.email);
    } catch (err) {
      if (!applyServerErrors(err, setFieldError)) setError(apiErrorMessage(err));
    }
  };

  if (done) {
    return (
      <AuthCard title="Check your email">
        <RegistrationSuccess
          email={done}
          extra="Next: sign in, set the location on the map, upload registration/licence documents and submit the organization for verification. It will not be publicly listed until an administrator verifies it."
        />
      </AuthCard>
    );
  }

  return (
    <AuthCard
      wide
      title="Register a hospital or pharmacy"
      subtitle="Create the organization and your administrator account. Organizations are listed publicly only after verification."
      footer={<>Already registered? <Link to="/login" className="font-medium text-brand-700 hover:underline">Sign in</Link></>}
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-8" noValidate>
        {error && <Alert tone="error">{error}</Alert>}

        <fieldset>
          <legend className="mb-3 text-sm font-semibold text-slate-900">Organization type</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              { value: 'hospital', label: 'Hospital', icon: Building2, text: 'Departments, services, emergency information and doctor affiliations.' },
              { value: 'pharmacy', label: 'Pharmacy', icon: Pill, text: 'Medicine inventory, prices and prescription orders.' },
            ].map((opt) => (
              <label key={opt.value} className={clsx('flex cursor-pointer gap-3 rounded-lg border p-4', type === opt.value ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600' : 'border-slate-200 hover:bg-slate-50')}>
                <input type="radio" value={opt.value} className="sr-only" {...register('organization.type')} />
                <opt.icon className="h-6 w-6 shrink-0 text-brand-700" aria-hidden="true" />
                <span>
                  <span className="block font-medium">{opt.label}</span>
                  <span className="text-sm text-slate-600">{opt.text}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-3 text-sm font-semibold text-slate-900 sm:col-span-2">Organization details</legend>
          <TextField className="sm:col-span-2" label={type === 'pharmacy' ? 'Pharmacy name' : 'Hospital name'} required {...register('organization.name')} error={e.organization?.name?.message} />
          <TextField label="Official registration number" required {...register('organization.registrationNumber')} error={e.organization?.registrationNumber?.message} />
          {type === 'hospital' ? (
            <SelectField label="Hospital type" options={HOSPITAL_TYPES} {...register('hospital.hospitalType')} />
          ) : (
            <TextField label="Pharmacy licence number (DDA)" required {...register('pharmacy.licenseNumber')} error={e.pharmacy?.licenseNumber?.message} />
          )}
          <TextField label="Official phone" type="tel" required {...register('organization.contact.phone')} error={e.organization?.contact?.phone?.message} />
          <TextField label="Official email" type="email" required {...register('organization.contact.email')} error={e.organization?.contact?.email?.message} />
          <SelectField
            label="Province"
            required
            placeholder="Choose province…"
            options={Object.keys(meta?.provinces ?? {})}
            {...register('organization.address.province', { onChange: () => setValue('organization.address.district', '') })}
            error={e.organization?.address?.province?.message}
          />
          <SelectField label="District" required placeholder={province ? 'Choose district…' : 'Choose a province first'} disabled={!province} options={districts} {...register('organization.address.district')} error={e.organization?.address?.district?.message} />
          <TextField label="Municipality" required placeholder="e.g. Lalitpur Metropolitan City" {...register('organization.address.municipality')} error={e.organization?.address?.municipality?.message} />
          <div className="grid grid-cols-[6rem_1fr] gap-3">
            <TextField label="Ward" {...register('organization.address.ward')} />
            <TextField label="Locality / street" {...register('organization.address.locality')} />
          </div>
        </fieldset>

        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-3 text-sm font-semibold text-slate-900 sm:col-span-2">Your administrator account</legend>
          <TextField label="Your full name" required {...register('account.name')} error={e.account?.name?.message} />
          <TextField label="Your mobile number" type="tel" required {...register('account.phone')} error={e.account?.phone?.message} />
          <TextField label="Your email (for sign-in)" type="email" required {...register('account.email')} error={e.account?.email?.message} />
          <TextField label="Password" type="password" autoComplete="new-password" required {...register('account.password')} error={e.account?.password?.message} />
          <CheckboxField
            className="sm:col-span-2"
            label={<>I am authorized to register this organization and agree to the <Link to="/terms" className="text-brand-700 underline">terms</Link>.</>}
            {...register('account.acceptTerms')}
            error={e.account?.acceptTerms?.message}
          />
        </fieldset>

        <Button type="submit" className="w-full sm:w-auto" loading={formState.isSubmitting}>Register organization</Button>
      </form>
    </AuthCard>
  );
}
