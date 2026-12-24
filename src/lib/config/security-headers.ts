import { createHash } from 'node:crypto';
import type { RuntimeConfig } from '@/pages/api/config';

/** Headers every answer of the server carries. */
export const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy':
    'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

const TURNSTILE_ORIGIN = 'https://challenges.cloudflare.com';

function originOf(url: string | undefined): string[] {
  try {
    return url ? [new URL(url).origin] : [];
  } catch {
    return [];
  }
}

/** Inline scripts in a page. Data blocks such as JSON-LD are matched too, which does no harm. */
const INLINE_SCRIPT = /<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gi;

/** CSP sources that allow exactly the inline scripts of this page (Astro starts islands with them). */
export function inlineScriptHashes(html: string): string[] {
  const hashes = new Set<string>();
  for (const [, code] of html.matchAll(INLINE_SCRIPT)) {
    if (code) hashes.add(`'sha256-${createHash('sha256').update(code).digest('base64')}'`);
  }
  return [...hashes];
}

/**
 * The policy for one page. The session token is in the browser's storage, so a script that is not
 * ours must not run, and nothing may be sent anywhere but to the configured API, its realtime
 * host and Sentry.
 */
export function contentSecurityPolicy(
  config: Pick<RuntimeConfig, 'apiUrl' | 'wsUrl' | 'sentryDsn' | 'turnstileSiteKey'>,
  html = ''
): string {
  const turnstile = config.turnstileSiteKey ? [TURNSTILE_ORIGIN] : [];
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'", ...inlineScriptHashes(html), ...turnstile],
    // React and the component library set styles on elements, which no hash can cover.
    'style-src': ["'self'", "'unsafe-inline'"],
    'font-src': ["'self'", 'data:'],
    'img-src': ["'self'", 'data:', 'blob:'],
    'connect-src': [
      ...new Set([
        "'self'",
        ...originOf(config.apiUrl),
        ...originOf(config.wsUrl),
        ...originOf(config.sentryDsn),
      ]),
    ],
    'frame-src': turnstile.length > 0 ? turnstile : ["'none'"],
    'frame-ancestors': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'object-src': ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources.join(' ')}`)
    .join('; ');
}
