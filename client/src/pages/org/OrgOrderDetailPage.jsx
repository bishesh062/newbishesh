/**
 * Pharmacy view of one order: the attached prescription (every view is logged for the patient),
 * a quote builder that maps each prescribed line to a product the pharmacist chooses, and the
 * prepare → ready → dispense steps. Dispensing needs the dispense permission (pharmacists).
 */
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Phone, Plus, Trash2 } from 'lucide-react';
import { Alert, Button, Card, CheckboxField, ErrorState, LoadingBlock, Modal, PageHeader, SelectField, TextAreaField, TextField } from '../../components/ui/index.js';
import { OrderStatusBadge, addressLine } from '../../components/care/DirectoryParts.jsx';
import { PrescriptionView } from '../../components/care/PrescriptionView.jsx';
import { useDebounce } from '../../hooks/useDebounce.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { apiErrorMessage } from '../../services/api.js';
import { ORDER_STATUS, inventoryApi, orgOrdersApi } from '../../services/pharmacy.js';
import { formatDate, formatDateTime, formatNPR } from '../../utils/format.js';
import { QuoteTable } from '../patient/PatientOrderDetailPage.jsx';
import { useOrganization } from './useOrganization.js';

const OPEN = ['requested', 'quoted', 'confirmed', 'preparing', 'ready'];

