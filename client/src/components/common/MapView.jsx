/**
 * Leaflet map with OpenStreetMap tiles (no API key needed). Loaded lazily so pages that do not
 * show a map — and the emergency instructions, which must appear instantly — stay small.
 *
 * markers: [{ id, lat, lng, label, tone: 'brand'|'red'|'blue'|'slate', radius?, popup?: node }]
 * path:    optional route line, [[lat, lng], ...]
 * fitKey:  when it changes, the view fits every marker (and the path)
 */
import 'leaflet/dist/leaflet.css';
import { useEffect } from 'react';
import { MapContainer, TileLayer, CircleMarker, Polyline, Popup, Tooltip, useMap, useMapEvents } from 'react-leaflet';

const TONES = { brand: '#0f766e', red: '#dc2626', blue: '#2563eb', slate: '#475569', purple: '#7c3aed' };

function Recenter({ center, zoom }) {
  const map = useMap();
  useEffect(() => {
    if (center) map.setView([center.lat, center.lng], zoom ?? map.getZoom());
  }, [center?.lat, center?.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function FitBounds({ fitKey, points }) {
  const map = useMap();
  useEffect(() => {
    if (fitKey && points.length > 1) map.fitBounds(points, { padding: [24, 24], maxZoom: 15 });
  }, [fitKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function ClickHandler({ onClick }) {
  useMapEvents({ click: (e) => onClick?.({ lat: e.latlng.lat, lng: e.latlng.lng }) });
  return null;
}

export default function MapView({ center, zoom = 13, markers = [], path, fitKey, onMapClick, className = 'h-80', ariaLabel = 'Map' }) {
  const fallback = center ?? { lat: 27.7172, lng: 85.324 }; // Kathmandu
  return (
    <div className={className} role="region" aria-label={ariaLabel}>
      <MapContainer center={[fallback.lat, fallback.lng]} zoom={zoom} scrollWheelZoom={false} className="h-full w-full">
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <Recenter center={center} zoom={zoom} />
        <FitBounds fitKey={fitKey} points={[...markers.map((m) => [m.lat, m.lng]), ...(path ?? [])]} />
        {onMapClick && <ClickHandler onClick={onMapClick} />}
        {path?.length > 1 && <Polyline positions={path} pathOptions={{ color: '#2563eb', weight: 4, opacity: 0.8 }} />}
        {markers.map((m) => (
          <CircleMarker
            key={m.id}
            center={[m.lat, m.lng]}
            radius={m.radius ?? 9}
            pathOptions={{ color: '#fff', weight: 2, fillColor: TONES[m.tone ?? 'brand'], fillOpacity: 0.95 }}
          >
            {m.label && <Tooltip>{m.label}</Tooltip>}
            {m.popup && <Popup>{m.popup}</Popup>}
          </CircleMarker>
        ))}
      </MapContainer>
    </div>
  );
}
