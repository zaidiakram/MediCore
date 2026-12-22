import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiFetch, ApiError } from '@/lib/api';

const fakeResponse = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });

afterEach(() => vi.unstubAllGlobals());

describe('apiFetch', () => {
  it('returns JSON on success and sends the bearer token', async () => {
    const fetchMock = vi.fn().mockResolvedValue(fakeResponse(200, { data: 1 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(apiFetch('/x', { token: 'abc' })).resolves.toEqual({ data: 1 });
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer abc');
  });

  it('turns API errors into ApiError with the server code', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(fakeResponse(403, { error: { code: 'FORBIDDEN', message: 'No' } })));
    await expect(apiFetch('/x')).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });

  it('handles a network failure safely (failure path)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('failed')));
    const err = await apiFetch('/x').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe('NETWORK_ERROR');
  });

  it('returns undefined for 204 No Content', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(fakeResponse(204, null)));
    await expect(apiFetch('/x', { method: 'POST' })).resolves.toBeUndefined();
  });
});