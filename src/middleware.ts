/**
 * Astro middleware — security headers on the Node/Cloudflare response path.
 *
 * Static `_headers` only apply to Cloudflare Pages static hosting.
 * This middleware covers the Astro Node standalone server used in production.
 */
import { defineMiddleware } from 'astro:middleware';
import { LEGACY_ROUTE_REDIRECTS } from './lib/legacy-redirects';
import { SECURITY_HEADERS, contentSecurityPolicy } from './lib/config/security-headers';
import { resolveHttpsRedirect, trustForwardedHostFromEnv } from './lib/utils/https-redirect';
import { readRuntimeConfig } from './pages/api/config';

export const onRequest = defineMiddleware(async (context, next) => {
  // Plain HTTP behind the TLS-terminating proxy: send the client to the same host over HTTPS.
  // The target host comes from the Host header (X-Forwarded-Host only when TRUST_FORWARDED_HOST
  // is set or Host is missing), syntax-checked, not from `request.url`, whose host is always
  // `localhost` behind the tunnel.
  const redirect = resolveHttpsRedirect(context.request, {
    trustForwardedHost: trustForwardedHostFromEnv(),
  });
  if (redirect.kind === 'redirect') {
    return new Response(null, {
      status: 301,
      headers: { Location: redirect.location, 'Cache-Control': 'no-store' },
    });
  }
  if (redirect.kind === 'bad-host') {
    return new Response('Bad Request: invalid Host header', {
      status: 400,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  // Answered here, not in the `redirects` of astro.config.mjs: those leave without the headers below.
  const path = new URL(context.request.url).pathname.replace(/(.)\/$/, '$1');
  const legacy = Object.entries(LEGACY_ROUTE_REDIRECTS).find(([from]) => from === path)?.[1];

  const response = legacy
    ? new Response(null, { status: legacy.status, headers: { Location: legacy.destination } })
    : await next();

  // Clone headers so we can mutate even if the response is immutable
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(key)) {
      headers.set(key, value);
    }
  }

  // HSTS only makes sense behind HTTPS (Cloudflare terminates TLS in production)
  if (!headers.has('Strict-Transport-Security')) {
    headers.set('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }

  // `astro dev` adds inline scripts and a websocket of its own: the policy is for the built app.
  // A proxy in front that sends a policy keeps it.
  let body: BodyInit | null = response.body;
  if (!import.meta.env.DEV && !headers.has('Content-Security-Policy')) {
    const isPage = headers.get('Content-Type')?.includes('text/html') ?? false;
    // The pages are light shells: reading one costs less than what it loads next.
    const html = isPage ? await response.text() : '';
    if (isPage) body = html;
    headers.set('Content-Security-Policy', contentSecurityPolicy(readRuntimeConfig(), html));
  }

  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
});
