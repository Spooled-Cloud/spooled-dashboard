# Deployment Guide

This guide covers the deployment paths that are maintained in this repository.

## Requirements

- Node.js 26 LTS (or `22.23.4` or newer of the 22 line) when building outside Docker; the image uses `node:26-alpine`
- Docker with Compose v2 for container deployment
- `kubectl` for Kubernetes deployment
- `kustomize` only when using `kustomize edit`; `kubectl apply -k` has built-in Kustomize support

The dashboard is an Astro application served by the Node adapter (`output: 'server'`). The browser loads runtime configuration via `loadRuntimeConfig()` before authenticated API calls, WebSocket connections, and Sentry initialization (`RuntimeConfigBootstrap`). `GET /api/config` returns public API/WS URLs, feature flags, and build identity (`version`, `commit`). Changing container `PUBLIC_*` variables reconfigures the browser after the next config fetch (short private cache). Do not place secrets in `PUBLIC_*` variables.

## Runtime configuration

| Variable                    | Required | Default                     | Purpose                                                      |
| --------------------------- | -------: | --------------------------- | ------------------------------------------------------------ |
| `PUBLIC_API_URL`            |       No | `https://api.spooled.cloud` | Backend HTTP API base URL                                    |
| `PUBLIC_WS_URL`             |       No | derived from API URL        | Backend WebSocket base URL                                   |
| `PUBLIC_SENTRY_DSN`         |       No | unset                       | Enables Sentry browser reporting                             |
| `PUBLIC_SENTRY_ENVIRONMENT` |       No | `production`                | Sentry environment label                                     |
| `PUBLIC_SENTRY_RELEASE`     |       No | unset                       | Optional Sentry release label                                |
| `PUBLIC_ENABLE_WORKFLOWS`   |       No | `true`                      | Workflow UI feature flag                                     |
| `PUBLIC_ENABLE_SCHEDULES`   |       No | `true`                      | Schedule UI feature flag                                     |
| `PUBLIC_ENABLE_ANALYTICS`   |       No | `false`                     | Passed on by `/api/config`; the dashboard does not use it    |
| `PUBLIC_TURNSTILE_SITE_KEY` |       No | unset                       | Shows the Cloudflare Turnstile challenge at email sign-in    |
| `TRUST_FORWARDED_HOST`      |       No | `false`                     | `true`: HTTP to HTTPS redirect prefers `X-Forwarded-Host`    |
| `HOST`                      |       No | `0.0.0.0` in the image      | Node server bind address                                     |
| `PORT`                      |       No | `4321`                      | Node server port                                             |

`PUBLIC_API_URL` is the address in front of `/api/v1`. It may have a path: `https://example.com/spooled` calls `https://example.com/spooled/api/v1/...`.

When `PUBLIC_WS_URL` is unset, `/api/config` derives it from `PUBLIC_API_URL` (`https` becomes `wss`, `http` becomes `ws`), so a deployment that only sets `PUBLIC_API_URL` never sends session tokens to the hosted WebSocket host. A `PUBLIC_WS_URL` equal to `wss://api.spooled.cloud` is also ignored when `PUBLIC_API_URL` points at another host. With neither variable set, the hosted defaults apply.

To switch the captcha on, set `PUBLIC_TURNSTILE_SITE_KEY` here first and add this dashboard's hostname to the widget in Cloudflare. Then give the backend its `TURNSTILE_SECRET_KEY`: from that moment it refuses `POST /auth/email/start` without a token, on every site that uses it. A browser that cannot load the challenge says so.

These values are returned by `/api/config` and are not secrets. `PUBLIC_SENTRY_DSN` is intentionally public, but server credentials, API keys, and admin keys must never be placed in `PUBLIC_*` variables. The browser bootstrap loads this endpoint before using API/WebSocket URLs.

`/api/config` uses `Cache-Control: private, max-age=60, must-revalidate` so deployment overrides are not stuck behind a long CDN cache. The response also includes non-secret build identity: `version`, `commit`, and `environment`.

## Docker Compose

### Local or single-host build

