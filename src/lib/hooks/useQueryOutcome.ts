/**
 * What a query means for the page that shows it.
 *
 * TanStack Query keeps the last `data` when a refetch fails and sets `error` next to it, so
 * `error` alone does not say that there is nothing to show. Pages that tested it first swapped
 * a loaded page, and every dialog open on it, for an error panel after one refused poll.
 *
 * Without any data it is the other way round: the next poll takes the error back while it runs,
 * and a page that polls a server which does not answer showed its message for seconds and
 * skeleton rows for the rest of the time.
 */

import { useEffect, useState } from 'react';
import { isNotFoundAnswer } from '@/lib/query-errors';

interface QueryResult {
  data: unknown;
  error: Error | null;
  isLoading: boolean;
  /** Failed fetches of this query; 0 for one that has just been opened. */
  errorUpdateCount: number;
}

export interface QueryOutcome {
  /** Replaces the content: nothing has been loaded, or the object is gone. */
  loadError: Error | null;
  /** Goes next to the content: it could not be brought up to date. */
  refreshError: Error | null;
  /** The first load. False while a failed one is repeated: its error stays on screen. */
  isLoading: boolean;
}

export function useQueryOutcome(query: QueryResult): QueryOutcome {
  const { data, error, isLoading, errorUpdateCount } = query;
  const [lastError, setLastError] = useState<Error | null>(null);
  useEffect(() => {
    if (error) setLastError(error);
  }, [error]);

  if (data === undefined) {
    const loadError = error ?? (isLoading && errorUpdateCount > 0 ? lastError : null);
    return { loadError, refreshError: null, isLoading: isLoading && !loadError };
  }
  if (isNotFoundAnswer(error)) return { loadError: error, refreshError: null, isLoading };
  return { loadError: null, refreshError: error, isLoading };
}
