import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigation, Phone, ReceiptText } from 'lucide-react';
import { Alert, Button, Card, ConfirmDialog, DataTable, ErrorState, LoadingBlock, PageHeader, TextAreaField } from '../../components/ui/index.js';
import { OrderStatusBadge, addressLine } from '../../components/care/DirectoryParts.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { apiErrorCode, apiErrorMessage } from '../../services/api.js';
import { expensesApi } from '../../services/expenses.js';
import { directionsUrl } from '../../services/emergency.js';
import { ORDER_STATUS, ordersApi } from '../../services/pharmacy.js';
import { formatDate, formatDateTime, formatNPR, formatRelative } from '../../utils/format.js';

const CANCELLABLE = ['requested', 'quoted', 'confirmed', 'preparing', 'ready'];

export function QuoteTable({ order }) {
  return (
    <>
      <DataTable
        caption="Quoted items"
        rows={order.lines}
        rowKey={(l) => `${l.inventoryItemId}-${l.prescriptionLine ?? 'x'}`}
        columns={[
          { key: 'name', header: 'Medicine', render: (l) => (<><p className="font-medium">{l.name}</p>{l.brandName && <p className="text-xs text-slate-600">{l.brandName}</p>}</>) },
          { key: 'qty', header: 'Quantity', render: (l) => `${l.quantity} ${l.unit ?? ''}` },
          { key: 'price', header: 'Unit price', render: (l) => formatNPR(l.unitPrice) },
          { key: 'total', header: 'Total', className: 'text-right', render: (l) => formatNPR(l.lineTotal) },
        ]}
      />
      <dl className="mt-3 ml-auto max-w-xs space-y-1 text-sm">
        <div className="flex justify-between"><dt>Subtotal</dt><dd>{formatNPR(order.subtotal)}</dd></div>
        {order.fulfilment === 'delivery' && <div className="flex justify-between"><dt>Delivery</dt><dd>{formatNPR(order.deliveryFee)}</dd></div>}
        <div className="flex justify-between border-t border-slate-200 pt-1 font-semibold"><dt>Total</dt><dd>{formatNPR(order.total)}</dd></div>
      </dl>
      {order.unavailable.length > 0 && (
        <Alert tone="warning" className="mt-3" title="Not available at this pharmacy">
          <ul className="list-disc pl-5">{order.unavailable.map((u, i) => <li key={i}>{u.name}{u.note ? ` — ${u.note}` : ''}</li>)}</ul>
        </Alert>
      )}
    </>
  );
}

/** After hand-over: add the order to the patient's expenses once (the server refuses a second time). */
function OrderExpense({ order }) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const existing = useQuery({ queryKey: ['expenses', 'for-order', order.id], queryFn: () => expensesApi.list({ pharmacyOrder: order.id, limit: 1 }) });
  const add = useMutation({ mutationFn: () => expensesApi.create({ pharmacyOrderId: order.id }), onSettled: () => queryClient.invalidateQueries({ queryKey: ['expenses'] }) });
  const recorded = existing.data?.items[0];
  const amount = order.amountPaid ?? order.total;

  return (
    <Card title="Your expenses">
      {existing.isPending ? (
        <LoadingBlock />
      ) : existing.isError ? (
        <ErrorState error={existing.error} onRetry={existing.refetch} />
      ) : recorded ? (
        <p className="text-sm text-slate-700">
          In your expenses: <span className="font-medium">{formatNPR(recorded.amount)}</span> on {formatDate(`${recorded.date}T00:00:00Z`, { timeZone: 'UTC' })}.{' '}
          <Link className="text-brand-700 hover:underline" to="/patient/expenses">View expenses</Link>
        </p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            Keep track of this purchase. The amount is what the pharmacy recorded at hand-over ({formatNPR(amount)}); you can correct it afterwards.
          </p>
          {user?.emailVerified ? (
            <Button size="sm" variant="secondary" icon={ReceiptText} loading={add.isPending} onClick={() => add.mutate()}>Add to my expenses</Button>
          ) : (
            <p className="text-sm text-amber-800">Verify your email address to add expenses.</p>
          )}
          {add.isError && apiErrorCode(add.error) !== 'EXPENSE_EXISTS_FOR_ORDER' && <Alert tone="error">{apiErrorMessage(add.error)}</Alert>}
        </div>
      )}
    </Card>
  );
}

