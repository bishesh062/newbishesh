/**
 * Nearby hospital finder (public, no login; used on the emergency page).
 *
 * Location: "Use my location" (the browser asks permission only when it is pressed), a place
 * search (on submit: the public OpenStreetMap search service does not allow search-as-you-type),
 * or a tap on the map.
 *
 * Results: hospitals verified by our team plus hospitals from the map provider, nearest first by
 * straight-line distance, with driving times from the routing service when it answers. Nothing
 * here claims that a hospital has beds, staff or an open emergency department.
 */
import { lazy, Suspense, useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, Globe, Hospital, LocateFixed, Map as MapIcon, MapPin, Navigation, Phone, Route as RouteIcon, Search } from 'lucide-react';
import { Alert, Badge, Button, CheckboxField, DemoBadge, LoadingBlock, SelectField, TextField } from '../ui/index.js';
import { useMeta } from '../../hooks/useMeta.js';
import { apiErrorCode, apiErrorMessage } from '../../services/api.js';
import { directionsUrl as googleMapsUrl } from '../../services/emergency.js';
import { formatDuration, mapsApi, PIN } from '../../services/maps.js';
import { formatDate, formatDistance } from '../../utils/format.js';

const MapView = lazy(() => import('../common/MapView.jsx'));

const RADII = [5, 10, 25, 50].map((km) => ({ value: String(km), label: `${km} km` }));
const MAX_TIMED = 10;

const EMERGENCY = {
  available: { tone: 'green', text: 'Emergency department listed by the hospital' },
  not_listed: { tone: 'slate', text: 'Emergency service not listed' },
  listed: { tone: 'amber', text: 'Emergency department on the map (not verified)' },
  listed_none: { tone: 'slate', text: 'Mapped as having no emergency department' },
  unknown: { tone: 'slate', text: 'Emergency service unknown' },
};

const PROVIDER_STATUS = {
  unavailable: (p) => `Hospitals from ${p.label} could not be loaded just now. Only hospitals verified by our team are shown. Try again in a moment.`,
  disabled: () => 'Map search is not set up on this server, so only hospitals verified by our team are shown.',
  out_of_area: () => 'Map search covers Nepal only. Only hospitals verified by our team are shown.',
};

function useDeviceLocation(onFound) {
  const [error, setError] = useState('');
  const [locating, setLocating] = useState(false);
  const locate = () => {
    setError('');
    if (!navigator.geolocation) {
      setError('Your browser cannot share your location. Search for a place or tap the map instead.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        onFound({ lat: pos.coords.latitude, lng: pos.coords.longitude, label: 'Your current location' });
      },
      (err) => {
        setLocating(false);
        setError(err.code === 1 ? 'Location permission was denied. Search for a place or tap the map instead.' : 'Could not get your location. Search for a place or tap the map instead.');
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  };
  return { locate, locating, error };
}

function PlaceSearch({ onPick }) {
  const [text, setText] = useState('');
  const [submitted, setSubmitted] = useState('');
  const query = useQuery({ queryKey: ['geocode', submitted], queryFn: () => mapsApi.geocode(submitted), enabled: submitted.length >= 3, staleTime: 60 * 60_000, retry: false });
  const tooShort = text.trim().length > 0 && text.trim().length < 3;
  const attribution = query.data?.meta?.provider?.attribution;

  return (
    <div>
      <form
        role="search"
        aria-label="Search for a place"
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim().length >= 3) setSubmitted(text.trim());
        }}
      >
        <TextField label="Or search for a place" placeholder="Town, street, landmark or hospital" value={text} onChange={(e) => setText(e.target.value)} error={tooShort ? 'Type at least 3 characters' : undefined} className="flex-1" />
        <Button type="submit" variant="secondary" icon={Search} loading={query.isFetching}>Search</Button>
      </form>
      {query.isError && (
        <Alert tone="warning" className="mt-2">
          {apiErrorCode(query.error) === 'MAPS_DISABLED' ? 'Place search is not available on this server. Tap the map to choose a location.' : `${apiErrorMessage(query.error)} You can also tap the map to choose a location.`}
        </Alert>
      )}
      {query.data && (
        query.data.items.length === 0 ? (
          <p className="mt-2 text-sm text-slate-600">No places found for “{submitted}”. Try another name, or tap the map.</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100 rounded-md border border-slate-200 bg-white" aria-label="Places found">
            {query.data.items.map((r, i) => (
              <li key={`${r.lat},${r.lng},${i}`}>
                <button type="button" className="flex w-full items-start gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50" onClick={() => { onPick({ lat: r.lat, lng: r.lng, label: r.label }); setSubmitted(''); }}>
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                  {r.label}
                </button>
              </li>
            ))}
          </ul>
        )
      )}
      {attribution && <p className="mt-1 text-xs text-slate-500">Search by {attribution.url ? <a className="underline" href={attribution.url} target="_blank" rel="noopener noreferrer">{attribution.text}</a> : attribution.text}</p>}
    </div>
  );
}

