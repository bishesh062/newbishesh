/**
 * Pieces shared by the hospital, pharmacy and medicine pages.
 */
import { lazy, Suspense } from 'react';
import { Link } from 'react-router';
import { Building2, Clock, Globe, Mail, MapPin, Navigation, Phone, Pill, Truck } from 'lucide-react';
import { Badge, Button, DemoBadge, LoadingBlock, VerifiedBadge } from '../ui/index.js';
import { directionsUrl } from '../../services/emergency.js';
import { ORDER_STATUS, STOCK_LEVEL } from '../../services/pharmacy.js';
import { DAY_NAMES } from '../../services/doctors.js';
import { formatDistance, formatNPR, formatRelative } from '../../utils/format.js';

const MapView = lazy(() => import('../common/MapView.jsx'));

export function addressLine(address = {}) {
  return [address.line1, address.locality, address.ward && `Ward ${address.ward}`, address.municipality, address.district].filter(Boolean).join(', ');
}

export function OrderStatusBadge({ status }) {
  const s = ORDER_STATUS[status] ?? { label: status, tone: 'slate' };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function StockLevelBadge({ level }) {
  const s = STOCK_LEVEL[level] ?? { label: level, tone: 'slate' };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

/**
 * A price as the pharmacy lists it, with when it was set. It is not a confirmed price: that comes
 * only with the pharmacy's quote for an order.
 */
export function ListedPrice({ item }) {
  if (item.price == null) return <span className="text-slate-500">Ask the pharmacy</span>;
  return (
    <>
      <span className="font-medium">{formatNPR(item.price)}</span> <span className="text-slate-500">/ {item.unit}</span>
      {item.priceUpdatedAt && <p className="text-xs text-slate-500">Price set {formatRelative(item.priceUpdatedAt)}</p>}
    </>
  );
}

/** List card for a hospital or pharmacy in the directory. */
export function OrganizationCard({ org }) {
  const Icon = org.type === 'pharmacy' ? Pill : Building2;
  return (
    <Link to={`/${org.type === 'pharmacy' ? 'pharmacies' : 'hospitals'}/${org.id}`} className="block rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-brand-300 hover:shadow">
      <div className="flex gap-4">
        {org.logoUrl ? (
          <img src={org.logoUrl} alt="" className="h-14 w-14 shrink-0 rounded-lg object-cover" />
        ) : (
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700"><Icon className="h-7 w-7" aria-hidden="true" /></span>
        )}
        <div className="min-w-0">
          <p className="font-semibold text-slate-900">{org.name}</p>
          <p className="text-sm text-slate-600">{addressLine(org.address) || 'Address not listed'}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <VerifiedBadge demo={org.isDemoData} />
            {org.is24x7 && <Badge tone="blue" icon={Clock}>Open 24 hours</Badge>}
            {org.details?.emergency?.available && <Badge tone="red">Emergency service</Badge>}
            {org.details?.homeDelivery && <Badge tone="brand" icon={Truck}>Home delivery</Badge>}
            <DemoBadge show={org.isDemoData} />
          </div>
          {org.distanceMeters != null && <p className="mt-1 text-xs text-slate-500">{formatDistance(org.distanceMeters)} away (straight line)</p>}
        </div>
      </div>
    </Link>
  );
}

export function ContactLines({ contact = {} }) {
  const rows = [
    contact.phone && { icon: Phone, node: <a className="text-brand-700 underline-offset-2 hover:underline" href={`tel:${contact.phone}`}>{contact.phone}</a> },
    contact.emergencyPhone && { icon: Phone, node: <span>Emergency: <a className="font-semibold text-red-700 underline-offset-2 hover:underline" href={`tel:${contact.emergencyPhone}`}>{contact.emergencyPhone}</a></span> },
    contact.email && { icon: Mail, node: <a className="text-brand-700 underline-offset-2 hover:underline" href={`mailto:${contact.email}`}>{contact.email}</a> },
    contact.website && { icon: Globe, node: <a className="text-brand-700 underline-offset-2 hover:underline" href={contact.website} target="_blank" rel="noopener noreferrer">{contact.website.replace(/^https?:\/\//, '')}</a> },
  ].filter(Boolean);
  if (!rows.length) return <p className="text-sm text-slate-500">No contact details listed.</p>;
  return (
    <ul className="space-y-1.5 text-sm">
      {rows.map(({ icon: Icon, node }, i) => (
        <li key={i} className="flex items-center gap-2"><Icon className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />{node}</li>
      ))}
    </ul>
  );
}

export function OpeningHours({ is24x7, hours = [] }) {
  if (is24x7) return <p className="text-sm font-medium">Open 24 hours, every day</p>;
  if (!hours.length) return <p className="text-sm text-slate-500">Opening hours not listed — call before visiting.</p>;
  const byDay = new Map(hours.map((h) => [h.dayOfWeek, h]));
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-sm">
      {DAY_NAMES.map((day, i) => {
        const h = byDay.get(i);
        return (
          <div key={day} className="contents">
            <dt className="text-slate-600">{day}</dt>
            <dd>{!h ? 'Not listed' : h.closed ? 'Closed' : `${h.open ?? '?'} – ${h.close ?? '?'}`}</dd>
          </div>
        );
      })}
    </dl>
  );
}

/** Address, map and a directions link (opens the user's own maps app; no API key needed). */
export function LocationBlock({ name, address, location }) {
  return (
    <div className="space-y-3">
      <p className="flex items-start gap-2 text-sm"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />{addressLine(address) || 'Address not listed'}</p>
      {location ? (
        <>
          <Suspense fallback={<LoadingBlock label="Loading map…" />}>
            <MapView center={location} zoom={15} markers={[{ id: 'here', ...location, label: name, tone: 'brand' }]} className="h-56 overflow-hidden rounded-lg" ariaLabel={`Map showing ${name}`} />
          </Suspense>
          <Button href={directionsUrl(location)} target="_blank" rel="noopener noreferrer" size="sm" variant="secondary" icon={Navigation}>Directions</Button>
        </>
      ) : (
        <p className="text-sm text-slate-500">No map location has been added for this place.</p>
      )}
    </div>
  );
}

/** Map of directory results (only entries that have a location). */
export function ResultsMap({ items, position, label }) {
  const located = items.filter((o) => o.location);
  if (!located.length && !position) return null;
  return (
    <Suspense fallback={<LoadingBlock label="Loading map…" />}>
      <MapView
        center={position ?? located[0]?.location}
        zoom={position ? 13 : 12}
        className="h-72 overflow-hidden rounded-lg border border-slate-200"
        ariaLabel={label}
        markers={[
          ...(position ? [{ id: 'me', ...position, label: 'You', tone: 'blue' }] : []),
          ...located.map((o) => ({ id: o.id, ...o.location, label: o.name, tone: o.type === 'pharmacy' ? 'purple' : 'brand' })),
        ]}
      />
    </Suspense>
  );
}
