/** What the "Create ..." dialogs have in common: empty after Cancel, no input that is lost. */
import { beforeEach, describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw';
import userEvent from '@testing-library/user-event';
import { mockAuthenticatedState, render, screen, waitFor, within } from '@/test/utils';
import { server } from '@/test/mocks/server';
import { queryClient } from '@/lib/query-client';
import { BulkEnqueueDialog } from './jobs/BulkEnqueueDialog';
import { CreateJobDialog } from './jobs/CreateJobDialog';
import { JobsListPage } from './jobs/JobsListPage';
import { QuickStatusLookup } from './jobs/QuickStatusLookup';
import { CreateQueueDialog } from './queues/CreateQueueDialog';
import { QueuesListPage } from './queues/QueuesListPage';
import { CreateScheduleDialog } from './schedules/CreateScheduleDialog';
import { CreateWebhookDialog } from './settings/CreateWebhookDialog';
import { CreateWorkflowDialog } from './workflows/CreateWorkflowDialog';

const API = 'https://api.spooled.cloud/api/v1';

function record(path: string, answer: object = { id: 'new-1', created: true }) {
  const bodies: Record<string, unknown>[] = [];
  server.use(
    http.post(`${API}${path}`, async ({ request }) => {
      bodies.push((await request.json()) as Record<string, unknown>);
      return HttpResponse.json(answer, { status: 201 });
    })
  );
  return bodies;
}

const submit = (name: RegExp) => within(screen.getByRole('dialog')).getByRole('button', { name });

describe('create dialogs', () => {
  beforeEach(async () => {
    await mockAuthenticatedState();
    queryClient.clear();
  });

  it.each([
    ['job', <CreateJobDialog />, /create job/i, /^queue/i],
    ['bulk', <BulkEnqueueDialog />, /bulk enqueue/i, /queue name/i],
    ['queue', <CreateQueueDialog />, /create queue/i, /queue name/i],
    ['schedule', <CreateScheduleDialog />, /create schedule/i, /schedule name/i],
    ['workflow', <CreateWorkflowDialog />, /create workflow/i, /workflow name/i],
    ['webhook', <CreateWebhookDialog />, /create webhook/i, /webhook name/i],
  ])('%s: Cancel forgets what was typed', async (_kind, dialog, trigger, field) => {
    const user = userEvent.setup();
    render(dialog);
    await user.click(screen.getByRole('button', { name: trigger }));
    await user.type(await screen.findByLabelText(field), 'half-done');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: trigger }));
    expect(await screen.findByLabelText(field)).toHaveValue('');
  });

  describe('priority', () => {
    it('can be negative in Create Job, and 1e1 is ten', async () => {
      const bodies = record('/jobs');
      const user = userEvent.setup();
      render(<CreateJobDialog defaultQueue="emails" />);
      for (const value of ['-5', '1e1']) {
        await user.click(screen.getByRole('button', { name: /create job/i }));
        await user.type(await screen.findByLabelText(/job type/i), 'mail');
        const priority = screen.getByLabelText('Priority');
        await user.clear(priority);
        await user.type(priority, value);
        await user.click(submit(/create job/i));
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      }
      expect(bodies.map((body) => body.priority)).toEqual([-5, 10]);
    });

    it('can be negative in Bulk Enqueue', async () => {
      const bodies = record('/jobs/bulk', {
        succeeded: [{ index: 0, job_id: 'a', created: true }],
        failed: [],
        total: 1,
        success_count: 1,
        failure_count: 0,
      });
      const user = userEvent.setup();
      render(<BulkEnqueueDialog />);
      await user.click(screen.getByRole('button', { name: /bulk enqueue/i }));
      await user.type(await screen.findByLabelText(/queue name/i), 'emails');
      const priority = screen.getByLabelText('Default Priority');
      await user.clear(priority);
      await user.type(priority, '-5');
      expect(priority).toHaveValue(-5);
      await user.click(submit(/enqueue jobs/i));
      await waitFor(() => expect(bodies[0]?.default_priority).toBe(-5));
    });
  });

  describe('job type', () => {
    async function createJob(payload: string, type: string) {
      const user = userEvent.setup();
      render(<CreateJobDialog defaultQueue="emails" />);
      await user.click(screen.getByRole('button', { name: /create job/i }));
      if (type) await user.type(await screen.findByLabelText(/job type/i), type);
      const field = await screen.findByLabelText(/payload/i);
      await user.clear(field);
      await user.click(field);
      await user.paste(payload);
      await user.click(submit(/create job/i));
    }

    it.each([
      ['[1,2]', 'must be a JSON object'],
      ['null', 'must be a JSON object'],
      ['{"job_type":"other"}', 'already has the job type "other"'],
    ])('is not dropped without a word for %s', async (payload, text) => {
      const bodies = record('/jobs');
      await createJob(payload, 'mail');
      expect(await screen.findByRole('alert')).toHaveTextContent(text);
      expect(bodies).toEqual([]);
    });

    it('is not needed for a payload that cannot hold one', async () => {
      const bodies = record('/jobs');
      await createJob('[1,2]', '');
      await waitFor(() => expect(bodies[0]?.payload).toEqual([1, 2]));
    });
  });

  it('a schedule can use a new queue and any time zone', async () => {
    const bodies = record('/schedules');
    server.use(http.get(`${API}/queues`, () => HttpResponse.json([])));
    const user = userEvent.setup();
    render(<CreateScheduleDialog />);
    await user.click(screen.getByRole('button', { name: /create schedule/i }));
    await user.type(await screen.findByLabelText(/schedule name/i), 'nightly');
    await user.type(screen.getByLabelText(/^queue/i), 'brand-new');
    await user.type(screen.getByLabelText(/job type/i), 'report');
    // The hidden native select of the form control holds every option.
    const zones = [...document.querySelectorAll('option')].map((option) => option.value);
    expect(zones).toContain('Asia/Dubai');
    await user.click(submit(/create schedule/i));
    await waitFor(() => expect(bodies[0]).toMatchObject({ queue_name: 'brand-new' }));
  });

  it('a queue can have as many retries as the API allows', async () => {
    const user = userEvent.setup();
    render(<CreateQueueDialog />);
    await user.click(screen.getByRole('button', { name: /create queue/i }));
    expect(await screen.findByLabelText('Max Retries')).toHaveAttribute('max', '100');
  });

  it.each([
    ['jobs', <JobsListPage />, '/jobs', /create job/i, /^queue \*/i],
    ['queues', <QueuesListPage />, '/queues', /create queue/i, /queue name/i],
  ])('%s: the form of an empty list stays when the first row arrives', async (...args) => {
    const [kind, page, path, button, field] = args;
    let rows: object[] = [];
    server.use(http.get(`${API}${path}`, () => HttpResponse.json(rows)));
    const user = userEvent.setup();
    render(page);
    await waitFor(() => expect(screen.getAllByRole('button', { name: button })).toHaveLength(2));
    await user.click(screen.getAllByRole('button', { name: button })[1]);
    const input = await screen.findByLabelText(field);
    await user.type(input, 'emails');

    rows =
      kind === 'jobs'
        ? [
            {
              id: 'job-1',
              queue_name: 'q',
              status: 'pending',
              priority: 0,
              attempt: 0,
              max_retries: 3,
              created_at: '2026-10-11T00:00:00Z',
            },
          ]
        : [
            {
              queue_name: 'q',
              max_retries: 3,
              default_timeout: 300,
              enabled: true,
              created_at: '2026-10-11T00:00:00Z',
            },
          ];
    await queryClient.invalidateQueries();
    // The first row is on the page behind the dialog.
    await waitFor(() => expect(screen.getAllByText('q').length).toBeGreaterThan(0));
    expect(input).toBeInTheDocument();
    expect(input).toHaveValue('emails');
  });

  it('the status lookup names the ids that were not found', async () => {
    server.use(
      http.get(`${API}/jobs/status`, () =>
        HttpResponse.json([
          {
            id: 'known',
            status: 'pending',
            queue_name: 'q',
            retry_count: 0,
            max_retries: 3,
            created_at: '2026-10-11T00:00:00Z',
          },
        ])
      )
    );
    const user = userEvent.setup();
    render(<QuickStatusLookup />);
    await user.click(screen.getByRole('button', { name: /quick lookup/i }));
    await user.type(await screen.findByLabelText('Job IDs'), 'known, lost-1 lost-1');
    await user.click(screen.getByRole('button', { name: /lookup status/i }));
    expect(await screen.findByText('Not found: 1')).toBeInTheDocument();
    expect(screen.getByText('lost-1')).toBeInTheDocument();
  });
});
