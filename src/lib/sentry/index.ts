/**
 * Sentry error tracking, for a deployment that sets PUBLIC_SENTRY_DSN.
 *
 * No session replay. Tokens and API keys are taken out of everything before it leaves.
 */

import type { RuntimeConfig } from '@/lib/config/runtime';
import type { BrowserOptions, ErrorEvent } from '@sentry/browser';

type TransactionEvent = Parameters<NonNullable<BrowserOptions['beforeSendTransaction']>>[0];

const SENSITIVE_KEY = /token|authorization|api[_-]?key|password|secret|cookie|admin/i;

/** Secrets inside a text: a JWT, an API key, a secret in a query string. */
const SENSITIVE_TEXT: Array<[RegExp, string]> = [
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, '[redacted]'],
  [/\bsp_(?:live|test)_[\w-]+/g, '[redacted]'],
  [/([?&](?:[\w-]*token|api[_-]?key|secret|code)=)[^&#\s"']+/gi, '$1[redacted]'],
];

export function scrubValue(value: unknown): unknown {
  if (typeof value === 'string') {
    return SENSITIVE_TEXT.reduce((text, [secret, by]) => text.replace(secret, by), value);
  }
  if (Array.isArray(value)) return value.map(scrubValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [
        key,
        SENSITIVE_KEY.test(key) ? '[redacted]' : scrubValue(inner),
      ])
    );
  }
  return value;
}

/** The parts of an event that can hold text of the page, an address or an answer of the API. */
const SCRUBBED_PARTS = [
  'message',
  'transaction',
  'request',
  'exception',
  'breadcrumbs',
  'extra',
  'contexts',
  'tags',
  // Performance data names every request with its address; an event stream has its token there.
  'spans',
] as const;

export function scrubEvent<T extends ErrorEvent | TransactionEvent>(event: T): T {
  const scrubbed: Record<string, unknown> = { ...event };
  for (const part of SCRUBBED_PARTS) {
    if (scrubbed[part] !== undefined) scrubbed[part] = scrubValue(scrubbed[part]);
  }
  return scrubbed as unknown as T;
}

async function start(dsn: string, config: RuntimeConfig | null | undefined): Promise<void> {
  try {
    const Sentry = await import('@sentry/browser');
    Sentry.init({
      dsn,
      environment:
        config?.sentryEnvironment || import.meta.env.PUBLIC_SENTRY_ENVIRONMENT || 'development',
      release: config?.sentryRelease || import.meta.env.PUBLIC_SENTRY_RELEASE,
      integrations: [Sentry.browserTracingIntegration()],
      tracesSampleRate: 0.1,
      // Performance data as whole transactions: `beforeSendTransaction` takes the tokens out of it.
      traceLifecycle: 'static',
      // No address of the visitor, no cookies, headers or bodies.
      dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [] },
      ignoreErrors: ['ResizeObserver loop'],
      beforeSend: scrubEvent,
      beforeSendTransaction: scrubEvent,
    });
    // The error boundary reports through this.
    (window as Window).Sentry = Sentry;
  } catch (error) {
    console.error('[Sentry] Failed to initialize:', error);
  }
}

let started: Promise<void> | null = null;

/**
 * Start Sentry once the runtime config is known. Every island of a page asks for it; one of them
 * starts it, or each error would be reported several times.
 */
export function initSentry(config?: RuntimeConfig | null): Promise<void> {
  const dsn = config?.sentryDsn || import.meta.env.PUBLIC_SENTRY_DSN;
  if (!dsn) return Promise.resolve();
  started ??= start(dsn, config);
  return started;
}
