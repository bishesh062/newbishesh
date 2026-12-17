import { useEffect, useState } from 'react';

/**
 * The current time in milliseconds, refreshed every `intervalMs`. Components read the time from
 * here instead of calling Date.now() while rendering, and update when the time passes a boundary
 * (for example when an appointment starts) without a reload.
 */
export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
