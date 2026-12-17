/** Helpers shared by the map providers. Data from map services is user-contributed: clean it. */

export class ProviderError extends Error {
  /** `transient`: the service itself failed (timeout, network, 5xx, 429), not this request. */
  constructor(message, { status, transient = false } = {}) {
    super(message);
    this.name = 'ProviderError';
    this.status = status;
    this.transient = transient;
  }
}

/** Only http(s) links survive (a `javascript:` website tag must never become a link). */
export function safeUrl(value) {
  if (!value || typeof value !== 'string') return null;
  const raw = value.trim().split(/[;\s]/)[0];
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    return ['http:', 'https:'].includes(url.protocol) && url.hostname.includes('.') ? url.href : null;
  } catch {
    return null;
  }
}

/** The first plausible phone number in a tag that may hold several ("01-4412303; 9851000000"). */
export function cleanPhone(value) {
  if (!value || typeof value !== 'string') return null;
  for (const part of value.split(/[;,/]/)) {
    const phone = part.trim().replace(/[^\d+\-() ]/g, '').trim();
    if ((phone.match(/\d/g) ?? []).length >= 5) return phone;
  }
  return null;
}

/** Fetches JSON with a timeout; any failure becomes a ProviderError (the caller decides what to show). */
export async function fetchJson(fetchImpl, url, init, timeoutMs) {
  let res;
  try {
    res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    throw new ProviderError(`${new URL(url).host}: ${err.name === 'TimeoutError' ? 'timed out' : err.message}`, { transient: true });
  }
  if (!res.ok) throw new ProviderError(`${new URL(url).host} responded ${res.status}`, { status: res.status, transient: res.status >= 500 || res.status === 429 });
  try {
    return await res.json();
  } catch {
    // e.g. an HTML error page sent with "200 OK": the service is failing, not this request.
    throw new ProviderError(`${new URL(url).host} returned invalid JSON`, { transient: true });
  }
}
