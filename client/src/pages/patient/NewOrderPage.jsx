/**
 * Patient: send an order request to a verified pharmacy — attach one of your prescriptions
 * and/or choose medicines that do not need a prescription.
 */
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Minus, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { Alert, Badge, Button, Card, EmptyState, LoadingBlock, PageHeader, SelectField, TextAreaField, TextField } from '../../components/ui/index.js';
import { addressLine } from '../../components/care/DirectoryParts.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useDebounce } from '../../hooks/useDebounce.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { useMeta } from '../../hooks/useMeta.js';
import { apiErrorMessage, apiFieldErrors } from '../../services/api.js';
import { prescriptionsApi } from '../../services/care.js';
import { ordersApi, pharmaciesApi } from '../../services/pharmacy.js';
import { formatDate, formatNPR } from '../../utils/format.js';

function ChoosePharmacy({ onChoose }) {
  const [q, setQ] = useState('');
  const debounced = useDebounce(q);
  const query = useQuery({ queryKey: ['order-pharmacy-search', debounced], queryFn: () => pharmaciesApi.search({ q: debounced, limit: 10 }) });
  return (
    <Card title="1. Choose a pharmacy">
      <TextField label="Search verified pharmacies" value={q} onChange={(e) => setQ(e.target.value)} />
      {query.isPending && <LoadingBlock />}
      <ul className="mt-3 divide-y divide-slate-100">
        {query.data?.items.map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-3 py-2">
            <span className="text-sm"><span className="font-medium">{p.name}</span><span className="block text-slate-600">{addressLine(p.address)}</span></span>
            <Button size="sm" variant="secondary" onClick={() => onChoose(p.id)}>Choose</Button>
          </li>
        ))}
      </ul>
      {query.data && !query.data.items.length && <p className="mt-3 text-sm text-slate-600">No verified pharmacy matches.</p>}
    </Card>
  );
}

