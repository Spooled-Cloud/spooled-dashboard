# Security Configuration

This document describes the dashboard's current client-side security model and deployment hardening. It does not replace backend security controls.

## Authentication and token storage

The dashboard exchanges an API key or email verification code for JWTs.

- The short-lived access token and its expiry are persisted by Zustand in `localStorage` under `auth-storage` so a page reload keeps the session.
- The refresh token of the login response is dropped. It must not be kept in browser storage, and memory does not survive the page load that follows a login.
- Authenticated API requests include `Authorization: Bearer <access-token>` and, when available, `X-Organization-ID`.
- All tabs share the stored session. A tab writes to it only while the stored token is its own; only a sign-in replaces a session another tab stored.
- A `401` makes the tab take over a newer session of the same organization from another tab, and send the request again. Without one, the tab clears its auth state and redirects to the login page. Explicit logout and detected expiry do the same.
- Logout asks the backend to end the login session (its refresh token included), waits at most five seconds for it, and clears local state in any case.

Because an access token is stored in `localStorage`, preventing script injection is critical. Do not describe the access token as memory-only.

### Credentials in query strings

REST endpoints reject `?api_key=` and `?token=` with a `401`; the credential must travel in the `Authorization: Bearer <token>` header, which is what `apiClient` does for every REST call. Query strings are recorded by reverse-proxy and CDN access logs, tracing spans, browser history, and the `Referer` header, and API keys do not expire by default, so a credential that reaches a URL should be treated as leaked (CWE-598).

The four realtime routes still accept a query-string token, because browser `EventSource` and `WebSocket` cannot set request headers:

- `/api/v1/ws`
- `/api/v1/events`
- `/api/v1/events/jobs/{id}`
- `/api/v1/events/queues/{name}`

The dashboard uses the query string on those routes only, and only with the short-lived access JWT — never an API key. Redact those parameters from logs and diagnostics.

## HTTPS

Use HTTPS for the dashboard and API in production, and use `wss://` for WebSocket traffic. Redirect plaintext HTTP at the ingress, reverse proxy, or CDN.

As a second line of defence the Node server (`src/middleware.ts`) answers a request that the proxy marked `X-Forwarded-Proto: http` with a `301` to the same host over HTTPS. The host is the one the request itself names in its `Host` header (`X-Forwarded-Host` is used only when `Host` is missing, or first when `TRUST_FORWARDED_HOST=true`), and is accepted only as a bare `hostname[:port]` (`src/lib/utils/https-redirect.ts`); a value with a scheme, path, userinfo, whitespace or a comma (`Host` is one value and is never split; only `X-Forwarded-Host` is read as a list, first entry) gets a `400`, as does a port that is not a decimal number from 1 to 65535. One trailing dot (`example.com.`) is accepted and dropped from the target, and the port is compared as a number, so `:0080` is the plain-HTTP port and is dropped. This is a syntax check, not an allowlist: a request that sends `Host: other.example` is redirected to `https://other.example/`, which only sends that client where it said it was going. The response is `Cache-Control: no-store`, so no cache should keep it. A proxy that forwards a client-supplied `X-Forwarded-Host` should strip it, and `TRUST_FORWARDED_HOST` should be set only behind a proxy that overwrites that header itself.

## Security headers

The Astro Node standalone server applies security headers via `src/middleware.ts` on every response (including HTML and `/api/config`):

- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy` (camera/microphone/geolocation/payment/usb disabled)
- `Cross-Origin-Opener-Policy: same-origin`
- `Strict-Transport-Security` (when not already set by the edge)
- `Content-Security-Policy` (see below)

`public/_headers` only applies to Cloudflare Pages static hosting and is **not** the production path for this Node+Tunnel deployment. Prefer verifying live response headers on `https://dashboard.spooled.cloud`.

### Content security policy

The server makes the policy for each page from the runtime configuration:

