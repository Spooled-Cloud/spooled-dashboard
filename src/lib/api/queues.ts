/**
 * Queues API
 *
 * Handles API calls for queue operations with response transformation
 * from backend format to frontend expected format.
 */

import { apiClient, type ReadOptions } from './client';
import { API_ENDPOINTS } from '@/lib/constants/api';
import type { Queue, QueueStats, CreateQueueRequest } from '@/lib/types';
import { fetchPagesWithHasMore } from './paging';
import { timeoutMsToSeconds } from './timeout';

// Backend response types (match actual API response)
interface BackendQueueConfig {
  id: string;
  organization_id: string;
  queue_name: string;
  max_retries: number;
  default_timeout: number;
  rate_limit?: number;
  enabled: boolean;
  settings: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

interface BackendQueueConfigSummary {
  queue_name: string;
  max_retries: number;
  default_timeout: number;
  rate_limit?: number;
  enabled: boolean;
}

interface BackendQueueStats {
  queue_name: string;
  pending_jobs: number;
  processing_jobs: number;
  completed_jobs_24h: number;
  failed_jobs_24h: number;
  /**
   * Total dead-lettered jobs in the queue. Reported by backend >= 0.1.121; older
   * backends (0.1.120) omit it, which must stay "unknown" rather than become 0.
   */
  deadletter_jobs?: number;
  avg_processing_time_ms?: number;
  max_job_age_seconds?: number;
  active_workers: number;
}

interface BackendPauseResponse {
  queue_name: string;
  paused: boolean;
  paused_at: string;
  reason?: string;
}

interface BackendResumeResponse {
  queue_name: string;
  resumed: boolean;
  paused_duration_secs: number;
}

/**
 * Transform backend QueueConfig to frontend Queue type
 */
function transformQueueConfig(backend: BackendQueueConfig): Queue {
  // Check if queue is paused from settings
  const isPaused =
    !backend.enabled ||
    Boolean(backend.settings && (backend.settings as { paused?: boolean }).paused);
  // A queue that exists only through its jobs has no stored configuration. The API answers with
  // the defaults and the time of the request, which is not when the queue was created.
  const isImplicit = (backend.settings as { implicit?: boolean })?.implicit === true;

  return {
    name: backend.queue_name,
    organization_id: backend.organization_id,
    description: (backend.settings as { description?: string })?.description,
    // Stored but unenforced settings: passed through as stored, never defaulted.
    concurrency: (backend.settings as { concurrency?: number })?.concurrency,
    max_retries: backend.max_retries,
    retry_delay_ms: (backend.settings as { retry_delay_ms?: number })?.retry_delay_ms,
    backoff_multiplier: (backend.settings as { backoff_multiplier?: number })?.backoff_multiplier,
    max_retry_delay_ms: (backend.settings as { max_retry_delay_ms?: number })?.max_retry_delay_ms,
    job_timeout_ms: backend.default_timeout * 1000, // Convert seconds to ms
    paused: isPaused,
    created_at: isImplicit ? '' : backend.created_at,
    updated_at: isImplicit ? '' : backend.updated_at,
  };
}

/**
 * Transform backend QueueConfigSummary to frontend Queue type (partial).
 * The summary carries no settings, so concurrency / retry delay / backoff stay undefined.
 */
function transformQueueSummary(backend: BackendQueueConfigSummary): Queue {
  return {
    name: backend.queue_name,
    organization_id: '',
    max_retries: backend.max_retries,
    job_timeout_ms: backend.default_timeout * 1000,
    paused: !backend.enabled,
    created_at: '',
    updated_at: '',
  };
}

/**
 * Transform backend QueueStats to frontend QueueStats type
 */
function transformQueueStats(backend: BackendQueueStats): QueueStats {
  return {
    name: backend.queue_name,
    pending: backend.pending_jobs,
    processing: backend.processing_jobs,
    completed: backend.completed_jobs_24h,
    failed: backend.failed_jobs_24h,
    // Left undefined when the backend does not report it: the UI shows a dash, not a 0.
    deadletter: backend.deadletter_jobs,
    active_workers: backend.active_workers,
    jobs_per_second:
      backend.avg_processing_time_ms && backend.avg_processing_time_ms > 0
        ? 1000 / backend.avg_processing_time_ms
        : 0,
    avg_processing_time_ms: backend.avg_processing_time_ms ?? 0,
  };
}

export interface UpdateQueueRequest {
  description?: string;
  concurrency?: number;
  max_retries?: number;
  retry_delay_ms?: number;
  backoff_multiplier?: number;
  max_retry_delay_ms?: number;
  job_timeout_ms?: number;
}

/**
 * Transform frontend UpdateQueueRequest to backend format
 */
function transformUpdateRequest(
  name: string,
  data: UpdateQueueRequest
): {
  queue_name: string;
  max_retries?: number;
  default_timeout?: number;
  settings?: Record<string, unknown>;
} {
  const settings: Record<string, unknown> = {};

  if (data.description !== undefined) settings.description = data.description;
  if (data.concurrency !== undefined) settings.concurrency = data.concurrency;
  if (data.retry_delay_ms !== undefined) settings.retry_delay_ms = data.retry_delay_ms;
  if (data.backoff_multiplier !== undefined) settings.backoff_multiplier = data.backoff_multiplier;
  if (data.max_retry_delay_ms !== undefined) settings.max_retry_delay_ms = data.max_retry_delay_ms;

  return {
    queue_name: name, // Required by backend UpsertQueueConfigRequest
    max_retries: data.max_retries,
    // Whole seconds only. 1500 ms must not be stored as 1 second, and 0 must
    // not be dropped (that used to leave the old timeout in place with no error).
    default_timeout:
      data.job_timeout_ms !== undefined ? timeoutMsToSeconds(data.job_timeout_ms) : undefined,
    settings: Object.keys(settings).length > 0 ? settings : undefined,
  };
}

/** `limit` of one `GET /queues` page: the most the backend returns. */
export const QUEUES_PAGE_SIZE = 100;
/** Stop after this many pages (10,000 queues). */
const QUEUES_MAX_PAGES = 100;

export interface QueueList {
  queues: Queue[];
  /** False when the server has more queues than these. */
  complete: boolean;
}

export const queuesAPI = {
  /**
   * GET /api/v1/queues
   * Every queue, by name, page by page.
   */
  list: async (options?: ReadOptions): Promise<QueueList> => {
    const { rows, complete } = await fetchPagesWithHasMore(
      (limit, offset) =>
        apiClient.getWithHeaders<BackendQueueConfigSummary[]>(
          API_ENDPOINTS.QUEUES.LIST,
          { limit, offset },
          options
        ),
      (queue) => queue.queue_name,
      QUEUES_PAGE_SIZE,
      QUEUES_MAX_PAGES
    );
    return { queues: rows.map(transformQueueSummary), complete };
  },

  /**
   * PUT /api/v1/queues/{name}/config
   * Create a new queue (uses upsert endpoint)
   */
  create: async (data: CreateQueueRequest): Promise<Queue> => {
    const backendData = {
      queue_name: data.name,
      max_retries: data.max_retries ?? 3,
      // Omitted timeout keeps the 300s default. 0 and any non-multiple of 1000 ms
      // are an error, not a silent shorten or a swap for that default.
      default_timeout:
        data.job_timeout_ms === undefined ? 300 : timeoutMsToSeconds(data.job_timeout_ms),
      // Only settings the caller set: no invented concurrency / retry-delay defaults
      // (the backend stores but does not enforce them).
      settings: Object.fromEntries(
        (
          [
            ['description', data.description || undefined],
            ['concurrency', data.concurrency],
            ['retry_delay_ms', data.retry_delay_ms],
            ['backoff_multiplier', data.backoff_multiplier],
            ['max_retry_delay_ms', data.max_retry_delay_ms],
          ] as const
        ).filter(([, v]) => v !== undefined)
      ),
    };
    const response = await apiClient.put<BackendQueueConfig>(
      API_ENDPOINTS.QUEUES.CREATE(data.name),
      backendData
    );
    return transformQueueConfig(response);
  },

  /**
   * GET /api/v1/queues/{name}
   * Get queue details by name
   */
  get: async (name: string, options?: ReadOptions): Promise<Queue> => {
    const response = await apiClient.get<BackendQueueConfig>(
      API_ENDPOINTS.QUEUES.GET(name),
      undefined,
      options
    );
    return transformQueueConfig(response);
  },

  /**
   * PUT /api/v1/queues/{name}/config
   * Update queue configuration
   */
  update: async (name: string, data: UpdateQueueRequest): Promise<Queue> => {
    const backendData = transformUpdateRequest(name, data);
    const response = await apiClient.put<BackendQueueConfig>(
      API_ENDPOINTS.QUEUES.UPDATE(name),
      backendData
    );
    return transformQueueConfig(response);
  },

  /**
   * DELETE /api/v1/queues/{name}
   * Delete a queue. Optionally delete all jobs in the queue.
   * @param name Queue name to delete
   * @param deleteJobs If true, also delete all jobs in the queue
   */
  delete: (name: string, deleteJobs = false): Promise<void> => {
    const url = deleteJobs
      ? `${API_ENDPOINTS.QUEUES.DELETE(name)}?delete_jobs=true`
      : API_ENDPOINTS.QUEUES.DELETE(name);
    return apiClient.delete<void>(url);
  },

  /**
   * GET /api/v1/queues/{name}/stats
   * Get queue statistics
   */
  getStats: async (name: string, options?: ReadOptions): Promise<QueueStats> => {
    const response = await apiClient.get<BackendQueueStats>(
      API_ENDPOINTS.QUEUES.STATS(name),
      undefined,
      options
    );
    return transformQueueStats(response);
  },

  /**
   * POST /api/v1/queues/{name}/pause
   * Pause job processing for a queue
   */
  pause: async (name: string, reason?: string): Promise<Queue> => {
    const response = await apiClient.post<BackendPauseResponse>(
      API_ENDPOINTS.QUEUES.PAUSE(name),
      { reason } // Backend expects PauseQueueRequest with optional reason
    );
    // Return a partial Queue object representing the paused state
    return {
      name: response.queue_name,
      organization_id: '',
      max_retries: 3,
      job_timeout_ms: 300000,
      paused: response.paused,
      created_at: '',
      updated_at: '',
    };
  },

  /**
   * POST /api/v1/queues/{name}/resume
   * Resume job processing for a queue
   */
  resume: async (name: string): Promise<Queue> => {
    const response = await apiClient.post<BackendResumeResponse>(API_ENDPOINTS.QUEUES.RESUME(name));
    // Return a partial Queue object representing the resumed state
    return {
      name: response.queue_name,
      organization_id: '',
      max_retries: 3,
      job_timeout_ms: 300000,
      paused: !response.resumed,
      created_at: '',
      updated_at: '',
    };
  },
};