function ItemPicker({ pharmacyId, onAdd, chosenIds }) {
  const [q, setQ] = useState('');
  const debounced = useDebounce(q);
  const query = useQuery({ queryKey: ['order-otc-stock', pharmacyId, debounced], queryFn: () => pharmaciesApi.stock(pharmacyId, { q: debounced, otc: true, limit: 10 }), enabled: Boolean(debounced) });
  return (
    <div>
      <TextField label="Add a medicine that does not need a prescription" placeholder="Search this pharmacy's stock" value={q} onChange={(e) => setQ(e.target.value)} />
      {query.data && (
        <ul className="mt-2 divide-y divide-slate-100 rounded-md border border-slate-200">
          {query.data.items.length === 0 && <li className="p-3 text-sm text-slate-600">Nothing found. Prescription medicines are added from your prescription.</li>}
          {query.data.items.map((r) => (
            <li key={r.itemId} className="flex items-center justify-between gap-3 p-3 text-sm">
              <span>{r.medicineName}{r.brandName ? ` (${r.brandName})` : ''} · {r.price != null ? `${formatNPR(r.price)} / ${r.unit}` : 'price on request'}</span>
              <Button size="sm" variant="secondary" disabled={chosenIds.has(r.itemId)} onClick={() => { onAdd(r); setQ(''); }}>{chosenIds.has(r.itemId) ? 'Added' : 'Add'}</Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** An estimate from the prices the pharmacy lists. Only the pharmacy's quote is a confirmed price. */
function ListedEstimate({ items, withPrescription }) {
  const priced = items.filter((i) => i.price != null);
  const estimate = Math.round(priced.reduce((sum, i) => sum + i.price * i.quantity, 0) * 100) / 100;
  return (
    <p className="mt-3 text-sm text-slate-600">
      Estimate from the pharmacy’s listed prices: <span className="font-semibold text-slate-900">{formatNPR(estimate)}</span>
      {priced.length < items.length ? ' (some items have no listed price)' : ''}
      {withPrescription ? ', not counting your prescription' : ''}. This is not the final price — the pharmacy confirms the price in its quote.
    </p>
  );
}

export default function NewOrderPage() {
  useDocumentTitle('New pharmacy order');
  const navigate = useNavigate();
  const { user } = useAuth();
  const { data: meta } = useMeta();
  const [params, setParams] = useSearchParams();
  const pharmacyId = params.get('pharmacy');
  const [prescriptionId, setPrescriptionId] = useState(params.get('prescription') ?? '');
  const [items, setItems] = useState([]); // { itemId, name, unit, price, quantity }
  const [fulfilment, setFulfilment] = useState('pickup');
  const [address, setAddress] = useState({ line1: '', municipality: '', district: '' });
  const [contactPhone, setContactPhone] = useState(user?.phone ?? '');
  const [note, setNote] = useState('');

  const pharmacy = useQuery({ queryKey: ['pharmacy', pharmacyId], queryFn: () => pharmaciesApi.get(pharmacyId), enabled: Boolean(pharmacyId) });
  const prescriptions = useQuery({ queryKey: ['my-prescriptions', 'active-for-order'], queryFn: () => prescriptionsApi.mine({ status: 'active', limit: 50 }) });
  const usable = useMemo(() => (prescriptions.data?.items ?? []).filter((p) => p.status === 'active'), [prescriptions.data]);

  // Preselect an item passed from a medicine or pharmacy page.
  const preselect = params.get('item');
  const preselected = useQuery({ queryKey: ['order-preselect', pharmacyId, preselect], queryFn: () => pharmaciesApi.stock(pharmacyId, { otc: true, item: preselect, limit: 1 }), enabled: Boolean(pharmacyId && preselect) });
  const found = preselected.data?.items.find((r) => r.itemId === preselect);
  const [addedPreselect, setAddedPreselect] = useState(null);
  if (found && addedPreselect !== found.itemId) {
    // Adjusting state while rendering (not in an effect): React re-renders once, before painting.
    setAddedPreselect(found.itemId);
    setItems((list) => (list.some((i) => i.itemId === found.itemId) ? list : [...list, { itemId: found.itemId, name: `${found.medicineName}${found.brandName ? ` (${found.brandName})` : ''}`, unit: found.unit, price: found.price, quantity: 1 }]));
  }
  const preselectUnavailable = Boolean(preselect && preselected.isSuccess && !found);

  const create = useMutation({
    mutationFn: () =>
      ordersApi.create({
        pharmacyId,
        ...(prescriptionId ? { prescriptionId } : {}),
        items: items.map((i) => ({ inventoryItemId: i.itemId, quantity: i.quantity })),
        fulfilment,
        ...(fulfilment === 'delivery' ? { deliveryAddress: Object.fromEntries(Object.entries(address).filter(([, v]) => v)) } : {}),
        contactPhone,
        ...(note ? { note } : {}),
      }),
    onSuccess: (order) => navigate(`/patient/orders/${order.id}`, { replace: true }),
  });
  const fieldErrors = create.isError ? apiFieldErrors(create.error) : {};
  const districts = Object.values(meta?.provinces ?? {}).flat().sort();
  const chooseRx = (id) => setPrescriptionId((cur) => (cur === id ? '' : id));
  const setQty = (itemId, delta) => setItems((list) => list.map((i) => (i.itemId === itemId ? { ...i, quantity: Math.min(100, Math.max(1, i.quantity + delta)) } : i)));

  if (!pharmacyId) {
    return (
      <div className="space-y-6">
        <PageHeader title="New pharmacy order" description="Choose the pharmacy that should prepare your medicines." />
        <ChoosePharmacy onChoose={(id) => setParams((p) => { const next = new URLSearchParams(p); next.set('pharmacy', id); return next; })} />
      </div>
    );
  }
  if (pharmacy.isPending) return <LoadingBlock />;
  if (pharmacy.isError) return <Alert tone="error">{apiErrorMessage(pharmacy.error, 'This pharmacy is not available for orders.')}</Alert>;
  const ph = pharmacy.data;
  const canSubmit = (prescriptionId || items.length) && contactPhone && !ph.details?.licenseExpired;

  return (
    <div className="space-y-6">
      <PageHeader title={`Order from ${ph.name}`} description={addressLine(ph.address)} />
      {ph.isDemoData && <Alert tone="warning" title="Demonstration pharmacy">This pharmacy is sample data. No real medicines will be prepared.</Alert>}

      <Card title="Your prescription" description="Attach a prescription from a doctor on this platform if you need prescription medicines.">
        {prescriptions.isPending && <LoadingBlock />}
        {usable.length === 0 && prescriptions.data && <p className="text-sm text-slate-600">You have no current prescriptions. You can still order medicines that do not need one.</p>}
        <ul className="space-y-2">
          {usable.map((p) => (
            <li key={p.id}>
              <label className={`flex cursor-pointer gap-3 rounded-md border p-3 ${prescriptionId === p.id ? 'border-brand-500 bg-brand-50' : 'border-slate-200'}`}>
                <input type="checkbox" className="mt-1" checked={prescriptionId === p.id} onChange={() => chooseRx(p.id)} />
                <span className="text-sm">
                  <span className="font-medium">{p.items.map((i) => i.name).join(', ')}</span>
                  <span className="block text-slate-600">{p.doctor.displayName} · issued {formatDate(p.issuedAt)} · valid until {formatDate(p.validUntil)} · <span className="font-mono text-xs">{p.referenceCode}</span></span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        {prescriptionId && (
          <Alert tone="info" className="mt-3" title="This pharmacy will see the prescription">
            The pharmacy's staff can read the attached prescription to prepare your order. Each time they open it, it is recorded in your privacy log.
          </Alert>
        )}
      </Card>

      <Card title="Other medicines" description="Only medicines that do not need a prescription can be added here.">
        {preselectUnavailable && <Alert tone="warning" className="mb-3">The product you chose is no longer available to order online from this pharmacy. You can search its other stock below.</Alert>}
        <ItemPicker pharmacyId={ph.id} chosenIds={new Set(items.map((i) => i.itemId))} onAdd={(r) => setItems((list) => [...list, { itemId: r.itemId, name: `${r.medicineName}${r.brandName ? ` (${r.brandName})` : ''}`, unit: r.unit, price: r.price, quantity: 1 }])} />
        {items.length > 0 && (
          <ul className="mt-4 divide-y divide-slate-100 rounded-md border border-slate-200">
            {items.map((i) => (
              <li key={i.itemId} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                <span>{i.name}{i.price != null && <span className="text-slate-500"> · listed at {formatNPR(i.price)} / {i.unit}</span>}</span>
                <span className="flex items-center gap-2">
                  <Button size="sm" variant="ghost" aria-label={`Fewer ${i.name}`} icon={Minus} onClick={() => setQty(i.itemId, -1)} />
                  <span aria-live="polite" className="w-8 text-center">{i.quantity}</span>
                  <Button size="sm" variant="ghost" aria-label={`More ${i.name}`} icon={Plus} onClick={() => setQty(i.itemId, 1)} />
                  <Button size="sm" variant="ghost" aria-label={`Remove ${i.name}`} icon={Trash2} onClick={() => setItems((list) => list.filter((x) => x.itemId !== i.itemId))} />
                </span>
              </li>
            ))}
          </ul>
        )}
        {items.length > 0 && <ListedEstimate items={items} withPrescription={Boolean(prescriptionId)} />}
        {!items.length && !prescriptionId && <EmptyState title="Nothing added yet" description="Attach a prescription or add a medicine." />}
      </Card>

      <Card title="Collection and contact">
        <div className="space-y-4">
          <fieldset>
            <legend className="text-sm font-medium">How will you get your medicines?</legend>
            <div className="mt-2 flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2"><input type="radio" name="fulfilment" checked={fulfilment === 'pickup'} onChange={() => setFulfilment('pickup')} />Collect from the pharmacy</label>
              <label className={`flex items-center gap-2 ${ph.details?.homeDelivery ? '' : 'text-slate-400'}`}>
                <input type="radio" name="fulfilment" disabled={!ph.details?.homeDelivery} checked={fulfilment === 'delivery'} onChange={() => setFulfilment('delivery')} />Home delivery{!ph.details?.homeDelivery && ' (not offered)'}
              </label>
            </div>
          </fieldset>
          {fulfilment === 'delivery' && (
            <div className="grid gap-3 sm:grid-cols-3">
              <TextField label="Street / tole" required value={address.line1} onChange={(e) => setAddress({ ...address, line1: e.target.value })} error={fieldErrors.deliveryAddress} />
              <TextField label="Municipality" value={address.municipality} onChange={(e) => setAddress({ ...address, municipality: e.target.value })} />
              <SelectField label="District" required placeholder="Choose" options={districts} value={address.district} onChange={(e) => setAddress({ ...address, district: e.target.value })} />
            </div>
          )}
          <TextField label="Phone number the pharmacy can call" required value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} error={fieldErrors.contactPhone} />
          <TextAreaField label="Note for the pharmacy (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        </div>
      </Card>

      {create.isError && <Alert tone="error">{apiErrorMessage(create.error)}</Alert>}
      <div className="flex flex-wrap items-center gap-3">
        <Button loading={create.isPending} disabled={!canSubmit} onClick={() => create.mutate()}>Send order request</Button>
        <span className="flex items-center gap-1 text-sm text-slate-600"><ShieldAlert className="h-4 w-4" aria-hidden="true" />The pharmacy replies with a price. Nothing is prepared until you confirm.</span>
      </div>
      {ph.details?.licenseExpired && <Badge tone="amber">This pharmacy cannot take orders right now.</Badge>}
    </div>
  );
}
