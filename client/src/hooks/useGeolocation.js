import { useCallback, useState } from 'react';

/** Asks the browser for the current position only when `locate()` is called (never on load). */
export function useGeolocation() {
  const [position, setPosition] = useState(null);
  const [error, setError] = useState('');
  const [locating, setLocating] = useState(false);

  const locate = useCallback(() => {
    if (!navigator.geolocation) {
      setError('Your browser cannot share your location.');
      return;
    }
    setLocating(true);
    setError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPosition({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocating(false);
      },
      (err) => {
        setError(err.code === err.PERMISSION_DENIED ? 'Location permission was denied. You can still search by district.' : 'Could not find your location. You can still search by district.');
        setLocating(false);
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
    );
  }, []);

  const clear = useCallback(() => setPosition(null), []);
  return { position, error, locating, locate, clear };
}
