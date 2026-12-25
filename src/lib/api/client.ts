/**
 * API Client for Spooled Backend
 *
 * Provides a centralized client for all API requests with:
 * - Automatic authentication header injection
 * - Recovery on 401 errors when another tab has signed in again
 * - Organization context handling
 * - Type-safe request/response handling
 * - Error handling and retry logic
 */

import { getApiUrl, DEFAULT_HEADERS, HTTP_STATUS } from '@/lib/constants/api';
import { REQUEST_TIMEOUT_MS, startTimeLimit, timeLimitMessage } from './time-limit';

/** `Retry-After` in milliseconds; the API sends whole seconds. */
function retryAfterMs(headers: Headers): number | undefined {
  const seconds = Number(headers.get('retry-after') ?? NaN);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : undefined;
}

export class APIError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, unknown>,
    /** How long the API asks to wait before the next try (`Retry-After`). */
    public retryAfterMs?: number
  ) {
    super(message);
    this.name = 'APIError';
  }

  static async fromResponse(response: Response): Promise<APIError> {
    let body: {
      code?: string;
      error?: string;
      message?: string;
      details?: Record<string, unknown>;
      resource?: string;
      current?: number;
      limit?: number;
    } | null = null;
    try {
      body = await response.json();
    } catch {
      // Response body is not JSON
    }

    const code =
      body?.code ||
      (typeof body?.error === 'string'
        ? body.error.toUpperCase().replace(/\s+/g, '_')
        : undefined) ||
      'UNKNOWN_ERROR';

    const details: Record<string, unknown> = { ...(body?.details || {}) };
    if (body?.resource !== undefined) details.resource = body.resource;
    if (body?.current !== undefined) details.current = body.current;
    if (body?.limit !== undefined) details.limit = body.limit;

    return new APIError(
      response.status,
      code,
      body?.message || `HTTP Error: ${response.status}`,
      Object.keys(details).length > 0 ? details : undefined,
      retryAfterMs(response.headers)
    );
  }

  isUnauthorized(): boolean {
    return this.status === HTTP_STATUS.UNAUTHORIZED;
  }

  isForbidden(): boolean {
    return this.status === HTTP_STATUS.FORBIDDEN;
  }

  isNotFound(): boolean {
    return this.status === HTTP_STATUS.NOT_FOUND;
  }

  isValidationError(): boolean {
    return (
      this.status === HTTP_STATUS.UNPROCESSABLE_ENTITY ||
      this.status === HTTP_STATUS.BAD_REQUEST ||
      this.code === 'VALIDATION_ERROR'
    );
  }

  isRateLimited(): boolean {
    return this.status === HTTP_STATUS.TOO_MANY_REQUESTS;
  }

  isQuotaExceeded(): boolean {
    return (
      this.code === 'QUOTA_EXCEEDED' ||
      this.code === 'LIMIT_EXCEEDED' ||
      (this.status === HTTP_STATUS.TOO_MANY_REQUESTS &&
        typeof this.message === 'string' &&
        /limit reached/i.test(this.message))
    );
  }

  isServerError(): boolean {
    return this.status >= 500;
  }
}

export class NetworkError extends Error {
  constructor(message = 'Network request failed') {
    super(message);
    this.name = 'NetworkError';
  }
}

/** No complete answer within the time limit. Whether the server did the work is unknown. */
export class RequestTimeoutError extends NetworkError {
  constructor(message: string) {
    super(message);
    this.name = 'RequestTimeoutError';
  }
}

interface RequestOptions extends RequestInit {
  params?: Record<string, string | number | boolean | undefined>;
  skipAuth?: boolean;
  /** Longest wait for the complete answer; `REQUEST_TIMEOUT_MS` when left out. */
  timeoutMs?: number;
}

/** What a reading call takes: the signal that ends it when nobody waits for the answer. */
export interface ReadOptions {
  signal?: AbortSignal;
}

class APIClient {
  private getBaseUrl: () => string;
  private getToken: (() => string | null) | null = null;
  private recoverSession: (() => Promise<void>) | null = null;

  constructor(baseUrlOrGetter: string | (() => string) = getApiUrl) {
    // Support both static URL and getter function for runtime config
    this.getBaseUrl =
      typeof baseUrlOrGetter === 'function' ? baseUrlOrGetter : () => baseUrlOrGetter;
  }

  /**
   * Set token getter function
   */
  setTokenGetter(getter: () => string | null) {
    this.getToken = getter;
  }

  /**
   * Set what to do when the API refuses the token: resolve when there is a new one to use,
   * reject when the session is over.
   */
  setSessionRecovery(handler: () => Promise<void>) {
    this.recoverSession = handler;
  }

