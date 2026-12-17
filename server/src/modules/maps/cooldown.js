/**
 * After a map service fails on its side (timeout, network error, 5xx, 429), stop calling it for a
 * short while: users get an immediate "unavailable" (and the platform's own data) instead of
 * waiting for another timeout, and a struggling volunteer-run server gets a rest.
 */
export function createCooldown(ms, now = () => Date.now()) {
  const until = new Map();
  return {
    active: (key) => now() < (until.get(key) ?? 0),
    trip: (key) => until.set(key, now() + ms),
    clear: () => until.clear(),
  };
}
