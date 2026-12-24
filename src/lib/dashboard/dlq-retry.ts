/**
 * What a bulk retry of the dead-letter queue really did.
 *
 * `POST /jobs/dlq/retry` answers 200 also when it retried a part of the jobs, or none. Jobs that
 * a plan limit holds back are named in `skipped_jobs`; jobs that left the queue meanwhile, and
 * steps of a cancelled workflow, appear nowhere in the answer.
 */

import type { RetryDlqResponse } from '@/lib/api/jobs';

export interface DlqRetryMessage {
  complete: boolean;
  title: string;
  description: string;
}

function jobs(count: number): string {
  return `${count} job${count === 1 ? '' : 's'}`;
}

export function describeDlqRetry(requested: number, response: RetryDlqResponse): DlqRetryMessage {
  const retried = response.retried_count;
  if (retried >= requested && retried > 0) {
    return {
      complete: true,
      title: 'Jobs retried successfully',
      description: `${retried} job(s) moved back to queue`,
    };
  }

  const held = Math.min(response.skipped_jobs?.length ?? 0, requested - retried);
  const rest = requested - retried - held;
  const reasons: string[] = [];
  if (held > 0) {
    reasons.push(
      `${jobs(held)} did not fit into a limit of your plan. Retry them once other jobs or workflows have finished.`
    );
  }
  if (rest > 0) {
    reasons.push(
      `${jobs(rest)} could not be retried: no longer in the dead-letter queue, or part of a cancelled workflow.`
    );
  }
  return {
    complete: false,
    title: retried === 0 ? 'No job was retried' : `${retried} of ${requested} jobs retried`,
    description: reasons.join(' '),
  };
}
