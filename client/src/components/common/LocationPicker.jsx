import { lazy, Suspense, useState } from 'react';
import { LocateFixed } from 'lucide-react';
import { Button, LoadingBlock, Alert } from '../ui/index.js';

const MapView = lazy(() => import('./MapView.jsx'));

/** Pick a point by clicking the map or using the device location. value = { lat, lng } | null */
export function LocationPicker({ value, onChange }) {
  const [geoError, setGeoError] = useState(null);
  const [locating, setLocating] = useState(false);

  const useDeviceLocation = () => {
    setGeoError(null);
    if (!navigator.geolocation) return setGeoError('Location is not available in this browser.');
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        onChange({ lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)) });
      },
      (err) => {
        setLocating(false);
        setGeoError(err.code === 1 ? 'Location permission was denied. Click on the map instead.' : 'Could not get your location. Click on the map instead.');
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" size="sm" icon={LocateFixed} onClick={useDeviceLocation} loading={locating}>Use my current location</Button>
        <span className="text-sm text-slate-600">
          {value ? `Selected: ${value.lat.toFixed(5)}, ${value.lng.toFixed(5)}` : 'Or click on the map to place the marker.'}
        </span>
      </div>
      {geoError && <Alert tone="warning">{geoError}</Alert>}
      <Suspense fallback={<LoadingBlock label="Loading map…" />}>
        <MapView
          center={value}
          zoom={value ? 16 : 12}
          onMapClick={(p) => onChange({ lat: Number(p.lat.toFixed(6)), lng: Number(p.lng.toFixed(6)) })}
          markers={value ? [{ id: 'picked', ...value, label: 'Selected location', tone: 'red' }] : []}
          ariaLabel="Location picker map"
        />
      </Suspense>
    </div>
  );
}
