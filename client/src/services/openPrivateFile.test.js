import { describe, expect, it, vi } from 'vitest';

vi.mock('./api.js', () => ({ api: { get: vi.fn() }, unwrap: (r) => r.data.data }));
const { api } = await import('./api.js');
const { openPrivateFile } = await import('./organizations.js');
const { apiErrorMessage } = await vi.importActual('./api.js');

describe('openPrivateFile', () => {
  it('turns a JSON error body (received as a Blob) back into the server’s message', async () => {
    const body = new Blob([JSON.stringify({ error: { code: 'RATE_LIMITED', message: 'Please try again later.' } })], { type: 'application/json' });
    api.get.mockRejectedValueOnce(Object.assign(new Error('429'), { response: { status: 429, data: body } }));
    const error = await openPrivateFile('/api/me/export', 'x.json').catch((e) => e);
    expect(apiErrorMessage(error)).toBe('Please try again later.');
    expect(api.get).toHaveBeenCalledWith('/me/export', { responseType: 'blob' });
  });
});
