import { useState } from 'react';
import { Download, ShieldAlert, ShieldCheck } from 'lucide-react';
import { Alert, Badge, Button, DemoBadge, StatusBadge } from '../ui/index.js';
import { prescriptionsApi } from '../../services/care.js';
import { apiErrorMessage } from '../../services/api.js';
import { openPrivateFile } from '../../services/organizations.js';
import { formatDate, formatDateTime } from '../../utils/format.js';

export function prescriptionItemLine(item) {
  return [item.dose, item.route, item.frequency, item.asNeeded ? 'when needed' : null, item.durationDays ? `for ${item.durationDays} day${item.durationDays > 1 ? 's' : ''}` : null, item.quantity ? `qty ${item.quantity}` : null]
    .filter(Boolean)
    .join(' · ');
}

export function PrescriptionItems({ items }) {
  return (
    <ol className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
      {items.map((item, i) => (
        <li key={i} className="p-3">
          <p className="font-medium">{i + 1}. {item.name}{item.strength ? ` ${item.strength}` : ''}{item.form ? <span className="text-slate-500"> ({item.form})</span> : null}</p>
          <p className="text-sm text-slate-700">{prescriptionItemLine(item)}</p>
          {item.instructions && <p className="text-sm text-slate-500">{item.instructions}</p>}
        </li>
      ))}
    </ol>
  );
}

export function PrescriptionView({ prescription: p, actions, allowDownload = true }) {
  const [downloadError, setDownloadError] = useState('');
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={p.status} />
        <Badge>Version {p.version}</Badge>
        <DemoBadge show={p.isDemoData} />
        {p.integrityOk ? (
          <Badge tone="green" icon={ShieldCheck}>Content unchanged since issue</Badge>
        ) : (
          <Badge tone="red" icon={ShieldAlert}>Integrity check failed</Badge>
        )}
      </div>
      {!p.integrityOk && <Alert tone="error">The stored prescription no longer matches the content the doctor attested. Do not use it; contact the doctor or the platform.</Alert>}
      {p.status === 'revoked' && <Alert tone="error" title="Cancelled by the doctor">{p.revokedReason ?? 'Do not use this prescription.'}</Alert>}
      {p.status === 'superseded' && <Alert tone="warning">A newer version of this prescription exists. Use the latest version.</Alert>}
      {p.status === 'expired' && <Alert tone="warning">This prescription has passed its validity date.</Alert>}
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div><dt className="text-slate-500">Reference</dt><dd className="font-mono">{p.referenceCode}</dd></div>
        <div><dt className="text-slate-500">Doctor</dt><dd>{p.doctor.title ? `${p.doctor.title} ` : ''}{p.doctor.displayName}{p.doctor.licenseNumber ? <span className="text-slate-500"> · Reg. {p.doctor.licenseNumber}</span> : null}</dd></div>
        <div><dt className="text-slate-500">Patient</dt><dd>{p.patient.name ?? '—'}</dd></div>
        <div><dt className="text-slate-500">Issued</dt><dd>{formatDateTime(p.issuedAt)}</dd></div>
        <div><dt className="text-slate-500">Valid until</dt><dd>{formatDate(p.validUntil)}</dd></div>
        {p.organization && <div><dt className="text-slate-500">Hospital</dt><dd>{p.organization.name}</dd></div>}
      </dl>
      <PrescriptionItems items={p.items} />
      {p.notes && <p className="whitespace-pre-wrap rounded-md bg-slate-50 p-3 text-sm">{p.notes}</p>}
      {p.amendReason && <p className="text-sm text-slate-600"><span className="font-medium">Reason for this version:</span> {p.amendReason}</p>}
      {p.acknowledgedWarnings?.length > 0 && (
        <Alert tone="warning" title="Warnings the doctor reviewed before issuing">
          <ul className="list-disc pl-5">
            {p.acknowledgedWarnings.map((w, i) => (
              <li key={i}>{w.message}</li>
            ))}
          </ul>
        </Alert>
      )}
      <p className="text-xs text-slate-500">{p.attestation.statement} Fingerprint: <span className="break-all font-mono">{p.attestation.contentHash}</span></p>
      {downloadError && <Alert tone="error">{downloadError}</Alert>}
      <div className="flex flex-wrap gap-2">
        {allowDownload && (
          <Button variant="secondary" icon={Download} onClick={() => openPrivateFile(prescriptionsApi.pdfUrl(p.id), `prescription-${p.referenceCode}-v${p.version}.pdf`).catch((e) => setDownloadError(apiErrorMessage(e)))}>
            Download PDF
          </Button>
        )}
        {actions}
      </div>
    </div>
  );
}
