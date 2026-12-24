/**
 * A page that has loaded must survive a refresh that fails: the polls share the organization's
 * rate limit with its workers, so a single 429 is an ordinary event. TanStack Query keeps
 * `data` and sets `error` in that case.
 */
import { act } from 'react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import userEvent from '@testing-library/user-event';
import { render, screen, waitFor, mockAuthenticatedState } from '@/test/utils';
import { server } from '@/test/mocks/server';
import { queryClient } from '@/lib/query-client';
import { DashboardHome } from '@/components/dashboard/DashboardHome';
import { DeadLetterQueuePage } from '@/components/jobs/DeadLetterQueuePage';
import { JobDetailsPage } from '@/components/jobs/JobDetailsPage';
import { JobsListPage } from '@/components/jobs/JobsListPage';
import { QueueDetailsPage } from '@/components/queues/QueueDetailsPage';
import { QueuesListPage } from '@/components/queues/QueuesListPage';
import { ScheduleDetailsPage } from '@/components/schedules/ScheduleDetailsPage';
import { SchedulesListPage } from '@/components/schedules/SchedulesListPage';
import { ApiKeysListPage } from '@/components/settings/ApiKeysListPage';
import { BillingPage } from '@/components/settings/BillingPage';
import { OrganizationSettingsPage } from '@/components/settings/OrganizationSettings';
import { WebhooksListPage } from '@/components/settings/WebhooksListPage';
import { WorkerDetailsPage } from '@/components/workers/WorkerDetailsPage';
import { WorkersListPage } from '@/components/workers/WorkersListPage';
import { WorkflowDetailsPage } from '@/components/workflows/WorkflowDetailsPage';
import { WorkflowsListPage } from '@/components/workflows/WorkflowsListPage';

const API_BASE = 'https://api.spooled.cloud';

/** Every read is refused the way the rate limiter does it, without a Retry-After to wait for. */
function refuseReads() {
  server.use(
    http.get(`${API_BASE}/*`, () =>
      HttpResponse.json(
        { code: 'RATE_LIMIT_EXCEEDED', message: 'Rate limit exceeded' },
        { status: 429 }
      )
    )
  );
}

