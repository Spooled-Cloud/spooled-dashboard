import { describe, it, expect, beforeEach } from 'vitest';
import { http, HttpResponse } from 'msw';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/mocks/server';
import { fireEvent, render, screen, waitFor, mockAuthenticatedState } from '@/test/utils';
import { Toaster } from '@/components/ui/toast';
import { BulkEnqueueDialog, jobHasRequiredPayload } from './BulkEnqueueDialog';

describe('BulkEnqueueDialog default max retries', () => {
  beforeEach(async () => {
    await mockAuthenticatedState();
  });

  async function enqueueWithRetries(value: string) {
    let posted: Record<string, unknown> | undefined;
    server.use(
      http.post('https://api.spooled.cloud/api/v1/jobs/bulk', async ({ request }) => {
        posted = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({
          succeeded: [
            { index: 0, job_id: 'job-a', created: true },
            { index: 1, job_id: 'job-b', created: true },
          ],
          failed: [],
          total: 2,
          success_count: 2,
          failure_count: 0,
        });
      })
    );
    const user = userEvent.setup();
    render(<BulkEnqueueDialog />);
    await user.click(screen.getByRole('button', { name: /bulk enqueue/i }));
    await user.type(await screen.findByLabelText(/queue name/i), 'emails');
    const retries = screen.getByLabelText('Default Max Retries');
    await user.clear(retries);
    if (value) await user.type(retries, value);
    await user.click(screen.getByRole('button', { name: /enqueue jobs/i }));
    await waitFor(() => expect(posted).toBeDefined());
    return posted as Record<string, unknown>;
  }

  it('sends an explicit 0 instead of replacing it with 3', async () => {
    expect((await enqueueWithRetries('0')).default_max_retries).toBe(0);
  });

  it('leaves default_max_retries out for an empty field, so the queue default applies', async () => {
    expect(await enqueueWithRetries('')).not.toHaveProperty('default_max_retries');
  });

  it('starts empty with a queue-default placeholder', async () => {
    const user = userEvent.setup();
    render(<BulkEnqueueDialog />);
    await user.click(screen.getByRole('button', { name: /bulk enqueue/i }));
    const retries = await screen.findByLabelText('Default Max Retries');
    expect(retries).toHaveValue(null);
    expect(retries).toHaveAttribute('placeholder', 'Default from queue');
  });
});

describe('BulkEnqueueDialog results', () => {
  const sent: Array<{ jobs: Array<{ payload: unknown; priority?: number }> }> = [];

  beforeEach(async () => {
    sent.length = 0;
    await mockAuthenticatedState();
    // As the API does it: invalid items come back with their place and reason, the others are in.
    server.use(
      http.post('https://api.spooled.cloud/api/v1/jobs/bulk', async ({ request }) => {
        const body = (await request.json()) as (typeof sent)[number];
        sent.push(body);
        const bad = (job: { priority?: number }) => Math.abs(job.priority ?? 0) > 100;
        const failed = body.jobs.flatMap((job, index) =>
          bad(job) ? [{ index, error: 'priority: must be between -100 and 100' }] : []
        );
        const succeeded = body.jobs.flatMap((job, index) =>
          bad(job) ? [] : [{ index, job_id: `job-${index}`, created: job.payload !== 'known' }]
        );
        return HttpResponse.json({
          succeeded,
          failed,
          total: body.jobs.length,
          success_count: succeeded.length,
          failure_count: failed.length,
        });
      })
    );
  });

  async function submit(jobs: unknown[]) {
    const user = userEvent.setup();
    render(
      <>
        <BulkEnqueueDialog />
        <Toaster />
      </>
    );
    await user.click(screen.getByRole('button', { name: /bulk enqueue/i }));
    await user.type(await screen.findByLabelText(/queue name/i), 'emails');
    fireEvent.change(screen.getByLabelText(/jobs \(json array\)/i), {
      target: { value: JSON.stringify(jobs) },
    });
    await user.click(screen.getByRole('button', { name: /enqueue jobs/i }));
    await waitFor(() => expect(sent).toHaveLength(1));
    return user;
  }

  it('names the failed jobs and sends only those again', async () => {
    const user = await submit([
      { payload: 'a' },
      { payload: 'b', priority: 500 },
      { payload: 'c' },
      { payload: 'd', priority: -900 },
    ]);
    expect(
      await screen.findByText('Job 2: priority: must be between -100 and 100')
    ).toBeInTheDocument();
    expect(screen.getByText('Job 4: priority: must be between -100 and 100')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /enqueue jobs/i }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1].jobs.map((job) => job.payload)).toEqual(['b', 'd']);
  });

  it('closes at once when every job is in, so that a second click cannot send them again', async () => {
    await submit([{ payload: 'a' }, { payload: 'known' }]);
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /enqueue jobs/i })).not.toBeInTheDocument()
    );
    expect(
      await screen.findByText('1 job(s) added to queue, 1 already existed (same idempotency key)')
    ).toBeInTheDocument();
    expect(sent).toHaveLength(1);
  });
});

describe('jobHasRequiredPayload', () => {
  it('accepts non-object JSON payloads the old object check rejected', () => {
    expect(jobHasRequiredPayload({ payload: 'hello' })).toBe(true);
    expect(jobHasRequiredPayload({ payload: false })).toBe(true);
    expect(jobHasRequiredPayload({ payload: 0 })).toBe(true);
    expect(jobHasRequiredPayload({ payload: [] })).toBe(true);
    expect(jobHasRequiredPayload({ payload: null })).toBe(true);
  });

  it('rejects jobs that omit payload', () => {
    expect(jobHasRequiredPayload({})).toBe(false);
    expect(jobHasRequiredPayload(null)).toBe(false);
    expect(jobHasRequiredPayload('job')).toBe(false);
  });
});
