/**
 * Organization profile & verification: details, address, map location, opening hours,
 * pharmacy licence details, logo and verification documents, then submission for review.
 */
import { useState } from 'react';
import { useWatch } from 'react-hook-form';
import { useServerForm } from '../../hooks/useServerForm.js';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Download, FileUp, Send, Trash2 } from 'lucide-react';
import { Alert, Button, Card, CheckboxField, ErrorState, LoadingBlock, PageHeader, SelectField, StatusBadge, TextAreaField, TextField } from '../../components/ui/index.js';
import { FileInputButton } from '../../components/common/FileInputButton.jsx';
import { LocationPicker } from '../../components/common/LocationPicker.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { useMeta } from '../../hooks/useMeta.js';
import { apiErrorMessage } from '../../services/api.js';
import { openPrivateFile, orgApi } from '../../services/organizations.js';
import { applyServerErrors, compact, errorAt } from '../../utils/validation.js';
import { formatDate, formatFileSize } from '../../utils/format.js';
import { useOrganization } from './useOrganization.js';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * A change to the organization, which is reloaded afterwards. `returnsOrg`: the response is the whole
 * updated organization and is shown at once (an uploaded file or an empty delete is not).
 */
function useOrgMutation(orgId, fn, { returnsOrg = false } = {}) {
  const queryClient = useQueryClient();
  const { reloadAccount } = useAuth();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (data) => {
      if (returnsOrg) queryClient.setQueryData(['organization', orgId], data);
      await queryClient.invalidateQueries({ queryKey: ['organization', orgId] });
      await reloadAccount();
    },
  });
}

export default function OrgProfilePage() {
  const { data: org, isPending, isError, error, refetch, orgId } = useOrganization();
  useDocumentTitle('Organization profile');
  if (isPending) return <LoadingBlock />;
  if (isError) return <ErrorState error={error} onRetry={refetch} />;

  const locked = org.verificationStatus === 'verified';
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title="Profile & verification" description="Keep your public information accurate. Patients rely on it to find and contact you.">
        <div className="mt-2"><StatusBadge status={org.verificationStatus} /></div>
      </PageHeader>
      <SubmitPanel org={org} orgId={orgId} />
      <BasicInfoForm org={org} orgId={orgId} locked={locked} />
      <AddressForm org={org} orgId={orgId} />
      <LocationCard org={org} orgId={orgId} />
      <HoursForm org={org} orgId={orgId} />
      {org.type === 'pharmacy' && <PharmacyDetailsForm org={org} orgId={orgId} locked={locked} />}
      <LogoCard org={org} orgId={orgId} />
      <DocumentsCard org={org} orgId={orgId} />
    </div>
  );
}

function SubmitPanel({ org, orgId }) {
  const [errors, setErrors] = useState(null);
  const submit = useOrgMutation(orgId, () => orgApi.submitVerification(orgId), { returnsOrg: true });
  if (!['draft', 'rejected'].includes(org.verificationStatus)) {
    return org.verificationStatus === 'pending' ? (
      <Alert tone="info" title="Under review">Submitted {formatDate(org.submittedAt)}. An administrator will review your documents.</Alert>
    ) : null;
  }
  return (
    <Alert
      tone={org.verificationStatus === 'rejected' ? 'error' : 'info'}
      title={org.verificationStatus === 'rejected' ? 'Changes requested' : 'Ready to submit?'}
      action={
        <Button
          icon={Send}
          loading={submit.isPending}
          onClick={() =>
            submit.mutate(undefined, {
              onError: (err) => setErrors(err.response?.data?.error?.details ?? [{ message: apiErrorMessage(err) }]),
              onSuccess: () => setErrors(null),
            })
          }
        >
          Submit for verification
        </Button>
      }
    >
      {org.verificationStatus === 'rejected' && org.verificationNotes && <p className="mb-1">Administrator note: {org.verificationNotes}</p>}
      Set the location, upload at least one registration or licence document, then submit.
      {errors && (
        <ul className="mt-2 list-disc pl-5 font-medium">
          {errors.map((e) => <li key={e.path ?? e.message}>{e.message}</li>)}
        </ul>
      )}
    </Alert>
  );
}

