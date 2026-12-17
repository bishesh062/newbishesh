import { useState } from 'react';
import { useFieldArray, useWatch } from 'react-hook-form';
import { useServerForm } from '../../hooks/useServerForm.js';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileUp, Plus, Send, Trash2, UserRound } from 'lucide-react';
import { Alert, Button, Card, CheckboxField, ErrorState, LoadingBlock, PageHeader, SelectField, StatusBadge, TextAreaField, TextField } from '../../components/ui/index.js';
import { FileInputButton } from '../../components/common/FileInputButton.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { useMeta } from '../../hooks/useMeta.js';
import { apiErrorMessage } from '../../services/api.js';
import { doctorsApi } from '../../services/doctors.js';
import { openPrivateFile } from '../../services/organizations.js';
import { applyServerErrors, compact, errorAt } from '../../utils/validation.js';
import { formatDate, formatFileSize } from '../../utils/format.js';

export default function DoctorProfilePage() {
  useDocumentTitle('Profile & verification');
  const query = useQuery({ queryKey: ['doctor-me'], queryFn: doctorsApi.me });
  if (query.isPending) return <LoadingBlock />;
  if (query.isError) return <ErrorState error={query.error} onRetry={query.refetch} />;
  const profile = query.data;
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title="Profile & verification" description="Patients see this information on your public profile once you are verified.">
        <div className="mt-2"><StatusBadge status={profile.verificationStatus} /></div>
      </PageHeader>
      <VerificationPanel profile={profile} />
      <ProfileForm profile={profile} />
      <PhotoCard profile={profile} />
      <CredentialsCard profile={profile} />
    </div>
  );
}

/**
 * A change to the doctor's own profile. `returnsProfile`: the response is the whole updated profile and
 * replaces the cached one; otherwise (a single uploaded file, an empty delete) the profile is reloaded.
 */
function useProfileMutation(fn, { returnsProfile = false } = {}) {
  const queryClient = useQueryClient();
  const { reloadAccount } = useAuth();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (data) => {
      if (returnsProfile) queryClient.setQueryData(['doctor-me'], data);
      else await queryClient.invalidateQueries({ queryKey: ['doctor-me'] });
      await reloadAccount();
    },
  });
}

function VerificationPanel({ profile }) {
  const [issues, setIssues] = useState(null);
  const submit = useProfileMutation(doctorsApi.submit, { returnsProfile: true });
  if (profile.verificationStatus === 'verified') {
    return <Alert tone="success" title="Verified">Verified on {formatDate(profile.verifiedAt)}. Your profile is listed and you can issue prescriptions.</Alert>;
  }
  if (profile.verificationStatus === 'pending') {
    return <Alert tone="info" title="Under review">Submitted {formatDate(profile.submittedAt)}. You will be notified when an administrator decides.</Alert>;
  }
  if (profile.verificationStatus === 'suspended') {
    return <Alert tone="error" title="Suspended">{profile.verificationNotes ?? 'Contact the platform administrator.'}</Alert>;
  }
  return (
    <Alert
      tone={profile.verificationStatus === 'rejected' ? 'error' : 'info'}
      title={profile.verificationStatus === 'rejected' ? 'Changes requested' : 'Submit your profile for verification'}
      action={
        <Button icon={Send} loading={submit.isPending} onClick={() => submit.mutate(undefined, { onError: (err) => setIssues(err.response?.data?.error?.details ?? [{ message: apiErrorMessage(err) }]), onSuccess: () => setIssues(null) })}>
          Submit
        </Button>
      }
    >
      {profile.verificationNotes && <p className="mb-1">Administrator note: {profile.verificationNotes}</p>}
      Add your qualifications and upload your Nepal Medical Council registration certificate. Your email must be verified.
      {issues && <ul className="mt-2 list-disc pl-5 font-medium">{issues.map((i) => <li key={i.message}>{i.message}</li>)}</ul>}
    </Alert>
  );
}