function ProductPicker({ orgId, value, onChange }) {
  const [q, setQ] = useState('');
  const debounced = useDebounce(q);
  const query = useQuery({ queryKey: ['quote-picker', orgId, debounced], queryFn: () => inventoryApi.list(orgId, { q: debounced, filter: 'active', limit: 8 }), enabled: debounced.length >= 2 });
  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 p-2 text-sm">
        <span>
          <span className="font-medium">{value.medicineName}</span>{value.brandName ? ` (${value.brandName})` : ''}
          <span className="block text-xs text-slate-600">
            {value.requested ? 'Requested by the patient — price and stock are checked when you send the quote' : `${value.price != null ? `${formatNPR(value.price)} / ${value.unit}` : 'No price set'} · ${value.quantity} in stock${value.controlled ? ' · controlled' : ''}`}
          </span>
        </span>
        <Button size="sm" variant="ghost" onClick={() => onChange(null)}>Change</Button>
      </div>
    );
  }
  return (
    <div>
      <TextField label="Product" placeholder="Search your inventory" value={q} onChange={(e) => setQ(e.target.value)} />
      {query.data && (
        <ul className="mt-1 max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200 bg-white">
          {query.data.items.length === 0 && <li className="p-2 text-sm text-slate-600">No matching product in your inventory.</li>}
          {query.data.items.map((i) => (
            <li key={i.id}>
              <button type="button" className="w-full p-2 text-left text-sm hover:bg-slate-50" onClick={() => onChange(i)}>
                {i.medicineName}{i.brandName ? ` (${i.brandName})` : ''} · {i.quantity} {i.unit}(s){i.price == null ? ' · no price' : ''}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

let lineKey = 0;
const newLine = (fields = {}) => ({ key: ++lineKey, product: null, quantity: 1, prescriptionLine: '', ...fields });

function QuoteBuilder({ orgId, order, onDone }) {
  const rxItems = order.prescription?.items ?? [];
  const [lines, setLines] = useState(() => [
    ...rxItems.map((_, idx) => newLine({ prescriptionLine: String(idx) })),
    ...order.requestedItems.map((r) => newLine({ product: { id: r.inventoryItemId, medicineName: r.name, requested: true }, quantity: r.quantity })),
  ]);
  const [unavailable, setUnavailable] = useState([]); // { key, prescriptionLine, note }
  const [deliveryFee, setDeliveryFee] = useState('');
  const [validHours, setValidHours] = useState('24');
  const [note, setNote] = useState('');
  const update = (key, patch) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const quote = useMutation({
    mutationFn: () =>
      orgOrdersApi.quote(orgId, order.id, {
        lines: lines.filter((l) => l.product).map((l) => ({ inventoryItemId: l.product.id, quantity: Number(l.quantity), ...(l.prescriptionLine !== '' ? { prescriptionLine: Number(l.prescriptionLine) } : {}) })),
        unavailable: unavailable.map((u) => ({ prescriptionLine: Number(u.prescriptionLine), ...(u.note ? { note: u.note } : {}) })),
        ...(order.fulfilment === 'delivery' && deliveryFee !== '' ? { deliveryFee: Number(deliveryFee) } : {}),
        validHours: Number(validHours),
        ...(note ? { note } : {}),
      }),
    onSuccess: onDone,
  });
  const rxOptions = [{ value: '', label: 'Not from the prescription' }, ...rxItems.map((it, idx) => ({ value: String(idx), label: `${idx + 1}. ${it.name}${it.strength ? ` ${it.strength}` : ''}` }))];
  const estimate = lines.reduce((sum, l) => sum + (l.product?.price != null ? l.product.price * Number(l.quantity || 0) : 0), 0);
  const estimateComplete = lines.every((l) => !l.product || l.product.price != null);

  return (
    <Card title={order.status === 'quoted' ? 'Send a new quote' : 'Prepare a quote'} description="Prices come from your inventory. Choose the product for each prescribed medicine using your professional judgement.">
      <div className="space-y-4">
        {lines.map((l) => (
          <div key={l.key} className="grid gap-3 rounded-md border border-slate-200 p-3 md:grid-cols-[2fr_1fr_1.5fr_auto] md:items-end">
            <ProductPicker orgId={orgId} value={l.product} onChange={(product) => update(l.key, { product })} />
            <TextField label="Quantity" type="number" min="1" step="1" value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })} />
            {rxItems.length > 0 ? <SelectField label="Fulfils prescription line" options={rxOptions} value={l.prescriptionLine} onChange={(e) => update(l.key, { prescriptionLine: e.target.value })} /> : <span />}
            <Button variant="ghost" icon={Trash2} aria-label="Remove line" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} />
          </div>
        ))}
        <Button size="sm" variant="secondary" icon={Plus} onClick={() => setLines((ls) => [...ls, newLine()])}>Add line</Button>

        {rxItems.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium">Prescribed medicines you cannot supply</p>
            {unavailable.map((u) => (
              <div key={u.key} className="grid gap-2 sm:grid-cols-[1.5fr_2fr_auto] sm:items-end">
                <SelectField label="Line" options={rxOptions.slice(1)} value={u.prescriptionLine} onChange={(e) => setUnavailable((list) => list.map((x) => (x.key === u.key ? { ...x, prescriptionLine: e.target.value } : x)))} />
                <TextField label="Note for the patient" value={u.note} onChange={(e) => setUnavailable((list) => list.map((x) => (x.key === u.key ? { ...x, note: e.target.value } : x)))} />
                <Button variant="ghost" icon={Trash2} aria-label="Remove" onClick={() => setUnavailable((list) => list.filter((x) => x.key !== u.key))} />
              </div>
            ))}
            <Button size="sm" variant="ghost" icon={Plus} onClick={() => setUnavailable((list) => [...list, { key: ++lineKey, prescriptionLine: '0', note: '' }])}>Mark a line unavailable</Button>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-3">
          {order.fulfilment === 'delivery' && <TextField label="Delivery fee (Rs.)" type="number" min="0" step="0.01" value={deliveryFee} onChange={(e) => setDeliveryFee(e.target.value)} />}
          <SelectField label="Quote valid for" value={validHours} onChange={(e) => setValidHours(e.target.value)} options={['6', '12', '24', '48', '72'].map((h) => ({ value: h, label: `${h} hours` }))} />
        </div>
        <TextAreaField label="Note for the patient (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        {quote.isError && <Alert tone="error">{apiErrorMessage(quote.error)}</Alert>}
        <div className="flex flex-wrap items-center gap-3">
          <Button loading={quote.isPending} disabled={!lines.some((l) => l.product)} onClick={() => quote.mutate()}>Send quote</Button>
          {estimateComplete && <span className="text-sm text-slate-600">Estimated subtotal: {formatNPR(estimate)} (the server calculates the final total)</span>}
        </div>
      </div>
    </Card>
  );
}

function DispenseModal({ orgId, order, onClose, onDone }) {
  const [amountPaid, setAmountPaid] = useState(order.total != null ? String(order.total) : '');
  const [note, setNote] = useState('');
  const [checked, setChecked] = useState(false);
  const dispense = useMutation({
    mutationFn: () => orgOrdersApi.dispense(orgId, order.id, { ...(amountPaid !== '' ? { amountPaid: Number(amountPaid) } : {}), ...(note ? { note } : {}) }),
    onSuccess: (data) => {
      onDone(data);
      onClose();
    },
  });
  return (
    <Modal open onClose={onClose} title={`Hand over order ${order.referenceCode}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={dispense.isPending} disabled={!checked} onClick={() => dispense.mutate()}>Record as dispensed</Button></>}>
      <div className="space-y-3">
        {dispense.isError && <Alert tone="error">{apiErrorMessage(dispense.error)}</Alert>}
        <p className="text-sm text-slate-700">The stock for each line is removed from your inventory. The prescription is checked again, and dispensing is refused if the doctor cancelled or replaced it.</p>
        <TextField label="Amount received (Rs.)" type="number" min="0" step="0.01" value={amountPaid} onChange={(e) => setAmountPaid(e.target.value)} hint="Payment happens at the pharmacy; this only records it." />
        <TextAreaField label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        <CheckboxField label="I am the pharmacist handing over this order. I have checked the medicines against the prescription and explained how to take them." checked={checked} onChange={(e) => setChecked(e.target.checked)} />
      </div>
    </Modal>
  );
}

function RejectModal({ orgId, order, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const reject = useMutation({ mutationFn: () => orgOrdersApi.reject(orgId, order.id, { reason }), onSuccess: (data) => { onDone(data); onClose(); } });
  return (
    <Modal open onClose={onClose} title="Decline this order" footer={<><Button variant="secondary" onClick={onClose}>Back</Button><Button variant="danger" loading={reject.isPending} disabled={!reason.trim()} onClick={() => reject.mutate()}>Decline order</Button></>}>
      {reject.isError && <Alert tone="error">{apiErrorMessage(reject.error)}</Alert>}
      <TextAreaField label="Reason (shown to the patient)" required value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
    </Modal>
  );
}

export default function OrgOrderDetailPage() {
  const { id } = useParams();
  const { orgId, can } = useOrganization();
  const queryClient = useQueryClient();
  const [modal, setModal] = useState(null);
  const [requote, setRequote] = useState(false);
  const query = useQuery({ queryKey: ['org-order', orgId, id], queryFn: () => orgOrdersApi.get(orgId, id) });
  const o = query.data;
  useDocumentTitle(o ? `Order ${o.referenceCode}` : 'Order');
  const onDone = (data) => {
    queryClient.setQueryData(['org-order', orgId, id], data);
    queryClient.invalidateQueries({ queryKey: ['org-orders', orgId] });
    queryClient.invalidateQueries({ queryKey: ['inventory', orgId] });
    setRequote(false);
  };
  const advance = useMutation({ mutationFn: (status) => orgOrdersApi.advance(orgId, id, { status }), onSuccess: onDone });
  const canProcess = can('pharmacy.orders.process');
  const canDispense = can('pharmacy.orders.dispense');
  const quoteExpired = o?.status === 'quoted' && new Date(o.quoteExpiresAt) < new Date();
  const showBuilder = useMemo(() => o && canProcess && (o.status === 'requested' || (o.status === 'quoted' && (requote || quoteExpired))), [o, canProcess, requote, quoteExpired]);

  if (query.isPending) return <LoadingBlock />;
  if (query.isError) return <ErrorState error={query.error} onRetry={query.refetch} title="Order not found" />;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Order ${o.referenceCode}`}
        description={`Received ${formatDateTime(o.createdAt)}`}
        actions={<><OrderStatusBadge status={o.status} />{canProcess && OPEN.includes(o.status) && <Button size="sm" variant="ghost" onClick={() => setModal('reject')}>Decline</Button>}</>}
      />
      <p className="text-sm"><Link className="text-brand-700 hover:underline" to={`/org/${orgId}/orders`}>← All orders</Link></p>
      {advance.isError && <Alert tone="error">{apiErrorMessage(advance.error)}</Alert>}

      {o.status === 'confirmed' && canProcess && <Alert tone="info" title="The patient accepted the quote" action={<Button size="sm" loading={advance.isPending} onClick={() => advance.mutate('preparing')}>Start preparing</Button>}>Prepare the medicines, then mark the order ready.</Alert>}
      {o.status === 'preparing' && canProcess && <Alert tone="info" title="Being prepared" action={<Button size="sm" loading={advance.isPending} onClick={() => advance.mutate('ready')}>Mark ready</Button>}>The patient is told when the order is ready.</Alert>}
      {['confirmed', 'preparing', 'ready'].includes(o.status) && (
        canDispense ? (
          <Alert tone="success" title={o.status === 'ready' ? 'Ready for hand-over' : 'Hand-over'} action={<Button size="sm" onClick={() => setModal('dispense')}>Dispense</Button>}>Record the hand-over when the patient collects (or the delivery is made).</Alert>
        ) : (
          <Alert tone="info">Only a pharmacist can dispense this order.</Alert>
        )
      )}
      {o.status === 'quoted' && !quoteExpired && <Alert tone="info" title="Waiting for the patient" action={canProcess && !requote ? <Button size="sm" variant="secondary" onClick={() => setRequote(true)}>Change quote</Button> : null}>Quote valid until {formatDateTime(o.quoteExpiresAt)}.</Alert>}
      {quoteExpired && <Alert tone="warning">The quote expired before the patient confirmed it. You can send a new one.</Alert>}
      {o.status === 'dispensed' && <Alert tone="success" title="Dispensed">{formatDateTime(o.dispensedAt)} by {o.dispensedByName ?? 'a pharmacist'}{o.amountPaid != null ? ` · ${formatNPR(o.amountPaid)} received` : ''}.</Alert>}
      {o.status === 'rejected' && <Alert tone="warning" title="Declined">{o.rejectReason}</Alert>}
      {o.status === 'cancelled' && <Alert tone="warning" title="Cancelled by the patient">{o.cancelReason ?? 'No reason given.'}</Alert>}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {o.prescription && (
            <Card title="Attached prescription" description="Shared by the patient for this order. Your access is recorded in the patient's privacy log.">
              {o.otherDispensings?.length > 0 && (
                <Alert tone="warning" className="mb-4" title="This prescription has been dispensed before">
                  <ul className="list-disc pl-5">
                    {o.otherDispensings.map((d, i) => (
                      <li key={i}>{formatDate(d.dispensedAt)} {d.atThisPharmacy ? `at your pharmacy (${d.referenceCode})` : 'at another pharmacy'}: {d.lines.map((l) => `${l.name} × ${l.quantity}`).join(', ')}</li>
                    ))}
                  </ul>
                </Alert>
              )}
              <PrescriptionView prescription={o.prescription} allowDownload={false} />
            </Card>
          )}
          {o.requestedItems.length > 0 && (
            <Card title="Other items requested">
              <ul className="list-disc pl-5 text-sm">{o.requestedItems.map((r) => <li key={r.inventoryItemId}>{r.name} × {r.quantity}</li>)}</ul>
            </Card>
          )}
          {showBuilder && <QuoteBuilder orgId={orgId} order={o} onDone={onDone} />}
          {o.lines.length > 0 && !showBuilder && (
            <Card title="Quote">
              <QuoteTable order={o} />
              {o.pharmacyNote && <p className="mt-3 text-sm"><span className="font-medium">Your note: </span>{o.pharmacyNote}</p>}
            </Card>
          )}
        </div>
        <div className="space-y-6">
          <Card title="Patient">
            <p className="font-medium">{o.patient.name}</p>
            {o.contactPhone && <Button className="mt-2" size="sm" variant="secondary" icon={Phone} href={`tel:${o.contactPhone}`}>{o.contactPhone}</Button>}
            <p className="mt-3 text-sm">{o.fulfilment === 'delivery' ? `Delivery to: ${addressLine(o.deliveryAddress ?? {})}` : 'Collects from the pharmacy'}</p>
            {o.patientNote && <p className="mt-2 rounded-md bg-slate-50 p-2 text-sm">“{o.patientNote}”</p>}
          </Card>
          <Card title="History">
            <ol className="space-y-1 text-sm">
              {o.history.map((h, i) => <li key={i} className="flex justify-between gap-2"><span>{ORDER_STATUS[h.status]?.label ?? h.status}</span><span className="text-slate-500">{formatDateTime(h.at)}</span></li>)}
            </ol>
          </Card>
        </div>
      </div>

      {modal === 'dispense' && <DispenseModal orgId={orgId} order={o} onClose={() => setModal(null)} onDone={onDone} />}
      {modal === 'reject' && <RejectModal orgId={orgId} order={o} onClose={() => setModal(null)} onDone={onDone} />}
    </div>
  );
}