function SavedAlert({ mutation }) {
  if (mutation.isSuccess) return <Alert tone="success">Saved.</Alert>;
  if (mutation.isError && !mutation.error.response?.data?.error?.details) return <Alert tone="error">{apiErrorMessage(mutation.error)}</Alert>;
  return null;
}

function BasicInfoForm({ org, orgId, locked }) {
  const { register, handleSubmit, setError, formState } = useServerForm({
    defaultValues: {
      name: org.name,
      registrationNumber: org.registrationNumber,
      registrationAuthority: org.registrationAuthority ?? '',
      description: org.description ?? '',
      is24x7: org.is24x7,
      contact: { phone: org.contact?.phone ?? '', emergencyPhone: org.contact?.emergencyPhone ?? '', email: org.contact?.email ?? '', website: org.contact?.website ?? '' },
    },
  });
  const mutation = useOrgMutation(orgId, (body) => orgApi.updateProfile(orgId, body), { returnsOrg: true });
  const onSubmit = (values) => {
    const body = { ...values, contact: { ...values.contact, website: values.contact.website || '', emergencyPhone: values.contact.emergencyPhone || '' } };
    if (locked) {
      delete body.name;
      delete body.registrationNumber;
    }
    mutation.mutate(body, { onError: (err) => applyServerErrors(err, setError) });
  };
  const e = formState.errors;
  return (
    <Card title="Basic information">
      <form onSubmit={handleSubmit(onSubmit)} className="grid gap-4 sm:grid-cols-2" noValidate>
        <div className="sm:col-span-2"><SavedAlert mutation={mutation} /></div>
        <TextField label="Name" disabled={locked} hint={locked ? 'Verified details can only be changed by an administrator.' : undefined} {...register('name')} error={e.name?.message} />
        <TextField label="Registration number" disabled={locked} {...register('registrationNumber')} error={e.registrationNumber?.message} />
        <TextField label="Registered with (authority)" placeholder="e.g. Office of the Company Registrar" {...register('registrationAuthority')} error={e.registrationAuthority?.message} />
        <TextField label="Website" placeholder="https://" {...register('contact.website')} error={errorAt(e, 'contact.website')} />
        <TextField label="Phone" type="tel" {...register('contact.phone')} error={errorAt(e, 'contact.phone')} />
        <TextField label="Emergency phone" type="tel" {...register('contact.emergencyPhone')} error={errorAt(e, 'contact.emergencyPhone')} />
        <TextField label="Email" type="email" {...register('contact.email')} error={errorAt(e, 'contact.email')} />
        <CheckboxField className="self-end" label="Open 24 hours, 7 days a week" {...register('is24x7')} />
        <TextAreaField className="sm:col-span-2" label="Description" rows={4} {...register('description')} error={e.description?.message} />
        <div className="flex justify-end sm:col-span-2"><Button type="submit" loading={mutation.isPending}>Save</Button></div>
      </form>
    </Card>
  );
}

