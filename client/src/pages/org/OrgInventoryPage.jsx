/**
 * Pharmacy inventory. Quantities change only through recorded stock movements (restock,
 * damaged, expired, adjustment...), so every change has a person, a time and a reason.
 */
import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Boxes, CalendarClock, History, PackageX, Plus } from 'lucide-react';
import { Alert, Badge, Button, Card, CheckboxField, DataTable, DemoBadge, EmptyState, ErrorState, LoadingBlock, Modal, PageHeader, Pagination, SelectField, StatCard, Tabs, TextAreaField, TextField } from '../../components/ui/index.js';
import { StockLevelBadge } from '../../components/care/DirectoryParts.jsx';
import { useDebounce } from '../../hooks/useDebounce.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { apiErrorMessage, apiFieldErrors } from '../../services/api.js';
import { MEDICINE_FORMS, MOVEMENT_LABELS, STOCK_UNITS, inventoryApi, medicinesApi } from '../../services/pharmacy.js';
import { formatDate, formatDateTime, formatNPR, formatRelative, titleCase } from '../../utils/format.js';
import { useOrganization } from './useOrganization.js';

const FILTERS = [
  { key: 'active', label: 'Active' },
  { key: 'low', label: 'Low stock' },
  { key: 'out', label: 'Out of stock' },
  { key: 'expiring', label: 'Expiring soon' },
  { key: 'expired', label: 'Expired stock' },
  { key: 'inactive', label: 'Hidden' },
  { key: 'all', label: 'All' },
];

const EMPTY_ITEM = { brandName: '', unit: 'tablet', packSize: '', price: '', quantity: '0', lowStockThreshold: '10', batchNumber: '', expiresOn: '' };
const numberOrUndefined = (v) => (v === '' || v == null ? undefined : Number(v));

function useInvalidateInventory(orgId) {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: ['inventory', orgId] });
    queryClient.invalidateQueries({ queryKey: ['inventory-summary', orgId] });
  };
}