  /**
   * Build URL with query parameters
   */
  private buildUrl(
    endpoint: string,
    params?: Record<string, string | number | boolean | undefined>
  ): string {
    const url = new URL(`${this.getBaseUrl()}${endpoint}`);
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined) {
          url.searchParams.append(key, String(value));
        }
      });
    }
    return url.toString();
  }

  /**
   * Get headers for request
   */
  private getHeaders(skipAuth: boolean = false): HeadersInit {
    const headers: HeadersInit = { ...DEFAULT_HEADERS };

    if (!skipAuth && this.getToken) {
      const token = this.getToken();
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
    }

    return headers;
  }

  /**
   * Make HTTP request
   */
  async request<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
    return (await this.requestWithHeaders<T>(endpoint, options)).data;
  }

  /**
   * Make HTTP request and keep the response headers next to the body.
   *
   * Headers are what the JSON array endpoints use for paging (`X-Has-More`). A browser only
   * hands a cross-origin page the headers the API lists in `Access-Control-Expose-Headers`,
   * so a header that is not exposed (yet) reads as `null`: callers must treat it as optional.
   */
  async requestWithHeaders<T>(
    endpoint: string,
    options: RequestOptions = {}
  ): Promise<{ data: T; headers: Headers }> {
    const { params, skipAuth, timeoutMs = REQUEST_TIMEOUT_MS, ...fetchOptions } = options;
    const limit = startTimeLimit(timeoutMs, fetchOptions.signal);
    fetchOptions.signal = limit.signal;
    const sentToken = skipAuth ? null : (this.getToken?.() ?? null);

    try {
      const response = await fetch(this.buildUrl(endpoint, params), {
        ...fetchOptions,
        headers: {
          ...this.getHeaders(skipAuth),
          ...fetchOptions.headers,
        },
      });

      // Handle 401 Unauthorized: send the request again if there is a newer token
      if (response.status === HTTP_STATUS.UNAUTHORIZED && !skipAuth && this.recoverSession) {
        try {
          // An answer to an old token says nothing about one that has replaced it since.
          const replaced = this.getToken?.() ?? null;
          if (!replaced || replaced === sentToken) await this.recoverSession();
          // Retry the request with new token
          const retryResponse = await fetch(this.buildUrl(endpoint, params), {
            ...fetchOptions,
            headers: {
              ...this.getHeaders(skipAuth),
              ...fetchOptions.headers,
            },
          });
          return await this.handleResponse<T>(retryResponse);
        } catch {
          // The session is over, throw original error
          throw await APIError.fromResponse(response);
        }
      }

      return await this.handleResponse<T>(response);
    } catch (error) {
      if (limit.expired()) {
        throw new RequestTimeoutError(timeLimitMessage(timeoutMs, fetchOptions.method));
      }
      if (error instanceof APIError) {
        throw error;
      }
      if (error instanceof TypeError) {
        throw new NetworkError();
      }
      throw error;
    } finally {
      limit.done();
    }
  }

  /**
   * Handle response
   */
  private async handleResponse<T>(response: Response): Promise<{ data: T; headers: Headers }> {
    if (!response.ok) {
      throw await APIError.fromResponse(response);
    }

    // Handle 204 No Content
    if (response.status === HTTP_STATUS.NO_CONTENT) {
      return { data: undefined as T, headers: response.headers };
    }

    return { data: (await response.json()) as T, headers: response.headers };
  }

  /**
   * GET request
   */
  get<T>(
    endpoint: string,
    params?: Record<string, string | number | boolean | undefined>,
    options?: RequestOptions
  ): Promise<T> {
    return this.request<T>(endpoint, { method: 'GET', params, ...options });
  }

  /**
   * GET request that also returns the response headers (see `requestWithHeaders`)
   */
  getWithHeaders<T>(
    endpoint: string,
    params?: Record<string, string | number | boolean | undefined>,
    options?: RequestOptions
  ): Promise<{ data: T; headers: Headers }> {
    return this.requestWithHeaders<T>(endpoint, { method: 'GET', params, ...options });
  }

  /**
   * POST request
   */
  post<T>(endpoint: string, data?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'POST',
      body: data ? JSON.stringify(data) : undefined,
      ...options,
    });
  }

  /**
   * PUT request
   */
  put<T>(endpoint: string, data?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'PUT',
      body: data ? JSON.stringify(data) : undefined,
      ...options,
    });
  }

  /**
   * PATCH request
   */
  patch<T>(endpoint: string, data?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'PATCH',
      body: data ? JSON.stringify(data) : undefined,
      ...options,
    });
  }

  /**
   * DELETE request
   */
  delete<T>(endpoint: string, options?: RequestOptions): Promise<T> {
    return this.request<T>(endpoint, { method: 'DELETE', ...options });
  }
}

// Export singleton instance
export const apiClient = new APIClient();