- `script-src`: the dashboard's own files and, by their hash, the inline scripts Astro writes into the page. No `'unsafe-inline'` and no `'unsafe-eval'`.
- `connect-src`: the dashboard, `PUBLIC_API_URL`, the WebSocket address and, when it is set, the host of `PUBLIC_SENTRY_DSN`.
- `script-src` and `frame-src` also name `https://challenges.cloudflare.com` when `PUBLIC_TURNSTILE_SITE_KEY` is set.
- `style-src` keeps `'unsafe-inline'`, because the component library sets styles on elements.
- Fonts are served by the dashboard itself; no page asks a font service.

A script that a proxy or CDN adds to the pages does not run. That includes the Cloudflare Web Analytics beacon and Rocket Loader. To allow one, send a `Content-Security-Policy` of your own from the proxy in place of the dashboard's.

You may set further headers at the edge or reverse proxy.

Example nginx baseline (supplemental):

```nginx
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;
add_header Strict-Transport-Security "max-age=31536000" always;
```

Add `includeSubDomains` only when every current and future subdomain is guaranteed to support HTTPS for the full max-age; an HTTP-only subdomain becomes inaccessible to conforming browsers.

`X-XSS-Protection` is obsolete in modern browsers and is intentionally omitted. Choose framing policy explicitly: `Content-Security-Policy: frame-ancestors 'none'` is stricter than `X-Frame-Options: SAMEORIGIN`; do not set a permissive framing policy by habit.

## Public runtime configuration

`GET /api/config` exposes `PUBLIC_*` settings plus non-secret build identity (`version`, `commit`) to the browser. Treat every value returned there as public. The client loads this endpoint via `loadRuntimeConfig()` before API/WebSocket/Sentry use.

- Never put API keys, `ADMIN_API_KEY`, Stripe secret keys, or other credentials in `PUBLIC_*` variables.
- `PUBLIC_SENTRY_DSN` is a public client DSN, not an authentication secret.
- Restrict privileged operations in the backend; hiding a dashboard route or feature flag is not authorization.

## Kubernetes hardening

The checked-in Deployment runs as UID/GID `1001` and includes:

```yaml
securityContext:
  runAsNonRoot: true
  runAsUser: 1001
  runAsGroup: 1001

containers:
  - securityContext:
      allowPrivilegeEscalation: false
      readOnlyRootFilesystem: true
      capabilities:
        drop:
          - ALL
```

A writable `emptyDir` is mounted at `/tmp`. The base manifests do not currently include a `NetworkPolicy`; add one only after mapping ingress, DNS, and egress needs. Remember that API requests originate in users' browsers, not from the dashboard pod.

The optional `spooled-dashboard-secrets` Secret can hold the Sentry settings. The server reads them when it starts and passes them to the browser through `/api/config`: a browser DSN is public configuration, not a credential. Prefer an external secret controller for actual secrets and never commit a populated `k8s/base/secrets.yaml`.

## Sentry

Sentry is off unless `PUBLIC_SENTRY_DSN` is set for the running server. It reports errors and one page load in ten for performance; there is no session replay. Session tokens, API keys and secrets in addresses are removed from every report before it is sent. The privacy and retention settings of the Sentry project still have to be reviewed.

Before enabling Sentry:

1. configure project-level PII scrubbing and retention
2. verify no access tokens, API keys, payloads, or sensitive organization data are captured
3. restrict allowed domains/rate limits for the public DSN
4. set `PUBLIC_SENTRY_ENVIRONMENT` and, optionally, `PUBLIC_SENTRY_RELEASE`

## Dependency and image scanning

CI runs a Trivy scan of the repository and is red when a HIGH or CRITICAL finding has a fix. It does not hold back an image.

For a release gate, run and review:

```bash
npm audit --audit-level=high
npm run lint
npm run type-check
npm run test
npm run build
```

Scan the published container as part of the deployment process if policy requires a blocking image scan.

## Reporting security issues

Do not open a public issue for a suspected vulnerability. Email `security@spooled.cloud` with reproduction details and allow the maintainers time to investigate before disclosure.
