import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerForm } from '../../hooks/useServerForm.js';
import { Alert, Badge, Button, Card, DataTable, ErrorState, LoadingBlock, PageHeader, SelectField, Tabs, TextAreaField, TextField } from '../../components/ui/index.js';
import { LevelBadge } from '../../components/care/AssessmentResult.jsx';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { apiErrorMessage } from '../../services/api.js';
import { symptomRulesApi } from '../../services/admin.js';
import { formatDate, formatDateTime, toDateInputValue } from '../../utils/format.js';
import { applyServerErrors } from '../../utils/validation.js';

function describeWhen(when) {
  const parts = [];
  if (when.all) parts.push(`all of: ${when.all.join(', ')}`);
  if (when.any) parts.push(`any of: ${when.any.join(', ')}`);
  if (when.minDays != null) parts.push(`≥ ${when.minDays} days`);
  if (when.maxDays != null) parts.push(`≤ ${when.maxDays} days`);
  if (when.minAgeMonths != null) parts.push(`age ≥ ${when.minAgeMonths} months`);
  if (when.maxAgeMonths != null) parts.push(`age ≤ ${when.maxAgeMonths} months`);
  if (when.severity) parts.push(`severity: ${when.severity.join('/')}`);
  if (when.pregnant) parts.push('pregnant');
  return parts.join(' · ');
}

export default function AdminRulesPage() {
  useDocumentTitle('Symptom rules');
  const [tab, setTab] = useState('rules');
  const query = useQuery({ queryKey: ['symptom-rules'], queryFn: symptomRulesApi.get });
  if (query.isPending) return <LoadingBlock />;
  if (query.isError) return <ErrorState error={query.error} onRetry={query.refetch} />;
  const d = query.data;
  return (
    <div className="space-y-6">
      <PageHeader title="Symptom assessment rules" description={`Rule set version ${d.version}. Rules are maintained in code (server/src/modules/symptoms/ruleset.js); any change must bump the version, so earlier reviews no longer apply.`} />
      {d.clinicallyReviewed ? (
        <Alert tone="success" title="Clinically reviewed">An approved clinician review is recorded for this version.</Alert>
      ) : (
        <Alert tone="warning" title="Not clinically reviewed">Users are told the guidance is a draft. A licensed clinician must review this version before the tool is used with real patients.</Alert>
      )}
      <Tabs tabs={[{ key: 'rules', label: `Rules (${d.rules.length})` }, { key: 'flags', label: `Danger signs (${d.redFlags.length})` }, { key: 'symptoms', label: `Symptoms (${d.symptoms.length})` }, { key: 'reviews', label: `Reviews (${d.reviews.length})` }]} value={tab} onChange={setTab} label="Rule set sections" />
      {tab === 'rules' && (
        <DataTable caption="Rules" rows={d.rules} columns={[
          { key: 'id', header: 'Rule', render: (r) => <code className="text-xs">{r.id}</code> },
          { key: 'level', header: 'Level', render: (r) => <LevelBadge level={r.level} /> },
          { key: 'when', header: 'When', render: (r) => <span className="text-xs">{describeWhen(r.when)}</span> },
          { key: 'reason', header: 'Message to the user', render: (r) => <span className="text-xs">{r.reason}</span> },
        ]} />
      )}
      {tab === 'flags' && (
        <DataTable caption="Danger signs" rows={d.redFlags} columns={[
          { key: 'q', header: 'Question', render: (f) => <span className="text-sm">{f.question}</span> },
          { key: 'advice', header: 'First-aid advice', render: (f) => <span className="text-xs">{f.advice}</span> },
          { key: 'kw', header: 'Free-text phrases', render: (f) => <span className="text-xs text-slate-600">{f.keywords.join(', ')}</span> },
        ]} />
      )}
      {tab === 'symptoms' && (
        <DataTable caption="Symptoms" rows={d.symptoms} columns={[
          { key: 'label', header: 'Symptom', render: (s) => s.label },
          { key: 'system', header: 'Body system', render: (s) => <Badge>{s.system}</Badge> },
          { key: 'syn', header: 'Recognised phrases', render: (s) => <span className="text-xs text-slate-600">{s.synonyms.join(', ')}</span> },
        ]} />
      )}
      {tab === 'reviews' && <Reviews reviews={d.reviews} version={d.version} />}
    </div>
  );
}

function Reviews({ reviews, version }) {
  const queryClient = useQueryClient();
  const { register, handleSubmit, setError, reset, formState } = useServerForm({ defaultValues: { outcome: 'approved', reviewerName: '', reviewerQualification: '', reviewerRegistration: '', reviewedAt: toDateInputValue(), notes: '' } });
  const mutation = useMutation({ mutationFn: symptomRulesApi.review, onSuccess: (data) => { queryClient.setQueryData(['symptom-rules'], data); reset(); } });
  const e = formState.errors;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card title={`Record a clinician review of ${version}`} description="Record only a review that actually took place. The record is audited.">
        <form onSubmit={handleSubmit((v) => mutation.mutate(Object.fromEntries(Object.entries(v).filter(([, x]) => x !== '')), { onError: (err) => applyServerErrors(err, setError) }))} className="space-y-3" noValidate>
          <SelectField label="Outcome" options={[{ value: 'approved', label: 'Approved for use' }, { value: 'changes_requested', label: 'Changes requested' }]} {...register('outcome')} />
          <TextField label="Reviewer name" required {...register('reviewerName', { required: 'Required' })} error={e.reviewerName?.message} />
          <TextField label="Qualification" {...register('reviewerQualification')} />
          <TextField label="Registration number (e.g. NMC)" required {...register('reviewerRegistration', { required: 'Required' })} error={e.reviewerRegistration?.message} />
          <TextField label="Review date" type="date" max={toDateInputValue()} {...register('reviewedAt', { required: 'Required' })} error={e.reviewedAt?.message} />
          <TextAreaField label="Notes" rows={3} {...register('notes')} />
          {mutation.isError && <Alert tone="error">{apiErrorMessage(mutation.error)}</Alert>}
          {mutation.isSuccess && <Alert tone="success">Review recorded.</Alert>}
          <Button type="submit" loading={mutation.isPending}>Record review</Button>
        </form>
      </Card>
      <Card title="Review history">
        {reviews.length ? (
          <ul className="divide-y divide-slate-100 text-sm">
            {reviews.map((r) => (
              <li key={r.id} className="py-2">
                <p className="font-medium">{r.reviewerName} <span className="font-normal text-slate-500">({r.reviewerRegistration})</span> <Badge tone={r.outcome === 'approved' ? 'green' : 'amber'}>{r.outcome === 'approved' ? 'Approved' : 'Changes requested'}</Badge></p>
                <p className="text-xs text-slate-500">Version {r.version} · reviewed {formatDate(r.reviewedAt)} · recorded by {r.recordedBy} on {formatDateTime(r.createdAt)}</p>
                {r.notes && <p className="mt-1 text-slate-700">{r.notes}</p>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-600">No reviews recorded.</p>
        )}
      </Card>
    </div>
  );
}