function SourceLine({ h }) {
  if (h.source === 'platform') {
    return (
      <>
        Verified by our team{h.verifiedAt ? ` on ${formatDate(h.verifiedAt)}` : ''}.{' '}
        {h.emergency.status === 'available' && `Emergency details are from the hospital${h.emergency.lastConfirmedAt ? `, last confirmed ${formatDate(h.emergency.lastConfirmedAt)}` : ''}.`}
      </>
    );
  }
  const where = h.source === 'osm' ? 'OpenStreetMap' : 'Google Maps';
  return (
    <>
      From {where}, not verified by our team{h.lastEditedAt ? ` · last edited ${formatDate(h.lastEditedAt)}` : ''}.{' '}
      {h.sourceUrl && <a className="underline" href={h.sourceUrl} target="_blank" rel="noopener noreferrer">View on {where}</a>}
    </>
  );
}

function HospitalItem({ h, providerName, travel, canRoute, routeShown, onToggleRoute }) {
  const em = EMERGENCY[h.emergency.status] ?? EMERGENCY.unknown;
  return (
    <li className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-semibold text-slate-900"><Hospital className="h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />{h.name}</p>
          {h.localName && <p lang="ne" className="text-sm text-slate-600">{h.localName}</p>}
          <p className="text-sm text-slate-700">
            {formatDistance(h.distanceMeters)} away in a straight line
            {travel && <> · <span className="font-medium">about {formatDuration(travel.durationSeconds)} by car</span>{travel.distanceMeters != null ? ` (${formatDistance(travel.distanceMeters)} by road)` : ''}</>}
          </p>
          {h.address && <p className="text-sm text-slate-600">{h.address}</p>}
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {h.verified && h.isDemoData ? null : h.verified ? <Badge tone="green" icon={BadgeCheck}>Verified hospital</Badge> : <Badge tone="slate">{h.source === 'osm' ? 'OpenStreetMap' : 'Google Maps'}</Badge>}
            <Badge tone={em.tone}>{em.text}{h.emergency.status === 'available' && h.emergency.is24x7 ? ' · 24 hours' : ''}</Badge>
            {h.temporarilyClosed && <Badge tone="amber">Temporarily closed, according to Google</Badge>}
            <DemoBadge show={h.isDemoData} />
          </div>
          {h.emergency.notes && <p className="mt-1 text-sm text-slate-600">{h.emergency.notes}</p>}
          <p className="mt-1.5 text-xs text-slate-500"><SourceLine h={h} /></p>
        </div>
        <div className="flex shrink-0 flex-col gap-2">
          {h.phone && <Button href={`tel:${h.phone}`} size="sm" variant="danger" icon={Phone} aria-label={`Call ${h.name}`}>Call</Button>}
          <Button href={h.directionsUrl} target="_blank" rel="noopener noreferrer" size="sm" variant="secondary" icon={Navigation} aria-label={`Directions to ${h.name}`}>Directions</Button>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {canRoute && (
          <button type="button" className="inline-flex items-center gap-1 text-brand-700 hover:underline" aria-pressed={routeShown} onClick={onToggleRoute}>
            <RouteIcon className="h-4 w-4" aria-hidden="true" />{routeShown ? 'Hide route' : 'Show route on the map'}
          </button>
        )}
        {providerName !== 'google' && (
          <a className="inline-flex items-center gap-1 text-brand-700 hover:underline" href={googleMapsUrl(h.location)} target="_blank" rel="noopener noreferrer">
            <MapIcon className="h-4 w-4" aria-hidden="true" />Open in Google Maps
          </a>
        )}
        {h.website && (
          <a className="inline-flex items-center gap-1 text-brand-700 hover:underline" href={h.website} target="_blank" rel="noopener noreferrer">
            <Globe className="h-4 w-4" aria-hidden="true" />Website
          </a>
        )}
        {h.organizationId && <Link className="text-brand-700 hover:underline" to={`/hospitals/${h.organizationId}`}>Hospital profile</Link>}
      </div>
    </li>
  );
}

