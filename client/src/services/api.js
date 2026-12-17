/**
 * HTTP client for the API.
 *
 * - The short-lived access token is kept in memory only (not localStorage), which limits the
 *   damage of an XSS bug. The long-lived refresh token is an httpOnly cookie the browser sends
 *   automatically to /api/auth/refresh.
 * - When a request fails because the access token expired, the client refreshes once and
 *   retries the request. Concurrent failures share a single refresh call.
 */
import axios from 'axios';

let accessToken = null;
let sessionListener = { onRefreshed: () => {}, onExpired: () => {} };

export function setAccessToken(token) {
  accessToken = token;
}

export function setSessionListener(listener) {
  sessionListener = { ...sessionListener, ...listener };
}

export const api = axios.create({ baseURL: '/api', withCredentials: true, timeout: 20_000 });

api.interceptors.request.use((config) => {
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  return config;
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let refreshPromise = null;

/** Exchanges the refresh cookie for a new access token. Resolves with the account overview. */
export function refreshSession() {
  if (!refreshPromise) {
    const attempt = () => axios.post('/api/auth/refresh', null, { withCredentials: true });
    refreshPromise = attempt()
      .catch(async (err) => {
        // Another tab rotated the token a moment ago; the browser now holds the new cookie.
        if (err.response?.data?.error?.code === 'REFRESH_TOKEN_ROTATED') {
          await sleep(250);
          return attempt();
        }
        throw err;
      })
      .then((res) => {
        const data = res.data.data;
        setAccessToken(data.accessToken);
        sessionListener.onRefreshed(data);
        return data;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;
    const status = error.response?.status;
    const code = error.response?.data?.error?.code;
    const retryable = status === 401 && ['TOKEN_EXPIRED', 'INVALID_TOKEN', 'UNAUTHENTICATED'].includes(code);
    if (retryable && original && !original._retried && !original.url?.startsWith('/auth/')) {
      original._retried = true;
      try {
        await refreshSession();
        return api(original);
      } catch {
        setAccessToken(null);
        sessionListener.onExpired();
      }
    }
    return Promise.reject(error);
  },
);

/** Human-readable message for any API or network error. */
export function apiErrorMessage(error, fallback = 'Something went wrong. Please try again.') {
  if (!error) return fallback;
  if (error.response?.data?.error?.message) return error.response.data.error.message;
  if (error.code === 'ECONNABORTED') return 'The server took too long to respond. Check your connection and try again.';
  if (!error.response) return 'Cannot reach the server. Check your internet connection.';
  return fallback;
}

export function apiErrorCode(error) {
  return error?.response?.data?.error?.code ?? null;
}

/** Maps API validation details to { fieldPath: message } for forms. */
export function apiFieldErrors(error) {
  const details = error?.response?.data?.error?.details ?? [];
  return Object.fromEntries(details.map((d) => [d.path, d.message]));
}

/** Unwraps { data } (and { data, meta } for lists). */
export const unwrap = (res) => res.data.data;
export const unwrapList = (res) => ({ items: res.data.data, meta: res.data.meta });