function MedicinePicker({ value, onChange }) {
  const [q, setQ] = useState('');
  const debounced = useDebounce(q);
  const query = useQuery({ queryKey: ['medicine-picker', debounced], queryFn: () => medicinesApi.search({ q: debounced, limit: 8 }), enabled: debounced.length >= 2 });
  if (value) {
    return (
      <div className="flex items-center justify-between rounded-md border border-brand-300 bg-brand-50 p-3 text-sm">
        <span><span className="font-medium">{value.name}</span>{value.requiresPrescription && <Badge tone="amber" className="ml-2">Prescription</Badge>}{value.controlled && <Badge tone="red" className="ml-2">Controlled</Badge>}</span>
        <Button size="sm" variant="ghost" onClick={() => onChange(null)}>Change</Button>
      </div>
    );
  }
  return (
    <div>
      <TextField label="Medicine" required placeholder="Type at least 2 letters of the generic or brand name" value={q} onChange={(e) => setQ(e.target.value)} />
      {query.data && (
        <ul className="mt-1 max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200">
          {query.data.items.length === 0 && <li className="p-3 text-sm text-slate-600">Not in the database. Use “Suggest a missing medicine”.</li>}
          {query.data.items.map((m) => (
            <li key={m.id}>
              <button type="button" className="w-full p-3 text-left text-sm hover:bg-slate-50" onClick={() => onChange(m)}>
                <span className="font-medium">{m.name}</span>
                {m.brandNames.length > 0 && <span className="text-slate-600"> · {m.brandNames.join(', ')}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AddItemModal({ orgId, open, onClose }) {
  const invalidate = useInvalidateInventory(orgId);
  const [medicine, setMedicine] = useState(null);
  const [form, setForm] = useState(EMPTY_ITEM);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const create = useMutation({
    mutationFn: () =>
      inventoryApi.create(orgId, {
        medicineId: medicine.id,
        unit: form.unit,
        quantity: Number(form.quantity || 0),
        lowStockThreshold: Number(form.lowStockThreshold || 0),
        ...(form.brandName ? { brandName: form.brandName } : {}),
        ...(form.packSize ? { packSize: form.packSize } : {}),
        ...(form.price !== '' ? { price: Number(form.price) } : {}),
        ...(form.batchNumber ? { batchNumber: form.batchNumber } : {}),
        ...(form.expiresOn ? { expiresOn: form.expiresOn } : {}),
      }),
    onSuccess: () => {
      invalidate();
      setMedicine(null);
      setForm(EMPTY_ITEM);
      onClose();
    },
  });
  const errors = create.isError ? apiFieldErrors(create.error) : {};
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Add a product"
      description="Choose the medicine from the database, then the brand and unit you sell."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={create.isPending} disabled={!medicine} onClick={() => create.mutate()}>Add product</Button></>}
    >
      <div className="space-y-4">
        {create.isError && !Object.keys(errors).length && <Alert tone="error">{apiErrorMessage(create.error)}</Alert>}
        <MedicinePicker value={medicine} onChange={setMedicine} />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Brand name" value={form.brandName} onChange={set('brandName')} error={errors.brandName} />
          <TextField label="Pack size" placeholder="e.g. 10 tablets per strip" value={form.packSize} onChange={set('packSize')} />
          <SelectField label="Sold per" options={STOCK_UNITS.map((u) => ({ value: u, label: titleCase(u) }))} value={form.unit} onChange={set('unit')} />
          <TextField label="Price per unit (Rs.)" type="number" min="0" step="0.01" hint="Leave empty for “ask the pharmacy”" value={form.price} onChange={set('price')} error={errors.price} />
          <TextField label="Opening stock (units)" type="number" min="0" step="1" value={form.quantity} onChange={set('quantity')} error={errors.quantity} />
          <TextField label="Warn when stock is at or below" type="number" min="0" step="1" value={form.lowStockThreshold} onChange={set('lowStockThreshold')} />
          <TextField label="Batch number" value={form.batchNumber} onChange={set('batchNumber')} />
          <TextField label="Expiry date" type="date" value={form.expiresOn} onChange={set('expiresOn')} error={errors.expiresOn} />
        </div>
      </div>
    </Modal>
  );
}

function AdjustStockModal({ orgId, item, onClose }) {
  const invalidate = useInvalidateInventory(orgId);
  const [type, setType] = useState('restock');
  const [direction, setDirection] = useState('add');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [batchNumber, setBatchNumber] = useState('');
  const [expiresOn, setExpiresOn] = useState('');
  const sign = type === 'restock' || type === 'returned' ? 1 : type === 'adjustment' ? (direction === 'add' ? 1 : -1) : -1;
  const adjust = useMutation({
    mutationFn: () =>
      inventoryApi.adjust(orgId, item.id, {
        type,
        change: sign * Number(amount),
        ...(reason ? { reason } : {}),
        ...(type === 'restock' && batchNumber ? { batchNumber } : {}),
        ...(type === 'restock' && expiresOn ? { expiresOn } : {}),
      }),
    onSuccess: () => {
      invalidate();
      onClose();
    },
  });
  const errors = adjust.isError ? apiFieldErrors(adjust.error) : {};
  const valid = Number(amount) > 0 && Number.isInteger(Number(amount)) && (type !== 'adjustment' || reason);
  return (
    <Modal
      open
      onClose={onClose}
      title={`Update stock: ${item.medicineName}`}
      description={`Currently ${item.quantity} ${item.unit}(s) in stock.`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={adjust.isPending} disabled={!valid} onClick={() => adjust.mutate()}>Save</Button></>}
    >
      <div className="space-y-3">
        {adjust.isError && <Alert tone="error">{apiErrorMessage(adjust.error)}</Alert>}
        <SelectField
          label="What happened?"
          value={type}
          onChange={(e) => setType(e.target.value)}
          options={[
            { value: 'restock', label: 'New stock received' },
            { value: 'returned', label: 'Returned by a customer' },
            { value: 'damaged', label: 'Damaged or lost' },
            { value: 'expired', label: 'Expired — removed from sale' },
            { value: 'adjustment', label: 'Correction after a stock count' },
          ]}
        />
        {type === 'adjustment' && (
          <SelectField label="Direction" value={direction} onChange={(e) => setDirection(e.target.value)} options={[{ value: 'add', label: 'Add units' }, { value: 'remove', label: 'Remove units' }]} />
        )}
        <TextField label={`Number of ${item.unit}s`} type="number" min="1" step="1" required value={amount} onChange={(e) => setAmount(e.target.value)} error={errors.change} />
        <TextAreaField label={type === 'adjustment' ? 'Reason (required)' : 'Reason (optional)'} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} error={errors.reason} />
        {type === 'restock' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label="Batch number" value={batchNumber} onChange={(e) => setBatchNumber(e.target.value)} />
            <TextField label="Expiry date of this batch" type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} error={errors.expiresOn} />
          </div>
        )}
      </div>
    </Modal>
  );
}

function EditItemModal({ orgId, item, onClose }) {
  const invalidate = useInvalidateInventory(orgId);
  const [form, setForm] = useState({
    brandName: item.brandName ?? '',
    packSize: item.packSize ?? '',
    price: item.price ?? '',
    lowStockThreshold: String(item.lowStockThreshold),
    batchNumber: item.batchNumber ?? '',
    expiresOn: item.expiresOn ? String(item.expiresOn).slice(0, 10) : '',
    active: item.active,
  });
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const save = useMutation({
    mutationFn: () =>
      inventoryApi.update(orgId, item.id, {
        brandName: form.brandName,
        packSize: form.packSize,
        price: form.price === '' ? null : Number(form.price),
        lowStockThreshold: numberOrUndefined(form.lowStockThreshold) ?? 0,
        batchNumber: form.batchNumber,
        expiresOn: form.expiresOn || null,
        active: form.active,
      }),
    onSuccess: () => {
      invalidate();
      onClose();
    },
  });
  const errors = save.isError ? apiFieldErrors(save.error) : {};
  return (
    <Modal open onClose={onClose} title={`Edit ${item.medicineName}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Save changes</Button></>}>
      <div className="space-y-3">
        {save.isError && <Alert tone="error">{apiErrorMessage(save.error)}</Alert>}
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Brand name" value={form.brandName} onChange={set('brandName')} error={errors.brandName} />
          <TextField label="Pack size" value={form.packSize} onChange={set('packSize')} />
          <TextField label={`Price per ${item.unit} (Rs.)`} type="number" min="0" step="0.01" hint="Empty = ask the pharmacy" value={form.price} onChange={set('price')} error={errors.price} />
          <TextField label="Low-stock warning at" type="number" min="0" step="1" value={form.lowStockThreshold} onChange={set('lowStockThreshold')} />
          <TextField label="Batch number" value={form.batchNumber} onChange={set('batchNumber')} />
          <TextField label="Earliest expiry date in stock" type="date" value={form.expiresOn} onChange={set('expiresOn')} />
        </div>
        <CheckboxField label="Show this product to the public and allow orders" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
        <p className="text-xs text-slate-500">To change the quantity, use “Update stock” so the change is recorded.</p>
      </div>
    </Modal>
  );
}

function HistoryModal({ orgId, item, onClose }) {
  const [page, setPage] = useState(1);
  const query = useQuery({ queryKey: ['inventory-movements', orgId, item.id, page], queryFn: () => inventoryApi.movements(orgId, item.id, { page }) });
  return (
    <Modal open onClose={onClose} size="lg" title={`Stock history: ${item.medicineName}`}>
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data && (
        <DataTable
          caption="Stock movements"
          rows={query.data.items}
          columns={[
            { key: 'when', header: 'When', render: (m) => formatDateTime(m.createdAt) },
            { key: 'type', header: 'Change', render: (m) => <span className={m.change < 0 ? 'text-red-700' : 'text-emerald-700'}>{MOVEMENT_LABELS[m.type] ?? m.type} {m.change > 0 ? `+${m.change}` : m.change}</span> },
            { key: 'after', header: 'Stock after', render: (m) => m.quantityAfter },
            { key: 'who', header: 'By', render: (m) => m.actor?.name ?? '—' },
            { key: 'why', header: 'Reason', render: (m) => m.reason ?? '' },
          ]}
        />
      )}
      <Pagination meta={query.data?.meta} onPageChange={setPage} />
    </Modal>
  );
}

function SuggestMedicineModal({ orgId, open, onClose }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ genericName: '', strength: '', form: 'tablet', brandName: '', note: '' });
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const suggest = useMutation({
    mutationFn: () => inventoryApi.suggest(orgId, Object.fromEntries(Object.entries(form).filter(([, v]) => v))),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['medicine-suggestions', orgId] });
      onClose();
    },
  });
  return (
    <Modal open={open} onClose={onClose} title="Suggest a missing medicine" description="Our team checks every suggestion against a reliable source before adding it to the database." footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={suggest.isPending} disabled={!form.genericName} onClick={() => suggest.mutate()}>Send suggestion</Button></>}>
      <div className="space-y-3">
        {suggest.isError && <Alert tone="error">{apiErrorMessage(suggest.error)}</Alert>}
        <TextField label="Generic name" required value={form.genericName} onChange={set('genericName')} />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Strength" placeholder="e.g. 500 mg" value={form.strength} onChange={set('strength')} />
          <SelectField label="Form" options={MEDICINE_FORMS.map((f) => ({ value: f, label: titleCase(f) }))} value={form.form} onChange={set('form')} />
        </div>
        <TextField label="Brand name you stock" value={form.brandName} onChange={set('brandName')} />
        <TextAreaField label="Note for the reviewer" value={form.note} onChange={set('note')} maxLength={500} />
      </div>
    </Modal>
  );
}

function Suggestions({ orgId }) {
  const query = useQuery({ queryKey: ['medicine-suggestions', orgId], queryFn: () => inventoryApi.suggestions(orgId) });
  if (!query.data?.length) return null;
  return (
    <Card title="Your medicine suggestions">
      <ul className="divide-y divide-slate-100 text-sm">
        {query.data.map((m) => (
          <li key={m.id} className="flex items-center justify-between py-2">
            <span>{m.name}</span>
            <Badge tone={m.status === 'published' ? 'green' : m.status === 'archived' ? 'slate' : 'amber'}>{m.status === 'published' ? 'Added — you can stock it' : m.status === 'archived' ? 'Not added' : 'Waiting for review'}</Badge>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export default function OrgInventoryPage() {
  useDocumentTitle('Inventory');
  const { orgId, can } = useOrganization();
  const canManage = can('pharmacy.inventory.manage');
  const [filter, setFilter] = useState('active');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState(null); // { kind, item? }
  const debounced = useDebounce(q);
  const summary = useQuery({ queryKey: ['inventory-summary', orgId], queryFn: () => inventoryApi.summary(orgId) });
  const query = useQuery({
    queryKey: ['inventory', orgId, filter, debounced, page],
    queryFn: () => inventoryApi.list(orgId, { filter, q: debounced, page }),
    placeholderData: keepPreviousData,
  });
  const s = summary.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory"
        description="Products you stock, with prices and quantities. The public sees only “in stock / limited stock”, your price and when you last updated it."
        actions={canManage && (<><Button variant="secondary" onClick={() => setModal({ kind: 'suggest' })}>Suggest a missing medicine</Button><Button icon={Plus} onClick={() => setModal({ kind: 'add' })}>Add product</Button></>)}
      />
      {s && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Active products" value={s.active} icon={Boxes} />
          <StatCard label="Low stock" value={s.low} icon={AlertTriangle} tone={s.low ? 'amber' : 'slate'} />
          <StatCard label="Out of stock" value={s.outOfStock} icon={PackageX} tone={s.outOfStock ? 'red' : 'slate'} />
          <StatCard label="Expiring in 60 days" value={s.expiringSoon} hint={s.expired ? `${s.expired} with expired stock on hand — record its removal` : undefined} icon={CalendarClock} tone={s.expired ? 'red' : s.expiringSoon ? 'amber' : 'slate'} />
        </div>
      )}
      {s?.unpriced > 0 && <Alert tone="info">{s.unpriced} active product{s.unpriced === 1 ? ' has' : 's have'} no price. You must set a price before you can quote it in an order.</Alert>}

      <Tabs tabs={FILTERS} value={filter} onChange={(f) => { setFilter(f); setPage(1); }} label="Inventory filters" />
      <TextField label="Search by medicine, brand or batch" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="max-w-md" />
      {query.isPending && <LoadingBlock />}
      {query.isError && <ErrorState error={query.error} onRetry={query.refetch} />}
      {query.data && (
        <DataTable
          caption="Inventory"
          rows={query.data.items}
          empty={<EmptyState icon={Boxes} title="No products here" description={filter === 'active' ? 'Add the products you sell so patients can find them.' : 'Nothing matches this filter.'} />}
          columns={[
            {
              key: 'name',
              header: 'Product',
              render: (i) => (
                <>
                  <p className="font-medium">{i.medicineName}</p>
                  <p className="text-xs text-slate-600">{[i.brandName, i.packSize].filter(Boolean).join(' · ') || 'Generic'}</p>
                  <div className="mt-1 flex flex-wrap gap-1">{i.requiresPrescription && <Badge tone="amber">Prescription</Badge>}{i.controlled && <Badge tone="red">Controlled</Badge>}{i.medicineStatus !== 'published' && <Badge tone="slate">Removed from database</Badge>}<DemoBadge show={i.isDemoData} /></div>
                </>
              ),
            },
            { key: 'price', header: 'Price', render: (i) => (i.price != null ? `${formatNPR(i.price)} / ${i.unit}` : <span className="text-amber-700">No price</span>) },
            { key: 'qty', header: 'In stock', render: (i) => (<><span className="font-medium">{i.quantity}</span> <span className="text-xs text-slate-500">{i.unit}(s)</span><div className="mt-1"><StockLevelBadge level={i.stockLevel} /></div></>) },
            { key: 'expiry', header: 'Expiry', render: (i) => (i.expiresOn ? <span className={i.stockLevel === 'expired' ? 'font-medium text-red-700' : i.expiringSoon ? 'text-amber-700' : ''}>{formatDate(i.expiresOn)}{i.batchNumber ? <span className="block text-xs text-slate-500">Batch {i.batchNumber}</span> : null}</span> : '—') },
            { key: 'updated', header: 'Updated', render: (i) => <span className="text-xs text-slate-600">{formatRelative(i.lastStockUpdateAt ?? i.updatedAt)}</span> },
            {
              key: 'actions',
              header: <span className="sr-only">Actions</span>,
              render: (i) => (
                <div className="flex flex-wrap gap-1.5">
                  {canManage && <Button size="sm" variant="secondary" onClick={() => setModal({ kind: 'adjust', item: i })}>Update stock</Button>}
                  {canManage && <Button size="sm" variant="ghost" onClick={() => setModal({ kind: 'edit', item: i })}>Edit</Button>}
                  <Button size="sm" variant="ghost" icon={History} aria-label={`Stock history for ${i.medicineName}`} onClick={() => setModal({ kind: 'history', item: i })} />
                </div>
              ),
            },
          ]}
        />
      )}
      <Pagination meta={query.data?.meta} onPageChange={setPage} />
      <Suggestions orgId={orgId} />

      <AddItemModal orgId={orgId} open={modal?.kind === 'add'} onClose={() => setModal(null)} />
      <SuggestMedicineModal orgId={orgId} open={modal?.kind === 'suggest'} onClose={() => setModal(null)} />
      {modal?.kind === 'adjust' && <AdjustStockModal orgId={orgId} item={modal.item} onClose={() => setModal(null)} />}
      {modal?.kind === 'edit' && <EditItemModal orgId={orgId} item={modal.item} onClose={() => setModal(null)} />}
      {modal?.kind === 'history' && <HistoryModal orgId={orgId} item={modal.item} onClose={() => setModal(null)} />}
    </div>
  );
}