```bash
git clone https://github.com/spooled-cloud/spooled-dashboard.git
cd spooled-dashboard
cp .env.example .env
# Edit .env as needed.
docker compose up -d --build
```

`docker-compose.yml` builds the local image and publishes the dashboard at `http://localhost:4321` by default.

### Production image with Cloudflare Tunnel

`docker-compose.prod.yml` runs the published dashboard image and a `cloudflared` sidecar. It requires `CLOUDFLARE_TUNNEL_TOKEN` and does not publish the dashboard port to the host.

The dashboard stack has no busybox/alpine one-shot init containers. Backend self-hosting is documented in `spooled-backend` (`docker-compose.prod.yml`, `docs/guides/deployment.md` **Zero-touch init**, and `docs/guides/production-host-portainer.md`).

```bash
cp .env.example .env
# Set CLOUDFLARE_TUNNEL_TOKEN and any runtime overrides.
docker compose -f docker-compose.prod.yml up -d
```

Configure the tunnel route to send the public hostname to `http://dashboard:4321`.

#### Production Compose notes

Use a dedicated Compose project name (for example `spooled-dashboard`). Keep secrets in a host `.env` (mode `600`) or Portainer stack env — never commit them. Prefer an immutable image tag/digest for dashboard rollbacks; `main` also publishes `latest`.

On shared Docker hosts, do not stop or remove unrelated stacks. Health checks should probe `http://127.0.0.1:4321/api/config` (explicit IPv4). If using Portainer, prefer a stable bind path or Web editor over ephemeral Git checkout directories that some Portainer installs delete after deploy. See also `spooled-backend/docs/guides/production-host-portainer.md` for Git-stack behavior.

## Docker build context

`.dockerignore` keeps `node_modules`, `dist`, `.astro`, `.env*`, test output, `.git`, docs and deployment files out of the build context. The image runs `npm ci` and `npm run build` itself, so host-built dependencies or output are never copied in, and local `.env` files cannot end up in an image layer.

## Docker without Compose

```bash
docker build -t spooled-dashboard:latest .

# Runtime PUBLIC_* values are served by GET /api/config and loaded by
# RuntimeConfigBootstrap on every page. Rebuild is still required for client
# bundle changes; env alone updates API/WS URLs and feature flags.
docker run -d \
  --name spooled-dashboard \
  -p 4321:4321 \
  -e PUBLIC_API_URL=https://api.spooled.cloud \
  -e PUBLIC_WS_URL=wss://api.spooled.cloud \
  spooled-dashboard:latest
```

Published images are available from GitHub Container Registry:

```bash
docker pull ghcr.io/spooled-cloud/spooled-dashboard:latest
```

`main` publishes `latest` and a commit-SHA tag. A pushed `v*` Git tag publishes that version tag and refreshes `latest` only after the repository checks and production build pass. The tag workflow also requires the tag without its `v` prefix to match `package.json`, top-level `package-lock.json.version`, and `package-lock.json.packages[""].version`.

## Kubernetes

The maintained Kustomize bases and overlays are under `k8s/`.

```bash
# Development overlay
kubectl apply -k k8s/overlays/development

# Production overlay
kubectl apply -k k8s/overlays/production
```

The development overlay sets `PUBLIC_API_URL=http://localhost:3000` and `PUBLIC_WS_URL=ws://localhost:3000`. `GET /api/config` hands these URLs to the browser, which calls the API and opens the WebSocket itself, so in-cluster names such as `*.svc.cluster.local` would not resolve there. Reach the dev backend and dashboard with port-forwards, then open `http://localhost:4321`:

```bash
kubectl -n spooled-dev port-forward svc/dev-spooled-backend 3000:80
kubectl -n spooled-dashboard-dev port-forward svc/spooled-dashboard-dev 4321:80
```

The development overlay has no Ingress. Behind one of your own, set `PUBLIC_API_URL` and `PUBLIC_WS_URL` to the public API URLs instead.

The production overlay currently configures:

- 3 initial replicas
- HPA range of 3–20 replicas
- CPU target of 70% and memory target of 80%
- requests of 200m CPU / 256Mi memory
- limits of 1000m CPU / 1Gi memory
- non-root user `1001`, dropped Linux capabilities, and a read-only root filesystem

