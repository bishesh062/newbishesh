import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, ArrowLeft, Trash2 } from 'lucide-react';
import { Button, Card, ConfirmDialog, EmptyState, ErrorState, LoadingBlock, PageHeader, Pagination } from '../../components/ui/index.js';
import { AssessmentResult, LevelBadge } from '../../components/care/AssessmentResult.jsx';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { symptomsApi } from '../../services/care.js';
import { formatDateTime } from '../../utils/format.js';
import { useNavigate } from 'react-router';

export default function PatientAssessmentsPage() {
  useDocumentTitle('Symptom assessments');
  const [page, setPage] = useState(1);
  const query = useQuery({ queryKey: ['assessments', page], queryFn: () => symptomsApi.history({ page }), placeholderData: keepPreviousData });
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Symptom assessments" description="Checks you chose to save. Only you can see them unless you share them with a doctor." actions={<Button to="/symptom-checker" icon={Activity}>New check</Button>} />
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data &&
        (query.data.items.length ? (
          <ul className="space-y-3">
            {query.data.items.map((a) => (
              <li key={a.id}>
                <Link to={`/patient/assessments/${a.id}`} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4 hover:border-brand-300">
                  <span>
                    <span className="block font-medium">{a.result.headline}</span>
                    <span className="block text-sm text-slate-600">{a.result.matchedSymptoms.map((s) => s.label).join(', ') || 'Danger signs reported'}</span>
                    <span className="block text-xs text-slate-500">{formatDateTime(a.createdAt)}{a.subject === 'other' ? ' · for someone else' : ''}</span>
                  </span>
                  <LevelBadge level={a.level} />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={Activity} title="No saved checks" action={<Button to="/symptom-checker">Check symptoms</Button>} />
        ))}
      <Pagination meta={query.data?.meta} onPageChange={setPage} />
    </div>
  );
}

export function PatientAssessmentDetailPage() {
  useDocumentTitle('Symptom assessment');
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const query = useQuery({ queryKey: ['assessment', id], queryFn: () => symptomsApi.get(id) });
  const remove = useMutation({ mutationFn: () => symptomsApi.remove(id), onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['assessments'] }); navigate('/patient/assessments'); } });
  if (query.isPending) return <LoadingBlock />;
  if (query.isError) return <ErrorState error={query.error} onRetry={query.refetch} />;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Button to="/patient/assessments" variant="ghost" size="sm" icon={ArrowLeft}>All assessments</Button>
      <PageHeader title="Symptom assessment" description={`Saved ${formatDateTime(query.data.createdAt)} · rules ${query.data.ruleSetVersion}`} actions={<Button variant="ghost" icon={Trash2} onClick={() => setConfirm(true)}>Delete</Button>} />
      <Card><AssessmentResult result={query.data.result} /></Card>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={() => remove.mutate()} loading={remove.isPending} title="Delete this assessment?" confirmLabel="Delete" />
    </div>
  );
}
