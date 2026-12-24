import { describe, it, expect, beforeEach, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import userEvent from '@testing-library/user-event';
import { render, screen, within, mockAuthenticatedState } from '@/test/utils';
import { server } from '@/test/mocks/server';
import { queryClient } from '@/lib/query-client';
import { ScheduleDetailsPage } from './ScheduleDetailsPage';

const API_BASE = 'https://api.spooled.cloud';

describe('ScheduleDetailsPage execution history', () => {
  beforeEach(async () => {
    await mockAuthenticatedState();
    // Pages share the app-wide query client: start every test from an empty cache.
    queryClient.clear();
  });

  it('shows pending and running runs as in progress, not as success or failure', async () => {
    render(<ScheduleDetailsPage scheduleId="schedule-1" />);

    const pending = await screen.findByTestId('schedule-run-run-pending');
    expect(within(pending).getByRole('img', { name: 'Run pending' })).toBeInTheDocument();
    expect(within(pending).getByText('Pending')).toBeInTheDocument();
    expect(within(pending).queryByRole('img', { name: 'Run completed' })).not.toBeInTheDocument();
    expect(within(pending).queryByRole('img', { name: 'Run failed' })).not.toBeInTheDocument();

    const running = screen.getByTestId('schedule-run-run-running');
    expect(within(running).getByRole('img', { name: 'Run running' })).toBeInTheDocument();
    expect(within(running).getByText('Running')).toBeInTheDocument();
    // The spinner class must be its own token, not glued to the colour class.
    const spinner = within(running).getByRole('img', { name: 'Run running' });
    expect(spinner.querySelector('svg')?.getAttribute('class')?.split(/\s+/)).toContain(
      'animate-spin'
    );
    expect(within(running).queryByRole('img', { name: 'Run completed' })).not.toBeInTheDocument();
    expect(within(running).queryByRole('img', { name: 'Run failed' })).not.toBeInTheDocument();
  });

  it('keeps completed and failed runs as they were', async () => {
    render(<ScheduleDetailsPage scheduleId="schedule-1" />);

    const completed = await screen.findByTestId('schedule-run-run-completed');
    expect(within(completed).getByRole('img', { name: 'Run completed' })).toBeInTheDocument();
    // Only runs in flight carry a text label
    expect(within(completed).queryByText('Completed')).not.toBeInTheDocument();

    const failed = screen.getByTestId('schedule-run-run-failed');
    expect(within(failed).getByRole('img', { name: 'Run failed' })).toBeInTheDocument();
    expect(within(failed).getByText('handler exploded')).toBeInTheDocument();

    const notEnqueued = screen.getByTestId('schedule-run-run-not-enqueued');
    expect(within(notEnqueued).getByRole('img', { name: 'Run failed' })).toBeInTheDocument();
    expect(within(notEnqueued).getByText('No job created')).toBeInTheDocument();
    expect(within(notEnqueued).getByText('plan limit reached')).toBeInTheDocument();
  });

  it('links each run to its job and shows the job status only when it adds something', async () => {
    render(<ScheduleDetailsPage scheduleId="schedule-1" />);

    const failed = await screen.findByTestId('schedule-run-run-failed');
    expect(within(failed).getByRole('link')).toHaveAttribute('href', '/jobs/job-failed-00001');
    // run failed, job in the dead-letter queue
    expect(within(failed).getByText('Job: deadletter')).toBeInTheDocument();

    // These job statuses only repeat the run state
    for (const id of ['run-pending', 'run-running', 'run-completed']) {
      expect(within(screen.getByTestId(`schedule-run-${id}`)).queryByText(/^Job: /)).toBeNull();
    }
  });

  it('shows a run as in progress when an older backend wrote completed for a pending job', async () => {
    server.use(
      http.get(`${API_BASE}/api/v1/schedules/:id/history`, () =>
        HttpResponse.json([
          {
            id: 'run-old',
            schedule_id: 'schedule-1',
            job_id: 'job-old-0000001',
            status: 'completed',
            job_status: 'pending',
            error_message: null,
            started_at: '2024-01-01T00:00:00Z',
            completed_at: '2024-01-01T00:00:00Z',
          },
        ])
      )
    );
    render(<ScheduleDetailsPage scheduleId="schedule-1" />);

    const run = await screen.findByTestId('schedule-run-run-old');
    expect(within(run).getByRole('img', { name: 'Run pending' })).toBeInTheDocument();
    expect(within(run).queryByRole('img', { name: 'Run completed' })).not.toBeInTheDocument();
  });

  it('says so when there is no history yet', async () => {
    server.use(http.get(`${API_BASE}/api/v1/schedules/:id/history`, () => HttpResponse.json([])));
    render(<ScheduleDetailsPage scheduleId="schedule-1" />);

    expect(await screen.findByText('No execution history yet')).toBeInTheDocument();
  });
});

describe('schedule status card', () => {
  const API = 'https://api.spooled.cloud/api/v1/schedules/:id';
  const detail = (over: Record<string, unknown>) => ({
    id: 'schedule-1',
    organization_id: 'org-1',
    name: 'Nightly',
    description: null,
    cron_expression: '0 3 * * *',
    timezone: 'UTC',
    queue_name: 'default',
    payload_template: { job_type: 'report' },
    priority: 0,
    max_retries: 3,
    timeout_seconds: 300,
    is_active: true,
    last_run_at: null,
    next_run_at: new Date(Date.now() + 3600_000).toISOString(),
    run_count: 0,
    tags: null,
    metadata: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...over,
  });
  const run = (status: string) => ({
    id: `run-${status}`,
    schedule_id: 'schedule-1',
    job_id: 'job-1',
    status,
    job_status: status === 'failed' ? 'deadletter' : status,
    error_message: null,
    started_at: '2026-01-02T03:00:00Z',
    completed_at: '2026-01-02T03:00:05Z',
  });

  beforeEach(async () => {
    await mockAuthenticatedState();
    queryClient.clear();
  });

  it('shows how the newest run ended', async () => {
    server.use(
      http.get(API, () => HttpResponse.json(detail({ last_run_at: '2026-01-02T03:00:00Z' }))),
      http.get(`${API}/history`, () => HttpResponse.json([run('failed'), run('completed')]))
    );
    render(<ScheduleDetailsPage scheduleId="schedule-1" />);
    const label = await screen.findByText('Last Status');
    expect(label.nextElementSibling).toHaveTextContent('Failed');
  });

  it('gives no next run for a paused schedule', async () => {
    server.use(
      http.get(API, () => HttpResponse.json(detail({ is_active: false }))),
      http.get(`${API}/history`, () => HttpResponse.json([]))
    );
    render(<ScheduleDetailsPage scheduleId="schedule-1" />);
    await screen.findByText('Nightly');
    expect(screen.queryByText('Next Run')).not.toBeInTheDocument();
  });

  it('refreshes Last Run after Run Now, and by itself', async () => {
    let ran = false;
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    server.use(
      http.get(API, () =>
        HttpResponse.json(detail({ last_run_at: ran ? new Date().toISOString() : null }))
      ),
      http.get(`${API}/history`, () => HttpResponse.json([])),
      http.post(`${API}/trigger`, () => {
        ran = true;
        return HttpResponse.json({ job_id: 'job-9', triggered_at: new Date().toISOString() });
      })
    );
    const user = userEvent.setup();
    render(<ScheduleDetailsPage scheduleId="schedule-1" />);
    await user.click(await screen.findByRole('button', { name: /run now/i }));
    expect(await screen.findByText('Last Run')).toBeInTheDocument();
    const [query] = queryClient.getQueryCache().findAll({
      queryKey: ['schedules', 'detail', 'schedule-1'],
    });
    const interval = query.observers[0].options.refetchInterval;
    expect(typeof interval === 'function' ? interval(query) : interval).toBe(30_000);
  });
});
