# API Integration

## Configuration

Set the API URL in `.env`:

```env
PUBLIC_API_URL=https://api.spooled.cloud
PUBLIC_WS_URL=wss://api.spooled.cloud
```

## API Client

```typescript
import { apiClient } from '@/lib/api/client';

// GET request
const data = await apiClient.get('/api/v1/jobs');

// POST request
const result = await apiClient.post('/api/v1/jobs', { queue_name: 'emails', payload: {...} });

// With query params
const jobs = await apiClient.get('/api/v1/jobs', { status: 'pending' });

// The client also sends X-Organization-ID when an organization is selected.
```

## API Modules

```typescript
import { jobsAPI } from '@/lib/api/jobs';
import { queuesAPI } from '@/lib/api/queues';
import { workersAPI } from '@/lib/api/workers';

// Jobs
await jobsAPI.list({ status: ['deadletter', 'cancelled'], search: 'send_email' });
await jobsAPI.get('job_123');
await jobsAPI.retry('job_123');

// Queues
await queuesAPI.list();
await queuesAPI.pause('email');

// Workers
await workersAPI.list();
```

## React Query Hooks

```typescript
import { useQuery } from '@tanstack/react-query';
import { jobsAPI } from '@/lib/api/jobs';

function JobsList() {
  const { data, isLoading } = useQuery({
    queryKey: ['jobs'],
    queryFn: () => jobsAPI.list(),
  });

  if (isLoading) return <Skeleton />;
  return <div>{data?.data.map(job => ...)}</div>;
}
```

## Authentication

JWT authentication is automatic:

1. Login stores the short-lived access token in Zustand state; the refresh token is dropped.
2. Zustand persistence stores the access token in `localStorage`, where all tabs share it (`src/stores/session-storage.ts`).
3. The API client injects the bearer token and selected organization header.
4. A `401` takes over a newer session of the same organization that another tab stored, and repeats the request.
5. Without one, auth state is cleared and the tab goes to the login page.
6. A request ends after 30 seconds without an answer (`src/lib/api/time-limit.ts`).

REST endpoints accept the credential only in the `Authorization` header; `?api_key=` and `?token=` return `401`. Query-string credentials survive only on the four realtime routes (`/api/v1/ws`, `/api/v1/events`, `/api/v1/events/jobs/{id}`, `/api/v1/events/queues/{name}`), where browser `EventSource`/`WebSocket` cannot set headers.

```typescript
import { useAuthStore } from '@/stores/auth';

// `setAuth` takes the answer of POST /auth/login or /auth/email/verify (see LoginPage.tsx).
const { setAuth, logout, isAuthenticated } = useAuthStore();
```

## Realtime WebSocket

Connect after runtime config + auth are ready:

```
wss://api.spooled.cloud/api/v1/ws?token=<access_jwt>
```

Backend wire format (authoritative):

- Server events: `{ "type": "JobCreated", "data": { ... } }` (and other `RealtimeEvent` variants)
- Client commands: `{ "cmd": "Subscribe"|"Unsubscribe"|"Ping", "queue": "...", "job_id": "..." }`

The dashboard client normalizes events to `{ type: "job.created", channel, payload, timestamp }` and maps logical channels (`jobs`, `queue:name`, `job:id`) onto backend filters. SSE exists for job/queue polling helpers but is not the primary live path.

JWT query parameters must be redacted from logs and diagnostics.

## Error Handling

```typescript
import { APIError } from '@/lib/api/client';

try {
  await jobsAPI.create(data);
} catch (error) {
  if (error instanceof APIError) {
    if (error.isUnauthorized()) {
      /* 401 */
    }
    if (error.isNotFound()) {
      /* 404 */
    }
    if (error.isValidationError()) {
      /* 400 or 422 */
    }
  }
}
```

## Toast Notifications

```typescript
import { toast } from 'sonner';

toast.success('Job created');
toast.error('Failed to create job');
```

## Official SDKs

For programmatic access from your backend applications, use one of the official SDKs instead of the dashboard's internal API client:

| SDK         | Installation                                     | Docs                                                                     |
| ----------- | ------------------------------------------------ | ------------------------------------------------------------------------ |
| **Node.js** | `npm install @spooled/sdk`                       | [npm](https://www.npmjs.com/package/@spooled/sdk)                        |
| **Python**  | `pip install spooled`                            | [PyPI](https://pypi.org/project/spooled/)                                |
| **Go**      | `go get github.com/spooled-cloud/spooled-sdk-go` | [pkg.go.dev](https://pkg.go.dev/github.com/spooled-cloud/spooled-sdk-go) |
| **PHP**     | `composer require spooled-cloud/spooled`         | [Packagist](https://packagist.org/packages/spooled-cloud/spooled)        |

The dashboard's internal API client (`@/lib/api/*`) is designed specifically for the dashboard UI and includes React Query integration, auth state management, and UI-specific error handling.
