import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ShoppingBag } from 'lucide-react';
import { Button, Card, ErrorState, LoadingBlock, PageHeader, StatusBadge } from '../../components/ui/index.js';
import { PrescriptionView } from '../../components/care/PrescriptionView.jsx';
import { PrescriptionActions } from '../doctor/PrescriptionWriter.jsx';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { prescriptionsApi } from '../../services/care.js';
import { formatDateTime } from '../../utils/format.js';
import { Link } from 'react-router';

/** Used at /patient/prescriptions/:id and /doctor/prescriptions/:id. */
export default function PrescriptionDetailPage({ portal = 'patient' }) {
  useDocumentTitle('Prescription');
  const { id } = useParams();
  const query = useQuery({ queryKey: ['prescription', id], queryFn: () => prescriptionsApi.get(id) });
  const versions = useQuery({ queryKey: ['prescription-versions', id], queryFn: () => prescriptionsApi.versions(id), enabled: Boolean(query.data && query.data.version > 1) });
  if (query.isPending) return <LoadingBlock />;
  if (query.isError) return <ErrorState error={query.error} onRetry={query.refetch} />;
  const p = query.data;
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Button to={`/${portal}/prescriptions`} variant="ghost" size="sm" icon={ArrowLeft}>All prescriptions</Button>
      <PageHeader
        title={`Prescription ${p.referenceCode}`}
        actions={portal === 'patient' && p.status === 'active' ? <Button to={`/patient/orders/new?prescription=${p.id}`} icon={ShoppingBag}>Order from a pharmacy</Button> : null}
      />
      <Card>
        <PrescriptionView prescription={p} actions={p.viewerRole === 'prescriber' && p.status === 'active' ? <PrescriptionActions prescription={p} /> : null} />
      </Card>
      {versions.data?.length > 1 && (
        <Card title="Version history">
          <ol className="divide-y divide-slate-100 text-sm">
            {versions.data.map((v) => (
              <li key={v.id} className="flex items-center justify-between gap-2 py-2">
                <span>
                  <Link to={`/${portal}/prescriptions/${v.id}`} className="font-medium text-brand-700 hover:underline">Version {v.version}</Link>
                  <span className="text-slate-500"> · {formatDateTime(v.issuedAt)}{v.amendReason ? ` · ${v.amendReason}` : ''}</span>
                </span>
                <StatusBadge status={v.status} />
              </li>
            ))}
          </ol>
        </Card>
      )}
    </div>
  );
}
