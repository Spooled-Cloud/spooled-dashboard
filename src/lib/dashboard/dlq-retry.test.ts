import { describe, expect, it } from 'vitest';
import { describeDlqRetry } from './dlq-retry';

const ids = (count: number) => Array.from({ length: count }, (_, i) => `job-${i}`);

describe('describeDlqRetry', () => {
  it('is a success only when every job went back', () => {
    const answer = { retried_count: 4, retried_jobs: ids(4), skipped_jobs: [] };
    expect(describeDlqRetry(4, answer)).toEqual({
      complete: true,
      title: 'Jobs retried successfully',
      description: '4 job(s) moved back to queue',
    });
  });

  it('names the plan limit for the jobs the API skipped', () => {
    const answer = { retried_count: 4, retried_jobs: ids(4), skipped_jobs: ids(6) };
    const message = describeDlqRetry(10, answer);
    expect(message.complete).toBe(false);
    expect(message.title).toBe('4 of 10 jobs retried');
    expect(message.description).toMatch(/^6 jobs did not fit into a limit of your plan\./);
    expect(message.description).not.toMatch(/could not be retried/);
  });

  it('does not call it a success when nothing was retried', () => {
    const answer = { retried_count: 0, retried_jobs: [], skipped_jobs: [] };
    const message = describeDlqRetry(1, answer);
    expect(message.complete).toBe(false);
    expect(message.title).toBe('No job was retried');
    expect(message.description).toMatch(/^1 job could not be retried: .*cancelled workflow/);
  });

  it('reads an answer without skipped_jobs, and one that skipped more than were asked for', () => {
    expect(describeDlqRetry(3, { retried_count: 1, retried_jobs: ids(1) }).description).toMatch(
      /^2 jobs could not be retried/
    );
    const more = { retried_count: 1, retried_jobs: ids(1), skipped_jobs: ids(50) };
    expect(describeDlqRetry(3, more).description).toMatch(/^2 jobs did not fit/);
  });
});