function ProfileForm({ profile }) {
  const { data: meta } = useMeta();
  const locked = profile.verificationStatus === 'verified';
  const { register, handleSubmit, control, setValue, setError, formState } = useServerForm({
    defaultValues: {
      title: profile.title,
      displayName: profile.displayName,
      licenseNumber: profile.licenseNumber,
      specialization: profile.specialization,
      experienceYears: profile.experienceYears ?? 0,
      consultationFee: profile.consultationFee ?? '',
      bio: profile.bio ?? '',
      languages: (profile.languages ?? []).join(', '),
      inPerson: profile.consultationModes?.includes('in_person') ?? true,
      online: profile.consultationModes?.includes('online') ?? false,
      contactPhone: profile.contactPhone ?? '',
      practiceAddress: { province: profile.practiceAddress?.province ?? '', district: profile.practiceAddress?.district ?? '', municipality: profile.practiceAddress?.municipality ?? '', line1: profile.practiceAddress?.line1 ?? '' },
      qualifications: profile.qualifications?.length ? profile.qualifications.map((q) => ({ degree: q.degree, institution: q.institution ?? '', year: q.year ?? '' })) : [{ degree: '', institution: '', year: '' }],
    },
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'qualifications' });
  const province = useWatch({ control, name: 'practiceAddress.province' });
  const mutation = useProfileMutation(doctorsApi.update, { returnsProfile: true });
  const e = formState.errors;

  const onSubmit = (v) => {
    const body = {
      title: v.title,
      displayName: v.displayName,
      specialization: v.specialization,
      experienceYears: Number(v.experienceYears) || 0,
      bio: v.bio,
      languages: v.languages.split(',').map((s) => s.trim()).filter(Boolean),
      consultationModes: [v.inPerson && 'in_person', v.online && 'online'].filter(Boolean),
      contactPhone: v.contactPhone,
      practiceAddress: compact(v.practiceAddress),
      qualifications: v.qualifications.filter((q) => q.degree.trim()).map((q) => compact({ ...q, year: q.year ? Number(q.year) : undefined })),
    };
    if (v.consultationFee !== '') body.consultationFee = Number(v.consultationFee);
    if (!locked) body.licenseNumber = v.licenseNumber;
    mutation.mutate(body, { onError: (err) => applyServerErrors(err, setError) });
  };

  return (
    <Card title="Professional details">
      <form onSubmit={handleSubmit(onSubmit)} className="grid gap-4 sm:grid-cols-2" noValidate>
        {mutation.isSuccess && <Alert tone="success" className="sm:col-span-2">Saved.</Alert>}
        {mutation.isError && <Alert tone="error" className="sm:col-span-2">{apiErrorMessage(mutation.error)}</Alert>}
        <div className="grid grid-cols-[8rem_1fr] gap-3 sm:col-span-2">
          <SelectField label="Title" options={['Dr.', 'Prof. Dr.', 'Assoc. Prof. Dr.', 'Asst. Prof. Dr.']} {...register('title')} />
          <TextField label="Name shown to patients" {...register('displayName')} error={e.displayName?.message} />
        </div>
        <TextField label="NMC registration number" disabled={locked} hint={locked ? 'Locked after verification.' : undefined} {...register('licenseNumber')} error={e.licenseNumber?.message} />
        <SelectField label="Specialization" options={meta?.specializations ?? []} {...register('specialization')} error={e.specialization?.message} />
        <TextField label="Years of experience" type="number" min="0" {...register('experienceYears')} error={e.experienceYears?.message} />
        <TextField label="Consultation fee (NPR)" type="number" min="0" step="0.01" {...register('consultationFee')} error={e.consultationFee?.message} />
        <TextField label="Languages" hint="Comma separated, e.g. Nepali, English, Maithili" {...register('languages')} />
        <TextField label="Practice phone" type="tel" {...register('contactPhone')} error={e.contactPhone?.message} />
        <fieldset className="flex flex-wrap gap-6 sm:col-span-2">
          <legend className="mb-1 text-sm font-medium">Consultation modes</legend>
          <CheckboxField label="In person" {...register('inPerson')} />
          <CheckboxField label="Online (video consultations are not yet built into the platform)" {...register('online')} />
        </fieldset>
        <SelectField label="Practice province" placeholder="—" options={Object.keys(meta?.provinces ?? {})} {...register('practiceAddress.province', { onChange: () => setValue('practiceAddress.district', '') })} />
        <SelectField label="Practice district" placeholder="—" options={meta?.provinces?.[province] ?? []} {...register('practiceAddress.district')} error={errorAt(e, 'practiceAddress.district')} />
        <TextField label="Municipality" {...register('practiceAddress.municipality')} />
        <TextField label="Clinic address" {...register('practiceAddress.line1')} />
        <TextAreaField className="sm:col-span-2" label="About you" rows={4} {...register('bio')} error={e.bio?.message} />

        <fieldset className="space-y-3 sm:col-span-2">
          <legend className="text-sm font-medium">Qualifications</legend>
          {fields.map((field, i) => (
            <div key={field.id} className="grid gap-3 sm:grid-cols-[1fr_1.5fr_6rem_auto] sm:items-end">
              <TextField label="Degree" placeholder="MBBS" {...register(`qualifications.${i}.degree`)} error={errorAt(e, `qualifications.${i}.degree`)} />
              <TextField label="Institution" {...register(`qualifications.${i}.institution`)} />
              <TextField label="Year" type="number" {...register(`qualifications.${i}.year`)} error={errorAt(e, `qualifications.${i}.year`)} />
              <Button variant="ghost" icon={Trash2} aria-label="Remove qualification" onClick={() => remove(i)} />
            </div>
          ))}
          <Button variant="secondary" size="sm" icon={Plus} onClick={() => append({ degree: '', institution: '', year: '' })}>Add qualification</Button>
        </fieldset>
        <div className="flex justify-end sm:col-span-2"><Button type="submit" loading={mutation.isPending}>Save profile</Button></div>
      </form>
    </Card>
  );
}