function AddressForm({ org, orgId }) {
  const { data: meta } = useMeta();
  const { register, handleSubmit, control, setValue, setError, formState } = useServerForm({
    defaultValues: { address: { province: org.address?.province ?? '', district: org.address?.district ?? '', municipality: org.address?.municipality ?? '', ward: org.address?.ward ?? '', locality: org.address?.locality ?? '', line1: org.address?.line1 ?? '' } },
  });
  const province = useWatch({ control, name: 'address.province' });
  const mutation = useOrgMutation(orgId, (body) => orgApi.updateProfile(orgId, body), { returnsOrg: true });
  const e = formState.errors;
  return (
    <Card title="Address">
      <form onSubmit={handleSubmit((v) => mutation.mutate(compact(v), { onError: (err) => applyServerErrors(err, setError) }))} className="grid gap-4 sm:grid-cols-2" noValidate>
        <div className="sm:col-span-2"><SavedAlert mutation={mutation} /></div>
        <SelectField label="Province" options={Object.keys(meta?.provinces ?? {})} placeholder="Choose…" {...register('address.province', { onChange: () => setValue('address.district', '') })} error={errorAt(e, 'address.province')} />
        <SelectField label="District" options={meta?.provinces?.[province] ?? []} placeholder="Choose…" {...register('address.district')} error={errorAt(e, 'address.district')} />
        <TextField label="Municipality" {...register('address.municipality')} error={errorAt(e, 'address.municipality')} />
        <div className="grid grid-cols-[6rem_1fr] gap-3">
          <TextField label="Ward" {...register('address.ward')} />
          <TextField label="Locality" {...register('address.locality')} />
        </div>
        <TextField className="sm:col-span-2" label="Street / building" {...register('address.line1')} />
        <div className="flex justify-end sm:col-span-2"><Button type="submit" loading={mutation.isPending}>Save address</Button></div>
      </form>
    </Card>
  );
}

function LocationCard({ org, orgId }) {
  const [point, setPoint] = useState(org.location);
  const mutation = useOrgMutation(orgId, (location) => orgApi.updateProfile(orgId, { location }), { returnsOrg: true });
  const changed = point && (point.lat !== org.location?.lat || point.lng !== org.location?.lng);
  return (
    <Card title="Location on the map" description="Used for nearby search and directions. Place the marker on your main entrance.">
      <div className="space-y-3">
        <SavedAlert mutation={mutation} />
        <LocationPicker value={point} onChange={setPoint} />
        <div className="flex justify-end">
          <Button disabled={!changed} loading={mutation.isPending} onClick={() => mutation.mutate(point)}>Save location</Button>
        </div>
      </div>
    </Card>
  );
}

function HoursForm({ org, orgId }) {
  const initial = DAYS.map((_, day) => {
    const h = org.operatingHours?.find((x) => x.dayOfWeek === day);
    return { dayOfWeek: day, open: h?.open ?? '09:00', close: h?.close ?? '17:00', closed: h ? h.closed : false };
  });
  const { register, handleSubmit, control } = useServerForm({ defaultValues: { hours: initial } });
  const hours = useWatch({ control, name: 'hours' });
  const mutation = useOrgMutation(orgId, (operatingHours) => orgApi.updateProfile(orgId, { operatingHours }), { returnsOrg: true });
  const onSubmit = ({ hours: rows }) =>
    mutation.mutate(rows.map((r) => (r.closed ? { dayOfWeek: r.dayOfWeek, closed: true } : { dayOfWeek: r.dayOfWeek, open: r.open, close: r.close, closed: false })));
  return (
    <Card title="Opening hours" description={org.is24x7 ? 'Marked as open 24/7 — these hours are shown as general office hours.' : undefined}>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-3">
        <SavedAlert mutation={mutation} />
        {DAYS.map((day, i) => (
          <fieldset key={day} className="grid grid-cols-[7rem_1fr_1fr_auto] items-center gap-3">
            <legend className="sr-only">{day}</legend>
            <span className="text-sm font-medium">{day}</span>
            <TextField aria-label={`${day} opening time`} type="time" disabled={hours?.[i]?.closed} {...register(`hours.${i}.open`)} />
            <TextField aria-label={`${day} closing time`} type="time" disabled={hours?.[i]?.closed} {...register(`hours.${i}.close`)} />
            <CheckboxField label="Closed" {...register(`hours.${i}.closed`)} />
          </fieldset>
        ))}
        <div className="flex justify-end"><Button type="submit" loading={mutation.isPending}>Save hours</Button></div>
      </form>
    </Card>
  );
}