To deploy an immutable image tag without permanently editing the checked-in overlay, copy the entire `k8s/` tree so the overlay's `../../base` reference remains valid. Set `RELEASE_TAG` to an existing GHCR tag; `v0.1.76` is an example:

```bash
RELEASE_TAG=v0.1.76
rm -rf /tmp/spooled-dashboard-k8s
cp -R k8s /tmp/spooled-dashboard-k8s
cd /tmp/spooled-dashboard-k8s/overlays/production
kustomize edit set image ghcr.io/spooled-cloud/spooled-dashboard=ghcr.io/spooled-cloud/spooled-dashboard:${RELEASE_TAG}
kubectl apply -k .
```

The Deployment optionally reads `spooled-dashboard-secrets`. If Sentry is enabled, create the Secret from your secret manager or use `k8s/base/secrets.yaml.template` as a local template. Never commit the populated file.

## Direct Node deployment

```bash
npm ci
npm run build
HOST=0.0.0.0 PORT=4321 NODE_ENV=production node ./scripts/serve.mjs
```

Use a process supervisor and reverse proxy in production. `scripts/serve.mjs` stops the server on `SIGTERM` after it has finished the open answers; the container starts it the same way.

## Reverse proxy

The server redirects a request to HTTPS when the proxy marks it `X-Forwarded-Proto: http` (301 to `https://<host>/<path>?<query>`). The target host is the one the request itself names in its `Host` header (Cloudflare Tunnel, Caddy and ingress-nginx pass the original `Host` through). It must be a bare `hostname[:port]`; anything else (a scheme, path, userinfo, spaces) is answered with `400`. That is a syntax check, not an allowlist: a request with `Host: other.example` is redirected to `https://other.example/`, so the redirect only ever sends a client where it said it was going, and the `301` is `Cache-Control: no-store`. Nothing is hard-coded, so self-hosted domains work unchanged. `X-Forwarded-Host` is ignored unless `Host` is missing, because a client can send it and nothing in front of the server guarantees otherwise. If your proxy rewrites `Host` to an internal name, make the proxy set `X-Forwarded-Host` to the public name (overwriting any value the client sent) and set `TRUST_FORWARDED_HOST=true` (both Compose files pass it through; for Kubernetes add it to the ConfigMap) so the server prefers that header. A proxy that passes a client-supplied `X-Forwarded-Host` through should strip it. Prefer also redirecting HTTP to HTTPS at the proxy or CDN edge.

Proxy HTTP traffic to port `4321`. The dashboard's WebSocket connection goes directly to `PUBLIC_WS_URL`, not through the dashboard server, unless both services intentionally share a proxy hostname.

Example Caddy configuration:

```caddyfile
dashboard.example.com {
    reverse_proxy 127.0.0.1:4321

    header {
        X-Content-Type-Options "nosniff"
        Referrer-Policy "strict-origin-when-cross-origin"
    }
}
```

The dashboard sends its own `Content-Security-Policy`, made from the variables above. A proxy that adds scripts to the pages (an analytics beacon, for example) is refused by it: see [Security Configuration](SECURITY.md).

## Health checks

Use the runtime configuration endpoint for an application-level check:

```bash
curl --fail http://localhost:4321/api/config
```

The Dockerfile and Compose health checks probe `http://127.0.0.1:4321/api/config` with Node's HTTP client (explicit IPv4). Do not use `localhost` — Alpine `wget` may resolve it to IPv6 `::1` while the server binds IPv4 `0.0.0.0`, which falsely marks a healthy container unhealthy. Kubernetes liveness/readiness probes use path `/api/config`.

## CI and releases

`.github/workflows/ci.yml` currently performs:

1. format check, ESLint, Astro type checking, and Vitest
2. a tag-only consistency check across all release version fields
3. production build and `dist/` artifact upload
4. a non-blocking Trivy filesystem scan (`exit-code: 0`)
5. multi-architecture GHCR publishing on `main`
6. versioned GHCR publishing for `v*` tags only after checks and the build pass

