/**
 * The dashboard's "job type". The API has no such field: it lives in the payload as `job_type`,
 * so it needs a payload that is a JSON object.
 */

function isJsonObject(payload: unknown): payload is Record<string, unknown> {
  return payload !== null && typeof payload === 'object' && !Array.isArray(payload);
}

/** The type stored in a payload, or '' when there is none. */
export function jobTypeOf(payload: unknown): string {
  return isJsonObject(payload) && typeof payload.job_type === 'string' ? payload.job_type : '';
}

/** Adds the type to an object payload. Any other payload is sent as it is. */
export function payloadWithJobType(payload: unknown, jobType?: string): unknown {
  if (payload === undefined || payload === null) return jobType ? { job_type: jobType } : {};
  if (!isJsonObject(payload) || !jobType || typeof payload.job_type === 'string') return payload;
  return { ...payload, job_type: jobType };
}

/** Why this type and payload cannot be stored together, for the create forms. */
export function jobTypeError(payload: unknown, jobType: string): string | null {
  if (!isJsonObject(payload)) {
    return jobType
      ? 'A job type is stored in the payload, so the payload must be a JSON object. Change the payload, or leave the job type empty.'
      : null;
  }
  const own = jobTypeOf(payload);
  if (!own) return jobType ? null : 'Job type is required';
  return jobType && jobType !== own
    ? `The payload already has the job type "${own}". Remove it there, or leave the field empty.`
    : null;
}