export function NearbyHospitals() {
  const [origin, setOrigin] = useState(null); // { lat, lng, label }
  const [radiusKm, setRadiusKm] = useState('25');
  const [emergencyOnly, setEmergencyOnly] = useState(false);
  const [sortBy, setSortBy] = useState('distance');
  const [routeTo, setRouteTo] = useState(null); // hospital
  const choose = (p) => {
    setOrigin(p);
    setRouteTo(null);
    setSortBy('distance');
  };
  const device = useDeviceLocation(choose);
  const configured = useMeta().data?.features?.maps;

  const nearby = useQuery({
    queryKey: ['nearby-hospitals', origin?.lat, origin?.lng, radiusKm, emergencyOnly],
    queryFn: () => mapsApi.nearbyHospitals({ lat: origin.lat, lng: origin.lng, radiusKm, emergencyOnly, limit: 20 }),
    enabled: Boolean(origin),
  });
  const items = nearby.data?.items ?? [];
  const meta = nearby.data?.meta;
  const provider = meta?.provider;
  const routing = Boolean(provider && provider.name !== 'none' && provider.status !== 'out_of_area');

  const timed = items.slice(0, MAX_TIMED);
  const times = useQuery({
    queryKey: ['travel-times', origin?.lat, origin?.lng, timed.map((h) => h.id).join('|')],
    queryFn: () => mapsApi.travelTimes(origin, timed.map((h) => h.location)),
    enabled: Boolean(origin && routing && timed.length),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const travelFor = (h) => {
    const i = timed.findIndex((t) => t.id === h.id);
    return i >= 0 ? (times.data?.items?.[i] ?? null) : null;
  };
  const route = useQuery({
    queryKey: ['route', origin?.lat, origin?.lng, routeTo?.id],
    queryFn: () => mapsApi.directions(origin, routeTo.location),
    enabled: Boolean(origin && routeTo),
    staleTime: 5 * 60_000,
    retry: false,
  });

  const listed = sortBy === 'time' && times.data
    ? [...items].sort((a, b) => (travelFor(a)?.durationSeconds ?? Infinity) - (travelFor(b)?.durationSeconds ?? Infinity) || a.distanceMeters - b.distanceMeters)
    : items;
  const plotted = items.filter((h) => h.canPlotOnMap);
  const unplotted = items.length - plotted.length;
  const markers = [
    ...(origin ? [{ id: 'origin', lat: origin.lat, lng: origin.lng, label: origin.label, tone: PIN.you.tone, radius: PIN.you.radius }] : []),
    ...plotted.map((h) => {
      const pin = h.verified ? PIN.verified : PIN.map;
      return { id: h.id, lat: h.location.lat, lng: h.location.lng, label: `${h.name} — ${h.verified ? 'verified' : 'not verified'}`, tone: pin.tone, radius: pin.radius };
    }),
  ];

  return (
    <section aria-labelledby="hospitals-heading" className="min-w-0">
      <h2 id="hospitals-heading" className="text-xl font-semibold">Nearest hospitals</h2>
      <p className="mt-1 text-sm text-slate-600">
        Choose where you are to see hospitals nearby. Your location is used for this search only and is not stored.
        {configured?.status === 'ok' && ` To find hospitals on the map and estimate driving times, an approximate location is sent to ${configured.label}.`}
      </p>

      <div className="mt-3 space-y-3">
        <Button icon={LocateFixed} loading={device.locating} onClick={device.locate}>Use my location</Button>
        {device.error && <Alert tone="warning">{device.error}</Alert>}
        <PlaceSearch onPick={choose} />
      </div>

      <Suspense fallback={<LoadingBlock label="Loading map…" />}>
        <MapView
          className="mt-2 h-72 overflow-hidden rounded-lg border border-slate-200"
          center={origin}
          zoom={origin ? 13 : 7}
          fitKey={nearby.data ? `${origin?.lat},${origin?.lng}:${radiusKm}:${emergencyOnly}:${items.length}:${route.data ? routeTo?.id : ''}` : undefined}
          path={route.data?.path ?? undefined}
          ariaLabel="Map of hospitals near the chosen location. Tap the map to choose a location."
          onMapClick={(p) => choose({ ...p, label: 'The point you chose on the map' })}
          markers={markers}
        />
      </Suspense>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600" aria-label="Map legend">
        {[PIN.verified, PIN.map, PIN.you].map((p) => (
          <li key={p.label} className="inline-flex items-center gap-1.5">
            <span className="inline-block rounded-full" style={{ width: p.radius + 2, height: p.radius + 2, backgroundColor: p.color }} aria-hidden="true" />
            {p.label}
          </li>
        ))}
      </ul>
      {origin && <p className="mt-2 text-sm text-slate-700"><span className="font-medium">Searching near:</span> {origin.label}</p>}

      {origin && (
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <SelectField label="Within" options={RADII} value={radiusKm} onChange={(e) => setRadiusKm(e.target.value)} className="w-28" />
          <CheckboxField label="Only hospitals with an emergency department listed" checked={emergencyOnly} onChange={(e) => setEmergencyOnly(e.target.checked)} className="pb-2" />
        </div>
      )}

      {origin && (
        <Alert tone="info" className="mt-3">
          Being listed here does not mean a hospital has free beds, staff or an open emergency department right now. If you can, call before you go — or call emergency services.
        </Alert>
      )}

      {route.data && routeTo && (
        <p className="mt-3 text-sm text-slate-700">
          Route to <span className="font-medium">{routeTo.name}</span>: about {formatDuration(route.data.durationSeconds)} by car, {formatDistance(route.data.distanceMeters)}. {route.data.note}
        </p>
      )}
      {route.isError && routeTo && <Alert tone="warning" className="mt-3">Could not get a route to {routeTo.name}: {apiErrorMessage(route.error)}</Alert>}

      {nearby.isPending && origin && <LoadingBlock label="Finding hospitals…" />}
      {nearby.isError && <Alert tone="error" className="mt-3">{apiErrorMessage(nearby.error)} Call emergency services if you need help now.</Alert>}
      {meta && (
        <div className="mt-3 space-y-2">
          {meta.platform.status !== 'ok' && <Alert tone="warning">Hospitals verified by our team could not be loaded just now.</Alert>}
          {PROVIDER_STATUS[provider.status] && <Alert tone="warning">{PROVIDER_STATUS[provider.status](provider)}</Alert>}
          {unplotted > 0 && <p className="text-sm text-slate-600">Hospitals from Google Maps are listed below but not shown on this map.</p>}
          {items.length === 0 ? (
            <Alert tone="info">
              No hospitals found within {meta.radiusKm} km{emergencyOnly ? ' that list an emergency department' : ''}. Try a wider area, call emergency services, or ask locally for the nearest hospital.
            </Alert>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
              <p>
                {items.length} {items.length === 1 ? 'hospital' : 'hospitals'}, {sortBy === 'time' ? 'quickest drive first' : 'nearest first in a straight line'}.
                {times.data && ` Driving times for the nearest ${timed.length}: ${times.data.note}`}
                {times.isError && ' Driving times are not available just now.'}
              </p>
              {times.data && (
                <div role="group" aria-label="Order the list" className="inline-flex rounded-md border border-slate-300 p-0.5">
                  {[{ key: 'distance', label: 'Distance' }, { key: 'time', label: 'Driving time' }].map((o) => (
                    <button key={o.key} type="button" aria-pressed={sortBy === o.key} onClick={() => setSortBy(o.key)} className={`rounded px-2.5 py-1 ${sortBy === o.key ? 'bg-brand-700 text-white' : 'text-slate-700 hover:bg-slate-100'}`}>{o.label}</button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <ul className="mt-3 space-y-3" aria-label="Hospitals found">
        {listed.map((h) => (
          <HospitalItem
            key={h.id}
            h={h}
            providerName={provider?.name}
            travel={travelFor(h)}
            canRoute={routing && Boolean(provider?.canPlotOnMap) && h.canPlotOnMap}
            routeShown={routeTo?.id === h.id}
            onToggleRoute={() => setRouteTo(routeTo?.id === h.id ? null : h)}
          />
        ))}
      </ul>
      {provider?.attribution && items.length > 0 && (
        <p className="mt-3 text-xs text-slate-500">
          Hospital data from the map: {provider.attribution.url ? <a className="underline" href={provider.attribution.url} target="_blank" rel="noopener noreferrer">{provider.attribution.text}</a> : provider.attribution.text}.
        </p>
      )}
    </section>
  );
}