async function refreshInBackground() {
  await act(async () => {
    await queryClient.refetchQueries();
    // The query client tells its observers in a timer: let the page draw the outcome.
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

const pages: Array<{ name: string; page: ReactElement; content: () => HTMLElement }> = [
  { name: 'home', page: <DashboardHome />, content: () => screen.getByText('Current state') },
  { name: 'jobs', page: <JobsListPage />, content: () => screen.getByRole('table') },
  {
    name: 'job details',
    page: <JobDetailsPage jobId="job-1" />,
    content: () => screen.getByText('Overview'),
  },
  {
    name: 'dead-letter queue',
    page: <DeadLetterQueuePage />,
    content: () => screen.getByRole('table'),
  },
  {
    name: 'queues',
    page: <QueuesListPage />,
    content: () => screen.getByRole('link', { name: 'emails' }),
  },
  {
    name: 'queue details',
    page: <QueueDetailsPage queueName="default" />,
    content: () => screen.getByText('Configuration'),
  },
  {
    name: 'workers',
    page: <WorkersListPage />,
    content: () => screen.getByRole('link', { name: 'worker-node-1' }),
  },
  {
    name: 'worker details',
    page: <WorkerDetailsPage workerId="worker-1" />,
    content: () => screen.getByText('Worker Information'),
  },
  {
    name: 'schedules',
    page: <SchedulesListPage />,
    content: () => screen.getAllByRole('button', { name: /run now/i })[0],
  },
  {
    name: 'schedule details',
    page: <ScheduleDetailsPage scheduleId="schedule-1" />,
    content: () => screen.getByText('Configuration'),
  },
  {
    name: 'workflows',
    page: <WorkflowsListPage />,
    content: () => screen.getAllByText(/jobs completed/)[0],
  },
  {
    name: 'workflow details',
    page: <WorkflowDetailsPage workflowId="workflow-1" />,
    content: () => screen.getByText('All Jobs'),
  },
  {
    name: 'webhooks',
    page: <WebhooksListPage />,
    content: () => screen.getAllByTitle('Edit Webhook')[0],
  },
  {
    name: 'API keys',
    page: <ApiKeysListPage />,
    content: () => screen.getAllByText('Queue Access')[0],
  },
  {
    name: 'billing',
    page: <BillingPage />,
    content: () => screen.getByText('Manage Subscription'),
  },
  {
    name: 'organization',
    page: <OrganizationSettingsPage />,
    content: () => screen.getByText('Slug'),
  },
];

describe('a background refresh that fails', () => {
  beforeEach(async () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    await mockAuthenticatedState();
    queryClient.clear();
  });

  afterEach(() => {
    queryClient.clear();
    vi.unstubAllGlobals();
  });

  it.each(pages)('keeps the loaded page: $name', async ({ page, content }) => {
    render(page);
    await waitFor(() => content(), { timeout: 5000 });
    // Everything the page asks for has arrived.
    await waitFor(() => expect(queryClient.isFetching()).toBe(0), { timeout: 5000 });

    refuseReads();
    await refreshInBackground();

    expect(content()).toBeInTheDocument();
    expect((await screen.findAllByText(/could not refresh/i)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/^failed to load/i)).not.toBeInTheDocument();
  });

  it('takes the note away once a refresh works again', async () => {
    render(<WorkersListPage />);
    await screen.findByRole('link', { name: 'worker-node-1' });
    refuseReads();
    await refreshInBackground();
    await screen.findByText(/could not refresh/i);

    server.resetHandlers();
    await refreshInBackground();
    await waitFor(() => expect(screen.queryByText(/could not refresh/i)).not.toBeInTheDocument());
  });

  it('still shows the error when nothing could be loaded', async () => {
    refuseReads();
    render(<WorkersListPage />);
    expect(await screen.findByText('Failed to load workers')).toBeInTheDocument();
    expect(screen.queryByText(/could not refresh/i)).not.toBeInTheDocument();
  });

  it('leaves the error on screen while the next try runs', async () => {
    refuseReads();
    render(<WorkersListPage />);
    await screen.findByText('Failed to load workers');

    let answer = () => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      http.get(`${API_BASE}/api/v1/workers`, async () => {
        await held;
        return HttpResponse.json([]);
      })
    );
    await act(async () => {
      void queryClient.refetchQueries();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(queryClient.isFetching()).toBeGreaterThan(0);
    expect(screen.getByText('Failed to load workers')).toBeInTheDocument();

    await act(async () => answer());
    expect(await screen.findByText('No workers registered')).toBeInTheDocument();
    expect(screen.queryByText('Failed to load workers')).not.toBeInTheDocument();
  });

  it('leaves a details page when the API says the object no longer exists', async () => {
    render(<WorkerDetailsPage workerId="worker-1" />);
    await screen.findByText('Worker Information');
    server.use(
      http.get(`${API_BASE}/api/v1/workers/:id`, () =>
        HttpResponse.json({ code: 'NOT_FOUND', message: 'Worker not found' }, { status: 404 })
      )
    );
    await refreshInBackground();
    expect(await screen.findByText('Failed to load worker')).toBeInTheDocument();
  });

  it('does not take a 404 of a proxy for a deleted object', async () => {
    render(<WorkerDetailsPage workerId="worker-1" />);
    await screen.findByText('Worker Information');
    server.use(
      http.get(
        `${API_BASE}/api/v1/workers/:id`,
        () => new HttpResponse('404 page not found', { status: 404 })
      )
    );
    await refreshInBackground();
    expect(await screen.findByText(/could not refresh/i)).toBeInTheDocument();
    expect(screen.getByText('Worker Information')).toBeInTheDocument();
  });

  it('keeps a new API key on screen while the home page cannot refresh', async () => {
    const user = userEvent.setup();
    server.use(
      http.post(`${API_BASE}/api/v1/api-keys`, () =>
        HttpResponse.json(
          { id: 'key-9', key: 'sp_live_only_shown_once', name: 'deploy', created_at: '2026-01-01' },
          { status: 201 }
        )
      )
    );
    render(<DashboardHome />);
    await user.click(await screen.findByRole('button', { name: 'Create API Key' }));
    await user.type(await screen.findByLabelText(/name/i), 'deploy');
    await user.click(screen.getByRole('button', { name: /^create/i }));
    await screen
      .findByDisplayValue('sp_live_only_shown_once')
      .catch(() => screen.findByText('sp_live_only_shown_once'));

    refuseReads();
    await refreshInBackground();

    const secret =
      screen.queryByDisplayValue('sp_live_only_shown_once') ??
      screen.queryByText('sp_live_only_shown_once');
    expect(secret).toBeInTheDocument();
  });
});
