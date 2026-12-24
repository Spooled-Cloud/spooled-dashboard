import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminAPI, setAdminKey } from './admin';
import { APIError, RequestTimeoutError, apiClient } from './client';
import { REQUEST_TIMEOUT_MS } from './time-limit';
import { loadRuntimeConfig, resetRuntimeConfigCache } from '@/lib/config/runtime';

/** A server that takes the request and never answers. */
function silentServer() {
  return vi.fn(
    (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('The operation was aborted.', 'AbortError'))
        );
      })
  );
}

describe('a server that does not answer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', silentServer());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    resetRuntimeConfigCache();
  });

  async function outcome(request: Promise<unknown>): Promise<unknown> {
    const settled = request.then(
      () => 'answered',
      (error: unknown) => error
    );
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 1);
    return Promise.race([settled, Promise.resolve('still waiting')]);
  }

  it('ends a read with a message', async () => {
    const error = await outcome(apiClient.get('/api/v1/jobs'));
    expect(error).toBeInstanceOf(RequestTimeoutError);
    expect((error as Error).message).toBe('The server did not answer within 30 seconds.');
  });

  it('says that a change may have been made', async () => {
    const error = await outcome(apiClient.post('/api/v1/jobs', { queue_name: 'a' }));
    expect((error as Error).message).toMatch(/may have been made all the same/);
  });

  it('ends a request of the admin pages', async () => {
    setAdminKey('local-test-key');
    const error = await outcome(adminAPI.getStats());
    expect((error as Error).message).toMatch(/did not answer/);
  });

  it('ends the request for the runtime config', async () => {
    const loaded = loadRuntimeConfig();
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 1);
    // Test runs may fall back to the built-in config; a hosted dashboard shows its error page.
    await expect(loaded).resolves.toBeDefined();
  });

  it('still passes on an abort of the caller', async () => {
    const controller = new AbortController();
    const request = apiClient.get('/api/v1/jobs', undefined, { signal: controller.signal });
    const settled = request.catch((error: unknown) => error);
    controller.abort();
    const error = await settled;
    expect(error).not.toBeInstanceOf(RequestTimeoutError);
    expect((error as Error).name).toBe('AbortError');
  });
});

describe('Retry-After', () => {
  it('is kept on the error', async () => {
    const response = new Response('{"code":"RATE_LIMIT_EXCEEDED","message":"slow down"}', {
      status: 429,
      headers: { 'Retry-After': '3' },
    });
    expect((await APIError.fromResponse(response)).retryAfterMs).toBe(3000);
    const without = await APIError.fromResponse(new Response('{}', { status: 429 }));
    expect(without.retryAfterMs).toBeUndefined();
  });
});
