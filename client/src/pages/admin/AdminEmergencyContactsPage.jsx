/**
 * Emergency numbers shown on the public emergency page. Nothing is built into the app: every
 * number is added here with its source, and marked verified only after checking it against an
 * official source. Changing a verified number makes it unverified again (server rule).
 */
import { useState } from 'react';
import { useWatch } from 'react-hook-form';
import { useServerForm } from '../../hooks/useServerForm.js';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Phone, Plus, ShieldAlert } from 'lucide-react';
import { Alert, Badge, Button, CheckboxField, EmptyState, ErrorState, LoadingBlock, Modal, PageHeader, SelectField, TextAreaField, TextField } from '../../components/ui/index.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { useMeta } from '../../hooks/useMeta.js';
import { apiErrorMessage } from '../../services/api.js';
import { CATEGORY_LABELS, emergencyApi } from '../../services/emergency.js';
import { formatDate, formatDateTime } from '../../utils/format.js';
import { applyServerErrors, errorAt } from '../../utils/validation.js';

export default function AdminEmergencyContactsPage() {
  useDocumentTitle('Emergency contacts');
  const [editing, setEditing] = useState(null); // contact | 'new' | null
  const [verifying, setVerifying] = useState(null);
  const query = useQuery({ queryKey: ['admin-emergency-contacts'], queryFn: emergencyApi.adminList });
  return (
    <div className="space-y-6">
      <PageHeader
        title="Emergency contacts"
        description="Numbers shown on the public emergency page. Add each number with its source; mark it verified only after checking it against an official source."
        actions={<Button icon={Plus} onClick={() => setEditing('new')}>Add number</Button>}
      />
      <Alert tone="warning">Never add a number you have not checked. Unverified numbers are shown to the public with a “not yet verified” label.</Alert>
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data &&
        (query.data.length ? (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
            {query.data.map((c) => (
              <li key={c.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                <div className={c.active ? '' : 'opacity-60'}>
                  <p className="font-semibold">{c.name} <span className="font-normal text-slate-500">· {CATEGORY_LABELS[c.category]}</span></p>
                  <p className="flex items-center gap-1 text-sm"><Phone className="h-4 w-4" aria-hidden="true" />{[c.phone, ...c.alternatePhones].join(', ')}</p>
                  <p className="text-xs text-slate-500">{c.coverage.scope === 'national' ? 'National' : c.coverage.scope === 'province' ? `Province: ${c.coverage.province}` : `District: ${c.coverage.district}`}{c.available24x7 ? ' · 24 hours' : ''} · order {c.displayOrder}</p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {c.verified ? <Badge tone="green" icon={BadgeCheck}>Verified {formatDate(c.verifiedAt)}</Badge> : <Badge tone="amber" icon={ShieldAlert}>Unverified</Badge>}
                    {!c.active && <Badge tone="slate">Hidden</Badge>}
                  </div>
                  {c.source && <p className="mt-1 text-xs text-slate-500">Source: {c.source.name}{c.source.url ? ` (${c.source.url})` : ''}{c.source.retrievedAt ? ` · checked ${formatDateTime(c.source.retrievedAt)}` : ''}</p>}
                  {c.verificationNotes && <p className="mt-1 text-xs text-slate-600">{c.verificationNotes}</p>}
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button size="sm" variant="secondary" onClick={() => setEditing(c)}>Edit</Button>
                  <Button size="sm" variant={c.verified ? 'ghost' : 'primary'} onClick={() => setVerifying(c)}>{c.verified ? 'Re-check' : 'Verify'}</Button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={Phone} title="No emergency numbers yet" description="The public emergency page tells people to call their local emergency number until numbers are added here." />
        ))}
      {editing && <ContactDialog contact={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {verifying && <VerifyDialog contact={verifying} onClose={() => setVerifying(null)} />}
    </div>
  );
}

function ContactDialog({ contact, onClose }) {
  const queryClient = useQueryClient();
  const { data: meta } = useMeta();
  const { register, handleSubmit, control, setError, formState } = useServerForm({
    defaultValues: {
      name: contact?.name ?? '',
      category: contact?.category ?? 'ambulance',
      phone: contact?.phone ?? '',
      alternatePhones: contact?.alternatePhones?.join(', ') ?? '',
      description: contact?.description ?? '',
      available24x7: contact?.available24x7 ?? false,
      scope: contact?.coverage.scope ?? 'national',
      province: contact?.coverage.province ?? '',
      district: contact?.coverage.district ?? '',
      sourceName: contact?.source?.name ?? '',
      sourceUrl: contact?.source?.url ?? '',
      displayOrder: contact?.displayOrder ?? 100,
      active: contact?.active ?? true,
    },
  });
  const scope = useWatch({ control, name: 'scope' });
  const save = useMutation({
    mutationFn: (body) => (contact ? emergencyApi.adminUpdate(contact.id, body) : emergencyApi.adminCreate(body)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-emergency-contacts'] });
      onClose();
    },
  });
  const e = formState.errors;
  const submit = (v) => {
    const body = {
      name: v.name,
      category: v.category,
      phone: v.phone,
      alternatePhones: v.alternatePhones.split(',').map((p) => p.trim()).filter(Boolean),
      description: v.description,
      available24x7: v.available24x7,
      coverage: { scope: v.scope, ...(v.scope === 'province' && v.province ? { province: v.province } : {}), ...(v.scope === 'district' && v.district ? { district: v.district } : {}) },
      source: { ...(v.sourceName ? { name: v.sourceName } : {}), ...(v.sourceUrl ? { url: v.sourceUrl } : {}) },
      displayOrder: Number(v.displayOrder),
      active: v.active,
    };
    save.mutate(body, { onError: (err) => applyServerErrors(err, setError) });
  };
  const districts = scope === 'district' ? Object.values(meta?.provinces ?? {}).flat().sort() : [];
  return (
    <Modal open onClose={onClose} title={contact ? 'Edit emergency number' : 'Add emergency number'} description={contact?.verified ? 'Changing the number or coverage of a verified entry marks it unverified until checked again.' : undefined} size="lg">
      <form onSubmit={handleSubmit(submit)} className="space-y-3" noValidate>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Name" required {...register('name', { required: 'Required' })} error={e.name?.message} />
          <SelectField label="Category" options={Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label }))} {...register('category')} />
          <TextField label="Phone or short code" required {...register('phone', { required: 'Required' })} error={e.phone?.message} />
          <TextField label="Other numbers (comma separated)" {...register('alternatePhones')} error={errorAt(e, 'alternatePhones')} />
          <SelectField label="Coverage" options={[{ value: 'national', label: 'Whole country' }, { value: 'province', label: 'One province' }, { value: 'district', label: 'One district' }]} {...register('scope')} />
          {scope === 'province' && <SelectField label="Province" placeholder="Choose…" options={Object.keys(meta?.provinces ?? {})} {...register('province')} error={errorAt(e, 'coverage.province')} />}
          {scope === 'district' && <SelectField label="District" placeholder="Choose…" options={districts} {...register('district')} error={errorAt(e, 'coverage.district')} />}
        </div>
        <TextAreaField label="Description" rows={2} {...register('description')} />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Source (who publishes this number)" {...register('sourceName')} />
          <TextField label="Source link" type="url" {...register('sourceUrl')} error={errorAt(e, 'source.url')} />
          <TextField label="Display order (lower first)" type="number" min="0" max="1000" {...register('displayOrder')} />
        </div>
        <div className="flex flex-wrap gap-6">
          <CheckboxField label="Available 24 hours" {...register('available24x7')} />
          <CheckboxField label="Show on the public page" {...register('active')} />
        </div>
        {save.isError && <Alert tone="error">{apiErrorMessage(save.error)}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={save.isPending}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}

function VerifyDialog({ contact, onClose }) {
  const queryClient = useQueryClient();
  const [sourceName, setSourceName] = useState(contact.source?.name ?? '');
  const [sourceUrl, setSourceUrl] = useState(contact.source?.url ?? '');
  const [notes, setNotes] = useState(contact.verificationNotes ?? '');
  const mutation = useMutation({
    mutationFn: (verified) => emergencyApi.adminVerify(contact.id, { verified, ...(sourceName.trim() ? { sourceName: sourceName.trim() } : {}), ...(sourceUrl.trim() ? { sourceUrl: sourceUrl.trim() } : {}), ...(notes.trim() ? { notes: notes.trim() } : {}) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-emergency-contacts'] });
      onClose();
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={`Verify ${contact.name} (${contact.phone})`}
      description="Confirm the number against an official source (for example a government website or a call to the service) and record where you checked it."
      footer={
        <>
          {contact.verified && <Button variant="ghost" loading={mutation.isPending && mutation.variables === false} onClick={() => mutation.mutate(false)}>Mark unverified</Button>}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={mutation.isPending && mutation.variables === true} disabled={!sourceName.trim() && !sourceUrl.trim()} onClick={() => mutation.mutate(true)}>Mark verified</Button>
        </>
      }
    >
      <div className="space-y-3">
        <TextField label="Official source checked" required value={sourceName} onChange={(e) => setSourceName(e.target.value)} />
        <TextField label="Source link" type="url" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} />
        <TextAreaField label="Notes (how and when it was checked)" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
        {mutation.isError && <Alert tone="error">{apiErrorMessage(mutation.error)}</Alert>}
      </div>
    </Modal>
  );
}
