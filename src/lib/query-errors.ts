import { APIError } from '@/lib/api/client';

/**
 * The API itself says that the object does not exist. A proxy that answers 404 while the API
 * restarts sends no such code, and says nothing about the object.
 */
export function isNotFoundAnswer(error: unknown): boolean {
  return error instanceof APIError && error.isNotFound() && error.code === 'NOT_FOUND';
}
