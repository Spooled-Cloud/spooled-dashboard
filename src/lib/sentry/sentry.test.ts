import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeConfig } from '@/lib/config/runtime';

const init = vi.fn();
vi.mock('@sentry/browser', () => ({ init, browserTracingIntegration: () => ({}) }));

const JWT = 'eyJhbGciOi.eyJzdWIiOi.c2lnbmF0dXJl';
const config = {
  apiUrl: 'https://api.example.com',
  wsUrl: 'wss://api.example.com',
  sentryDsn: 'https://key@o1.ingest.sentry.io/1',
} as RuntimeConfig;

describe('Sentry', () => {
  let sentry: typeof import('./index');

  beforeEach(async () => {
    vi.resetModules();
    init.mockClear();
    sentry = await import('./index');
  });

  it('starts once, although every island of the page asks at the same time', async () => {
    await Promise.all([sentry.initSentry(config), sentry.initSentry(config)]);
    await sentry.initSentry(config);
    expect(init).toHaveBeenCalledTimes(1);
  });

  it('does not start without a DSN', async () => {
    await sentry.initSentry({ ...config, sentryDsn: undefined });
    expect(init).not.toHaveBeenCalled();
  });

  it('collects no more than the page chooses to send', async () => {
    await sentry.initSentry(config);
    const options = init.mock.calls[0][0];
    // Without transactions `beforeSendTransaction` does not run and addresses keep their token.
    expect(options.traceLifecycle).toBe('static');
    expect(options.dataCollection).toMatchObject({ userInfo: false, httpBodies: [] });
  });

  it('sends no token and no API key, wherever it is in the event', async () => {
    await sentry.initSentry(config);
    const { beforeSend, beforeSendTransaction } = init.mock.calls[0][0];
    const stream = `https://api.example.com/api/v1/events/jobs/1?token=${JWT}&x=1`;

    const error = beforeSend({
      message: `refused ${JWT}`,
      exception: { values: [{ type: 'Error', value: 'key sp_live_abc123 is wrong' }] },
      request: { url: stream, headers: { Authorization: `Bearer ${JWT}` } },
      breadcrumbs: [{ message: stream, data: { url: stream, api_key: 'x' } }],
      extra: { nested: [{ refresh_token: 'opaque' }] },
      sdk: { name: 'browser' },
    });
    const transaction = beforeSendTransaction({
      type: 'transaction',
      transaction: '/jobs',
      contexts: { trace: { trace_id: 'abc', data: { 'url.full': stream } } },
      spans: [{ span_id: 's', description: stream, data: { 'http.url': stream } }],
    });

    const sent = JSON.stringify([error, transaction]);
    expect(sent).not.toMatch(/eyJ|sp_live_|opaque/);
    // The rest of the report is still there.
    expect(sent).toContain('api.example.com/api/v1/events/jobs/1?token=[redacted]&x=1');
    expect(transaction.contexts.trace.trace_id).toBe('abc');
    expect(error.sdk).toEqual({ name: 'browser' });
  });
});