function PharmacyDetailsForm({ org, orgId, locked }) {
  const d = org.details ?? {};
  const { register, handleSubmit, setError, formState } = useServerForm({
    defaultValues: {
      licenseNumber: d.licenseNumber ?? '',
      licenseExpiresOn: d.licenseExpiresOn ? d.licenseExpiresOn.slice(0, 10) : '',
      ownerName: d.ownerName ?? '',
      homeDelivery: d.homeDelivery ?? false,
      responsiblePharmacist: { name: d.responsiblePharmacist?.name ?? '', registrationNumber: d.responsiblePharmacist?.registrationNumber ?? '', phone: d.responsiblePharmacist?.phone ?? '' },
    },
  });
  const mutation = useOrgMutation(orgId, (body) => orgApi.updatePharmacyDetails(orgId, body), { returnsOrg: true });
  const onSubmit = (values) => {
    const body = compact(values);
    if (locked) delete body.licenseNumber;
    body.homeDelivery = values.homeDelivery;
    mutation.mutate(body, { onError: (err) => applyServerErrors(err, setError) });
  };
  const e = formState.errors;
  return (
    <Card title="Pharmacy licence">
      <form onSubmit={handleSubmit(onSubmit)} className="grid gap-4 sm:grid-cols-2" noValidate>
        <div className="sm:col-span-2"><SavedAlert mutation={mutation} /></div>
        <TextField label="DDA licence number" disabled={locked} {...register('licenseNumber')} error={e.licenseNumber?.message} />
        <TextField label="Licence valid until" type="date" {...register('licenseExpiresOn')} error={e.licenseExpiresOn?.message} />
        <TextField label="Owner name" {...register('ownerName')} />
        <CheckboxField className="self-end" label="Home delivery available" {...register('homeDelivery')} />
        <TextField label="Responsible pharmacist" {...register('responsiblePharmacist.name')} />
        <TextField label="Pharmacist registration no." {...register('responsiblePharmacist.registrationNumber')} />
        <TextField label="Pharmacist phone" type="tel" {...register('responsiblePharmacist.phone')} error={errorAt(e, 'responsiblePharmacist.phone')} />
        <div className="flex items-end justify-end"><Button type="submit" loading={mutation.isPending}>Save licence details</Button></div>
      </form>
    </Card>
  );
}

function LogoCard({ org, orgId }) {
  const mutation = useOrgMutation(orgId, (file) => orgApi.uploadLogo(orgId, file), { returnsOrg: true });
  return (
    <Card title="Logo" description="Shown on your public profile. JPG, PNG or WebP.">
      <div className="flex items-center gap-4">
        {org.logoUrl ? <img src={org.logoUrl} alt={`${org.name} logo`} className="h-16 w-16 rounded-md border border-slate-200 object-contain" /> : <div className="h-16 w-16 rounded-md bg-slate-100" aria-hidden="true" />}
        <FileInputButton label="Upload logo" accept="image/png,image/jpeg,image/webp" onFile={(f) => mutation.mutate(f)} loading={mutation.isPending} />
      </div>
      {mutation.isError && <Alert tone="error" className="mt-3">{apiErrorMessage(mutation.error)}</Alert>}
    </Card>
  );
}

function DocumentsCard({ org, orgId }) {
  const upload = useOrgMutation(orgId, (file) => orgApi.uploadDocument(orgId, file));
  const remove = useOrgMutation(orgId, (fileId) => orgApi.deleteDocument(orgId, fileId));
  const canRemove = ['draft', 'rejected'].includes(org.verificationStatus);
  return (
    <Card title="Verification documents" description="Registration certificate, licence or other official documents. PDF or image, private to your organization and administrators.">
      <div className="space-y-3">
        {(upload.isError || remove.isError) && <Alert tone="error">{apiErrorMessage(upload.error ?? remove.error)}</Alert>}
        <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
          {org.verificationDocuments?.length ? (
            org.verificationDocuments.map((doc) => (
              <li key={doc.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <FileUp className="h-4 w-4 text-slate-400" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{doc.originalName}</span>
                <span className="text-xs text-slate-500">{formatFileSize(doc.size)} · {formatDate(doc.createdAt)}</span>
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
