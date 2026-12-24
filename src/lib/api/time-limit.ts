/**
 * Time limit for requests. `fetch` has none: a server that accepts a connection and never
 * answers left skeleton rows on the page for ever, with Refresh disabled because the request
 * was still running.
 */

/** Longest wait for a complete answer. The slowest API routes answer within a few seconds. */
export const REQUEST_TIMEOUT_MS = 30_000;

export interface TimeLimit {
  /** For `fetch`: aborts when the limit is reached or when the caller's own signal aborts. */
  signal: AbortSignal;
  expired: () => boolean;
  /** Call when the answer, body included, has been read. */
  done: () => void;
}

export function startTimeLimit(ms: number, caller?: AbortSignal | null): TimeLimit {
  const controller = new AbortController();
  let expired = false;
  const abortWithCaller = () => controller.abort(caller?.reason);
  const timer = setTimeout(() => {
    expired = true;
    controller.abort();
  }, ms);
  if (caller?.aborted) abortWithCaller();
  else caller?.addEventListener('abort', abortWithCaller, { once: true });

  return {
    signal: controller.signal,
    expired: () => expired,
    done: () => {
      clearTimeout(timer);
      caller?.removeEventListener('abort', abortWithCaller);
    },
  };
}

/** The message for a request that ran into the limit. */
export function timeLimitMessage(ms: number, method = 'GET'): string {
  const waited = `The server did not answer within ${Math.round(ms / 1000)} seconds.`;
  // Nobody knows whether the server did the work: repeating it blindly could do it twice.
  return /^(GET|HEAD)$/i.test(method)
    ? waited
    : `${waited} The change may have been made all the same: check before you repeat it.`;
}