function PhotoCard({ profile }) {
  const mutation = useProfileMutation(doctorsApi.uploadPhoto, { returnsProfile: true });
  return (
    <Card title="Profile photo" description="A clear, professional photo helps patients recognise you.">
      <div className="flex items-center gap-4">
        {profile.photoUrl ? <img src={profile.photoUrl} alt="" className="h-20 w-20 rounded-full object-cover" /> : <span className="flex h-20 w-20 items-center justify-center rounded-full bg-slate-100"><UserRound className="h-8 w-8 text-slate-400" aria-hidden="true" /></span>}
        <FileInputButton label="Upload photo" accept="image/png,image/jpeg,image/webp" onFile={(f) => mutation.mutate(f)} loading={mutation.isPending} />
      </div>
      {mutation.isError && <Alert tone="error" className="mt-3">{apiErrorMessage(mutation.error)}</Alert>}
    </Card>
  );
}

function CredentialsCard({ profile }) {
  const upload = useProfileMutation(doctorsApi.uploadCredential);
  const remove = useProfileMutation(doctorsApi.deleteCredential);
  const canRemove = ['draft', 'rejected'].includes(profile.verificationStatus);
  return (
    <Card title="Credentials" description="NMC registration certificate, degree certificates. Visible only to you and platform administrators.">
      <div className="space-y-3">
        {(upload.isError || remove.isError) && <Alert tone="error">{apiErrorMessage(upload.error ?? remove.error)}</Alert>}
        <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
          {profile.credentialDocuments.length ? (
            profile.credentialDocuments.map((doc) => (
              <li key={doc.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <FileUp className="h-4 w-4 text-slate-400" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{doc.originalName}</span>
                <span className="text-xs text-slate-500">{formatFileSize(doc.size)}</span>
                <Button variant="ghost" size="sm" icon={Download} aria-label={`Download ${doc.originalName}`} onClick={() => openPrivateFile(doc.url, doc.originalName)} />
                {canRemove && <Button variant="ghost" size="sm" icon={Trash2} aria-label={`Delete ${doc.originalName}`} onClick={() => remove.mutate(doc.id)} />}
              </li>
            ))
          ) : (
            <li className="px-3 py-4 text-sm text-slate-500">No documents uploaded yet.</li>
          )}
        </ul>
        <FileInputButton label="Upload document" accept="application/pdf,image/png,image/jpeg,image/webp" onFile={(f) => upload.mutate(f)} loading={upload.isPending} />
      </div>
    </Card>
  );
}
