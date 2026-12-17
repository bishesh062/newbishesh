import clsx from 'clsx';
import { BadgeCheck, FlaskConical } from 'lucide-react';
import { titleCase } from '../../utils/format.js';

const tones = {
  slate: 'bg-slate-100 text-slate-700 ring-slate-200',
  green: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200',
  red: 'bg-red-50 text-red-800 ring-red-200',
  blue: 'bg-sky-50 text-sky-800 ring-sky-200',
  brand: 'bg-brand-50 text-brand-800 ring-brand-200',
  purple: 'bg-violet-50 text-violet-800 ring-violet-200',
};

export function Badge({ tone = 'slate', children, className, icon: Icon }) {
  return (
    <span className={clsx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', tones[tone], className)}>
      {Icon && <Icon className="h-3.5 w-3.5" aria-hidden="true" />}
      {children}
    </span>
  );
}

const STATUS_TONES = {
  verified: 'green', active: 'green', confirmed: 'green', completed: 'green', taken: 'green', published: 'green', approved: 'green', in_stock: 'green', ready_for_pickup: 'green', dispensed: 'green',
  pending: 'amber', requested: 'amber', submitted: 'amber', invited: 'amber', quoted: 'amber', low_stock: 'amber', draft: 'slate', preparing: 'blue', skipped: 'slate', paused: 'slate', unverified: 'amber',
  rejected: 'red', suspended: 'red', cancelled: 'red', missed: 'red', revoked: 'red', expired: 'red', out_of_stock: 'red', no_show: 'red', failed: 'red', superseded: 'slate',
  emergency: 'red', urgent: 'amber', non_urgent: 'green',
};

export function StatusBadge({ status, label }) {
  if (!status) return null;
  return <Badge tone={STATUS_TONES[status] ?? 'slate'}>{label ?? titleCase(status)}</Badge>;
}

/** "Verified" by the platform team. Never shown for development seed data (its DemoBadge says so instead). */
export function VerifiedBadge({ demo = false }) {
  if (demo) return null;
  return <Badge tone="green" icon={BadgeCheck}>Verified</Badge>;
}

/** Marks development seed data so it is never mistaken for real, verified information. */
export function DemoBadge({ show = true }) {
  if (!show) return null;
  return (
    <Badge tone="purple" icon={FlaskConical} className="whitespace-nowrap">
      Demo data
    </Badge>
  );
}