export default function PatientOrderDetailPage() {
  const { id } = useParams();
  const queryClient = useQueryClient();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const query = useQuery({ queryKey: ['my-order', id], queryFn: () => ordersApi.get(id) });
  const o = query.data;
  useDocumentTitle(o ? `Order ${o.referenceCode}` : 'Order');
  const onDone = (data) => {
    queryClient.setQueryData(['my-order', id], data);
    queryClient.invalidateQueries({ queryKey: ['my-orders'] });
  };
  const confirm = useMutation({ mutationFn: () => ordersApi.confirm(id), onSuccess: onDone });
  const cancel = useMutation({ mutationFn: () => ordersApi.cancel(id, reason ? { reason } : {}), onSuccess: (data) => { setCancelOpen(false); onDone(data); } });

  if (query.isPending) return <LoadingBlock />;
  if (query.isError) return <ErrorState error={query.error} onRetry={query.refetch} title="Order not found" />;
  const quoteExpired = o.status === 'quoted' && o.quoteExpiresAt && new Date(o.quoteExpiresAt) < new Date();

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Order ${o.referenceCode}`}
        description={`Sent ${formatDateTime(o.createdAt)} to ${o.pharmacy.name}`}
        actions={<OrderStatusBadge status={o.status} />}
      />
      {o.isDemoData && <Alert tone="warning">This order uses demonstration data.</Alert>}

      {o.status === 'requested' && <Alert tone="info" title={ORDER_STATUS.requested.label}>The pharmacy will check your request and send you a price. Requests without a reply expire after 3 days.</Alert>}
      {o.status === 'quoted' && !quoteExpired && (
        <Alert tone="info" title="Please review the price" action={<Button loading={confirm.isPending} onClick={() => confirm.mutate()}>Confirm order</Button>}>
          The pharmacy will prepare your medicines after you confirm. This quote expires {formatRelative(o.quoteExpiresAt)}.
        </Alert>
      )}
      {quoteExpired && <Alert tone="warning">This quote has expired. You can cancel the order and send a new request.</Alert>}
      {o.status === 'ready' && <Alert tone="success" title={o.fulfilment === 'delivery' ? 'On its way' : 'Ready to collect'}>{o.fulfilment === 'delivery' ? 'The pharmacy is delivering your order.' : 'Your medicines are ready at the pharmacy.'} Bring your original prescription if you have one. You pay at the pharmacy — this platform does not take payments.</Alert>}
      {o.status === 'dispensed' && <Alert tone="success" title="Completed">Handed over {formatDateTime(o.dispensedAt)}{o.dispensedByName ? ` by pharmacist ${o.dispensedByName}` : ''}{o.amountPaid != null ? ` · ${formatNPR(o.amountPaid)} recorded as paid` : ''}.</Alert>}
      {o.status === 'rejected' && <Alert tone="error" title="The pharmacy could not fulfil this order">{o.rejectReason}</Alert>}
      {o.status === 'cancelled' && <Alert tone="warning" title="Cancelled">{o.cancelReason ?? 'You cancelled this order.'}</Alert>}
      {o.status === 'expired' && <Alert tone="warning" title="Expired">This order expired without being confirmed.</Alert>}
      {(confirm.isError || cancel.isError) && <Alert tone="error">{apiErrorMessage(confirm.error ?? cancel.error)}</Alert>}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {o.lines.length > 0 && (
            <Card title="Price confirmed by the pharmacy" description={`The pharmacy’s quote for this order${o.quotedAt ? `, sent ${formatDateTime(o.quotedAt)}` : ''}. You pay at the pharmacy.`}>
              <QuoteTable order={o} />
              {o.pharmacyNote && <p className="mt-3 rounded-md bg-slate-50 p-3 text-sm"><span className="font-medium">Pharmacy note: </span>{o.pharmacyNote}</p>}
            </Card>
          )}
          <Card title="What you asked for">
            {o.prescription && (
              <p className="text-sm">
                Prescription <Link className="font-mono text-brand-700 hover:underline" to={`/patient/prescriptions/${o.prescription.id}`}>{o.prescription.referenceCode}</Link> (version {o.prescription.version}) shared with this pharmacy.
              </p>
            )}
            {o.requestedItems.length > 0 && (
              <ul className="mt-2 list-disc pl-5 text-sm">{o.requestedItems.map((r) => <li key={r.inventoryItemId}>{r.name} × {r.quantity}</li>)}</ul>
            )}
            {o.patientNote && <p className="mt-2 text-sm text-slate-700">Your note: {o.patientNote}</p>}
          </Card>
          <Card title="History">
            <ol className="space-y-1 text-sm">
              {o.history.map((h, i) => (
                <li key={i} className="flex justify-between gap-3"><span>{ORDER_STATUS[h.status]?.label ?? h.status}{h.note ? ` — ${h.note}` : ''}</span><span className="text-slate-500">{formatDateTime(h.at)}</span></li>
              ))}
            </ol>
          </Card>
        </div>
        <div className="space-y-6">
          <Card title="Pharmacy">
            <p className="font-medium">{o.pharmacy.name}</p>
            <p className="text-sm text-slate-600">{addressLine(o.pharmacy.address)}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {o.pharmacy.phone && <Button size="sm" variant="secondary" icon={Phone} href={`tel:${o.pharmacy.phone}`}>Call</Button>}
              {o.pharmacy.location && <Button size="sm" variant="secondary" icon={Navigation} href={directionsUrl(o.pharmacy.location)} target="_blank" rel="noopener noreferrer">Directions</Button>}
            </div>
            <p className="mt-3 text-sm text-slate-600">{o.fulfilment === 'delivery' ? `Delivery to: ${addressLine(o.deliveryAddress ?? {})}` : 'You will collect from the pharmacy.'}</p>
          </Card>
          {o.status === 'dispensed' && <OrderExpense order={o} />}
          {CANCELLABLE.includes(o.status) && <Button variant="secondary" className="w-full" onClick={() => setCancelOpen(true)}>Cancel order</Button>}
        </div>
      </div>

      <ConfirmDialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        onConfirm={() => cancel.mutate()}
        loading={cancel.isPending}
        title="Cancel this order?"
        confirmLabel="Cancel order"
        cancelLabel="Keep order"
      >
        <TextAreaField label="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
      </ConfirmDialog>
    </div>
  );
}
