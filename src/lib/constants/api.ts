/**
 * API Constants and Configuration
 *
 * API_BASE_URL and WS_BASE_URL are loaded at runtime from /api/config
 * to support per-deployment configuration without rebuilding the image.
 */

import { getApiUrl, getWsUrl } from '@/lib/config/runtime';

// Re-export the getter functions for dynamic access
export { getApiUrl, getWsUrl };

// Legacy constants - these evaluate at import time and may use defaults
// Prefer using getApiUrl()/getWsUrl() directly for dynamic values
export const API_BASE_URL = 'https://api.spooled.cloud'; // Default fallback
export const WS_BASE_URL = 'wss://api.spooled.cloud'; // Default fallback

/** An id or a name as one path segment: `/`, `?` and `#` in it must not change the path. */
const segment = (value: string) => encodeURIComponent(value);

export const API_ENDPOINTS = {
  // Authentication
  AUTH: {
    LOGIN: '/api/v1/auth/login',
    REFRESH: '/api/v1/auth/refresh',
    LOGOUT: '/api/v1/auth/logout',
    ME: '/api/v1/auth/me',
    VALIDATE: '/api/v1/auth/validate',
    EMAIL_START: '/api/v1/auth/email/start',
    EMAIL_VERIFY: '/api/v1/auth/email/verify',
  },

  // Dashboard
  DASHBOARD: '/api/v1/dashboard',

  // Jobs
  JOBS: {
    LIST: '/api/v1/jobs',
    CREATE: '/api/v1/jobs',
    GET: (id: string) => `/api/v1/jobs/${segment(id)}`,
    DELETE: (id: string) => `/api/v1/jobs/${segment(id)}`, // Also used for cancel
    RETRY: (id: string) => `/api/v1/jobs/${segment(id)}/retry`,
    PRIORITY: (id: string) => `/api/v1/jobs/${segment(id)}/priority`,
    DEPENDENCIES: (id: string) => `/api/v1/jobs/${segment(id)}/dependencies`,
    HISTORY: (id: string) => `/api/v1/jobs/${segment(id)}/history`,
    STATS: '/api/v1/jobs/stats',
    STATUS: '/api/v1/jobs/status', // GET with ?ids=... for batch lookup
    BULK: '/api/v1/jobs/bulk',
    DLQ: '/api/v1/jobs/dlq',
    DLQ_RETRY: '/api/v1/jobs/dlq/retry',
    DLQ_PURGE: '/api/v1/jobs/dlq/purge',
  },

  // Realtime Endpoints
  EVENTS: {
    JOBS: (id: string) => `/api/v1/events/jobs/${segment(id)}`,
    QUEUES: (name: string) => `/api/v1/events/queues/${segment(name)}`,
    ALL: '/api/v1/events',
  },

  // Queues
  QUEUES: {
    LIST: '/api/v1/queues',
    CREATE: (name: string) => `/api/v1/queues/${segment(name)}/config`,
    GET: (name: string) => `/api/v1/queues/${segment(name)}`,
    UPDATE: (name: string) => `/api/v1/queues/${segment(name)}/config`,
    DELETE: (name: string) => `/api/v1/queues/${segment(name)}`,
    STATS: (name: string) => `/api/v1/queues/${segment(name)}/stats`,
    PAUSE: (name: string) => `/api/v1/queues/${segment(name)}/pause`,
    RESUME: (name: string) => `/api/v1/queues/${segment(name)}/resume`,
    // Note: Queue purge not available. Use Jobs DLQ purge instead.
  },

  // Workers
  WORKERS: {
    LIST: '/api/v1/workers',
    REGISTER: '/api/v1/workers/register',
    GET: (id: string) => `/api/v1/workers/${segment(id)}`,
    HEARTBEAT: (id: string) => `/api/v1/workers/${segment(id)}/heartbeat`,
    DEREGISTER: (id: string) => `/api/v1/workers/${segment(id)}/deregister`,
  },

  // Workflows
  WORKFLOWS: {
    LIST: '/api/v1/workflows',
    CREATE: '/api/v1/workflows',
    GET: (id: string) => `/api/v1/workflows/${segment(id)}`,
    CANCEL: (id: string) => `/api/v1/workflows/${segment(id)}/cancel`,
    RETRY: (id: string) => `/api/v1/workflows/${segment(id)}/retry`,
  },

  // Schedules
  SCHEDULES: {
    LIST: '/api/v1/schedules',
    CREATE: '/api/v1/schedules',
    GET: (id: string) => `/api/v1/schedules/${segment(id)}`,
    UPDATE: (id: string) => `/api/v1/schedules/${segment(id)}`,
    DELETE: (id: string) => `/api/v1/schedules/${segment(id)}`,
    TRIGGER: (id: string) => `/api/v1/schedules/${segment(id)}/trigger`,
    PAUSE: (id: string) => `/api/v1/schedules/${segment(id)}/pause`,
    RESUME: (id: string) => `/api/v1/schedules/${segment(id)}/resume`,
    HISTORY: (id: string) => `/api/v1/schedules/${segment(id)}/history`,
  },

  // API Keys
  API_KEYS: {
    LIST: '/api/v1/api-keys',
    CREATE: '/api/v1/api-keys',
    GET: (id: string) => `/api/v1/api-keys/${segment(id)}`,
    UPDATE: (id: string) => `/api/v1/api-keys/${segment(id)}`,
    REVOKE: (id: string) => `/api/v1/api-keys/${segment(id)}`,
  },

  // Outgoing Webhooks (notification configuration)
  WEBHOOKS: {
    LIST: '/api/v1/outgoing-webhooks',
    CREATE: '/api/v1/outgoing-webhooks',
    GET: (id: string) => `/api/v1/outgoing-webhooks/${segment(id)}`,
    UPDATE: (id: string) => `/api/v1/outgoing-webhooks/${segment(id)}`,
    DELETE: (id: string) => `/api/v1/outgoing-webhooks/${segment(id)}`,
    TEST: (id: string) => `/api/v1/outgoing-webhooks/${segment(id)}/test`,
    DELIVERIES: (id: string) => `/api/v1/outgoing-webhooks/${segment(id)}/deliveries`,
    RETRY_DELIVERY: (id: string, deliveryId: string) =>
      `/api/v1/outgoing-webhooks/${segment(id)}/retry/${segment(deliveryId)}`,
  },

  // Incoming webhooks (requests Spooled received on /webhooks/{org_id}/custom)
  INBOUND_WEBHOOKS: {
    DELIVERIES: '/api/v1/webhooks/deliveries',
  },

  // Organizations
  ORGANIZATIONS: {
    LIST: '/api/v1/organizations',
    CREATE: '/api/v1/organizations',
    USAGE: '/api/v1/organizations/usage',
    GET: (id: string) => `/api/v1/organizations/${segment(id)}`,
    UPDATE: (id: string) => `/api/v1/organizations/${segment(id)}`,
    DELETE: (id: string) => `/api/v1/organizations/${segment(id)}`,
    BILLING_EMAIL_VERIFICATION: '/api/v1/organizations/billing-email/verification',
    BILLING_EMAIL_VERIFY: '/api/v1/organizations/billing-email/verify',
    WEBHOOK_TOKEN: '/api/v1/organizations/webhook-token',
    REGENERATE_WEBHOOK_TOKEN: '/api/v1/organizations/webhook-token/regenerate',
  },

  // Platform administration (X-Admin-Key)
  ADMIN: {
    ORGANIZATIONS: '/api/v1/admin/organizations',
    ORGANIZATION: (id: string) => `/api/v1/admin/organizations/${segment(id)}`,
    API_KEYS: (orgId: string) => `/api/v1/admin/organizations/${segment(orgId)}/api-keys`,
    RESET_USAGE: (orgId: string) => `/api/v1/admin/organizations/${segment(orgId)}/reset-usage`,
    STATS: '/api/v1/admin/stats',
    PLANS: '/api/v1/admin/plans',
  },

  // Billing
  BILLING: {
    STATUS: '/api/v1/billing/status',
    PORTAL: '/api/v1/billing/portal',
  },

  // Health
  HEALTH: {
    CHECK: '/health',
    LIVE: '/health/live',
    READY: '/health/ready',
    METRICS: '/metrics',
  },

  // Real-time
  REALTIME: {
    WS: '/api/v1/ws',
    EVENTS: '/api/v1/events',
  },
} as const;

export const DEFAULT_HEADERS = {
  'Content-Type': 'application/json',
} as const;

export const HTTP_STATUS = {
  OK: 200,
  CREATED: 201,
  NO_CONTENT: 204,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  UNPROCESSABLE_ENTITY: 422,
  TOO_MANY_REQUESTS: 429,
  INTERNAL_SERVER_ERROR: 500,
} as const;
