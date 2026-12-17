import { useRef, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Trash2, Upload } from 'lucide-react';
import { Alert, Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, LoadingBlock, PageHeader, Pagination, SelectField, TextField } from '../../components/ui/index.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { useMeta } from '../../hooks/useMeta.js';
import { apiErrorMessage } from '../../services/api.js';
import { recordsApi } from '../../services/care.js';
import { openPrivateFile } from '../../services/organizations.js';
import { formatDate, formatFileSize, toDateInputValue } from '../../utils/format.js';

export const RECORD_TYPES = [
  { value: 'lab_report', label: 'Lab report' },
  { value: 'imaging', label: 'X-ray / scan' },
  { value: 'discharge_summary', label: 'Discharge summary' },
  { value: 'prescription', label: 'Prescription (paper)' },
  { value: 'vaccination', label: 'Vaccination' },
  { value: 'referral', label: 'Referral letter' },
  { value: 'other', label: 'Other' },
];
const typeLabel = (v) => RECORD_TYPES.find((t) => t.value === v)?.label ?? v;

export default function PatientRecordsPage() {
  useDocumentTitle('Documents');
  const queryClient = useQueryClient();
  const [type, setType] = useState('');
  const [page, setPage] = useState(1);
  const [deleting, setDeleting] = useState(null);
  const [error, setError] = useState('');
  const query = useQuery({ queryKey: ['records', type, page], queryFn: () => recordsApi.list({ page, ...(type ? { recordType: type } : {}) }), placeholderData: keepPreviousData });
  const remove = useMutation({ mutationFn: (id) => recordsApi.remove(id), onSuccess: () => { setDeleting(null); queryClient.invalidateQueries({ queryKey: ['records'] }); } });
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title="Documents" description="Keep lab reports, scans and letters in one place. Doctors can see them only if you share them under Privacy & consent." />
      <UploadCard onUploaded={() => queryClient.invalidateQueries({ queryKey: ['records'] })} />
      <div className="max-w-xs"><SelectField label="Show" options={RECORD_TYPES} placeholder="All documents" value={type} onChange={(e) => { setType(e.target.value); setPage(1); }} /></div>
      {error && <Alert tone="error">{error}</Alert>}
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data &&
        (query.data.items.length ? (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
            {query.data.items.map((r) => (
              <li key={r.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 font-medium"><FileText className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />{r.title} <Badge>{typeLabel(r.recordType)}</Badge></p>
                  <p className="text-xs text-slate-500">{r.recordDate ? formatDate(r.recordDate) : 'No date'}{r.providerName ? ` · ${r.providerName}` : ''} · {r.file?.originalName} ({formatFileSize(r.file?.size)})</p>
                  {r.notes && <p className="mt-1 text-sm text-slate-600">{r.notes}</p>}
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button size="sm" variant="secondary" onClick={() => openPrivateFile(r.file.url, r.file.originalName).catch((e) => setError(apiErrorMessage(e)))}>Download</Button>
                  <Button size="sm" variant="ghost" icon={Trash2} aria-label={`Delete ${r.title}`} onClick={() => setDeleting(r)} />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={FileText} title="No documents yet" />
        ))}
      <Pagination meta={query.data?.meta} onPageChange={setPage} />
      <ConfirmDialog open={Boolean(deleting)} onClose={() => setDeleting(null)} onConfirm={() => remove.mutate(deleting.id)} loading={remove.isPending} title="Delete this document?" message={`"${deleting?.title}" will be removed permanently.`} confirmLabel="Delete" />
    </div>
  );
}

function UploadCard({ onUploaded }) {
  const { data: meta } = useMeta();
  const fileRef = useRef(null);
  const [file, setFile] = useState(null);
  const [fields, setFields] = useState({ title: '', recordType: 'lab_report', recordDate: '', providerName: '', notes: '' });
  const [localError, setLocalError] = useState('');
  const upload = useMutation({
    mutationFn: () => recordsApi.upload(file, fields),
    onSuccess: () => {
      setFile(null);
      if (fileRef.current) fileRef.current.value = '';
      setFields({ title: '', recordType: 'lab_report', recordDate: '', providerName: '', notes: '' });
      onUploaded();
    },
  });
  const maxMb = meta?.maxUploadMb ?? 10;
  const submit = (e) => {
    e.preventDefault();
    if (!file) return setLocalError('Choose a PDF or image file.');
    if (file.size > maxMb * 1024 * 1024) return setLocalError(`The file is larger than ${maxMb} MB.`);
    if (!fields.title.trim()) return setLocalError('Give the document a title.');
    setLocalError('');
    upload.mutate();
  };
  const set = (k) => (e) => setFields({ ...fields, [k]: e.target.value });
  return (
    <Card title="Add a document">
      <form onSubmit={submit} className="space-y-3" noValidate>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Title" required value={fields.title} onChange={set('title')} placeholder="e.g. Blood test — November" />
          <SelectField label="Type" options={RECORD_TYPES} value={fields.recordType} onChange={set('recordType')} />
          <TextField label="Date on the document" type="date" max={toDateInputValue()} value={fields.recordDate} onChange={set('recordDate')} />
          <TextField label="Hospital, lab or clinic" value={fields.providerName} onChange={set('providerName')} />
        </div>
        <TextField label="Notes" value={fields.notes} onChange={set('notes')} />
        <div>
          <label htmlFor="record-file" className="mb-1 block text-sm font-medium">File (PDF, JPG or PNG, up to {maxMb} MB)</label>
          <input id="record-file" ref={fileRef} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-brand-800" />
        </div>
        {(localError || upload.isError) && <Alert tone="error">{localError || apiErrorMessage(upload.error)}</Alert>}
        {upload.isSuccess && <Alert tone="success">Document added.</Alert>}
        <div className="flex justify-end"><Button type="submit" icon={Upload} loading={upload.isPending}>Upload</Button></div>
      </form>
    </Card>
  );
}