Main-branch publishing remains independent of the tag-only version assertion. A tag does not deploy the image to a host or Kubernetes cluster; it only builds and publishes the image.

### Release and deployment evidence checklist

This checklist is advisory evidence tracking. Items may be marked `N/A`, or an exception may be recorded with an owner and rationale; completing it is not release or deployment authorization. A mismatch among values that identify the **same artifact** is not an advisory exception: it is a release error and must be corrected before image publication.

#### Select and synchronize the release

- [ ] Record `RELEASE_VERSION`, `RELEASE_TAG=v${RELEASE_VERSION}`, the intended branch, and release commit; confirm the tag is unused and the tree is clean and synced.
- [ ] Set `package.json.version` to `RELEASE_VERSION`.
- [ ] Regenerate `package-lock.json` and confirm both root metadata fields match: top-level `version` and `packages[""].version`.
- [ ] Search documentation, deployment examples, and release labels for stale versions.
- [ ] Confirm `RELEASE_TAG` without `v` and all three manifest/lock values are identical. CI enforces this on tag pushes.

#### Validate and publish

- [ ] Run `npm run format:check`, `npm run lint`, `npm run type-check`, `npm run test`, and `npm run build`; record the local commands and CI run.
- [ ] Confirm no secrets, populated `.env` files, or generated local artifacts are staged.
- [ ] Create the tag on the validated commit and confirm `git rev-parse "${RELEASE_TAG}^{}"` resolves to that commit.
- [ ] Record the successful release workflow and the immutable multi-architecture GHCR digest for `ghcr.io/spooled-cloud/spooled-dashboard:${RELEASE_TAG}`.
- [ ] Confirm tag, source commit, image tag, and image digest identify the same artifact. Do not use `latest` as release identity.

Example preparation for the next release (`v0.1.77` is illustrative; select an unused value):

```bash
npm version 0.1.77 --no-git-tag-version
npm run format:check
npm run lint
npm run type-check
npm run test
npm run build
git add package.json package-lock.json
git commit -m "chore(release): v0.1.77"
RELEASE_TAG=v0.1.77
git tag "${RELEASE_TAG}"
git push origin "${RELEASE_TAG}"
```

#### Deploy separately

- [ ] Record the target environment, operator/provider deployment ID, deployment time, selected immutable tag or digest, and previous rollback digest.
- [ ] Confirm the host or Kubernetes workload resolves to the recorded digest. Publishing a tag/image is not deployment proof.
- [ ] Record rollout status and deployment history from the actual target.

#### Verify live production

- [ ] Verify deployment-provider or cluster provenance connects the live workload to the intended commit and image digest.
- [ ] Check `/` and `/api/config` as application-health/configuration checks, not as version proof.
- [ ] Verify at least one release-specific live behavior or content marker in a clean browser session.
- [ ] Confirm the browser-visible API/WebSocket configuration and relevant security headers match the target environment.
- [ ] Record observation time and keep source, tag, artifact, deployment, and live-production claims separate.
- [ ] Record unresolved checks as explicit exceptions; do not describe an unproven deployment as live.

#### Close out

- [ ] Confirm rollback can select the previous immutable digest or tag.
- [ ] Update dated operational documentation only from recorded deployment and live evidence.

## Rollback

For Docker, recreate the container with a known immutable version tag. For Kubernetes:

```bash
kubectl rollout history deployment/spooled-dashboard -n spooled-dashboard
kubectl rollout undo deployment/spooled-dashboard -n spooled-dashboard
```

If the overlay changed the Deployment name or namespace, use the rendered name shown by `kubectl get deployments -A`.

## Troubleshooting

```bash
# Container logs
docker logs spooled-dashboard

# Runtime configuration (contains public values only)
curl --fail http://localhost:4321/api/config

# Kubernetes status
kubectl get pods -n spooled-dashboard
kubectl describe deployment spooled-dashboard -n spooled-dashboard
```

If the UI cannot reach the API, verify the browser-visible value from `/api/config`, backend CORS settings, HTTPS/WSS origin compatibility, and network access from the user's browser. Kubernetes-internal service names are not reachable from an external browser.
