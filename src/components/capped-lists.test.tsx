/** `GET /queues` and `GET /workers` end at 100 rows. A page must not pass those off as all. */
import { beforeEach, describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/mocks/server';
import { mockDashboard } from '@/test/mocks/handlers';
import { render, screen, mockAuthenticatedState } from '@/test/utils';
import { queryClient } from '@/lib/query-client';
import { QueueDetailsPage } from '@/components/queues/QueueDetailsPage';
import { QueuesListPage } from '@/components/queues/QueuesListPage';
import { WorkersListPage } from '@/components/workers/WorkersListPage';

const API_BASE = 'https://api.spooled.cloud';

const worker = (i: number) => ({
  id: `w-${i}`,
  queue_name: 'default',
  hostname: `host-${i}`,
  status: 'healthy',
  current_jobs: 1,
  max_concurrency: 2,
  last_heartbeat: new Date().toISOString(),
  jobs_processed: 0,
  jobs_failed: 0,
});

const queueStats = (overrides: Record<string, unknown>) =>
  http.get(`${API_BASE}/api/v1/queues/:name/stats`, ({ params }) =>
    HttpResponse.json({
      queue_name: params.name,
      pending_jobs: 140,
      processing_jobs: 0,
      completed_jobs_24h: 10,
      failed_jobs_24h: 0,
      deadletter_jobs: 0,
      avg_processing_time_ms: 60_000,
      max_job_age_seconds: 1,
      active_workers: 0,
      ...overrides,
    })
  );

describe('lists the API cuts off', () => {
  beforeEach(async () => {
    await mockAuthenticatedState();
    queryClient.clear();
  });

  it('says that more queues exist', async () => {
    server.use(
      http.get(`${API_BASE}/api/v1/queues`, () =>
        HttpResponse.json(
          Array.from({ length: 100 }, (_, i) => ({
            queue_name: `q-${i}`,
            max_retries: 3,
            default_timeout: 300,
            rate_limit: null,
            enabled: true,
          }))
        )
      )
    );
    render(<QueuesListPage />);
    expect(await screen.findByText(/only the first 100 queues/i)).toBeInTheDocument();
  });

  it('counts all workers and labels the figures that cover only the listed ones', async () => {
    server.use(
      http.get(`${API_BASE}/api/v1/workers`, () =>
        HttpResponse.json(Array.from({ length: 100 }, (_, i) => worker(i)))
      ),
      http.get(`${API_BASE}/api/v1/dashboard`, () =>
        HttpResponse.json({ ...mockDashboard, workers: { total: 110, healthy: 108, unhealthy: 2 } })
      )
    );
    render(<WorkersListPage />);
    expect(await screen.findByText(/are shown of 110/)).toBeInTheDocument();
    expect(screen.getByText('Total Workers').nextElementSibling).toHaveTextContent('110');
    expect(screen.getByText('Active shown').nextElementSibling).toHaveTextContent('100');
    expect(screen.getByText('Capacity shown').nextElementSibling).toHaveTextContent('200');
    expect(screen.queryByText('Total Capacity')).not.toBeInTheDocument();
  });

  it('keeps the plain labels for a complete list', async () => {
    render(<WorkersListPage />);
    expect(await screen.findByText('Total Capacity')).toBeInTheDocument();
    expect(screen.queryByText(/latest heartbeat are shown/i)).not.toBeInTheDocument();
  });

  it('gives the capacity of a queue as a lower bound', async () => {
    server.use(
      http.get(`${API_BASE}/api/v1/workers`, () =>
        HttpResponse.json(Array.from({ length: 100 }, (_, i) => worker(i)))
      ),
      queueStats({ active_workers: 110 })
    );
    render(<QueueDetailsPage queueName="default" />);
    expect(await screen.findByText('200+')).toBeInTheDocument();
    expect(screen.getByText(/only counts the 100 workers/i)).toBeInTheDocument();
    expect(screen.getByText('up to ~0.7 min')).toBeInTheDocument();
  });
});

describe('backlog estimate', () => {
  beforeEach(async () => {
    await mockAuthenticatedState();
    queryClient.clear();
  });

  it('is open when no worker takes jobs from the queue', async () => {
    server.use(
      http.get(`${API_BASE}/api/v1/workers`, () => HttpResponse.json([])),
      queueStats({})
    );
    render(<QueueDetailsPage queueName="default" />);
    expect(
      await screen.findByText(/140 pending jobs\. No estimate: no worker/i)
    ).toBeInTheDocument();
    expect(screen.queryByText(/~0\.0 min/)).not.toBeInTheDocument();
  });

  it('is open when nothing has been completed to measure from', async () => {
    server.use(
      http.get(`${API_BASE}/api/v1/workers`, () => HttpResponse.json([worker(1)])),
      queueStats({ active_workers: 1, completed_jobs_24h: 0, avg_processing_time_ms: null })
    );
    render(<QueueDetailsPage queueName="default" />);
    expect(await screen.findByText(/no estimate: no job was completed/i)).toBeInTheDocument();
  });
});

describe('queue page', () => {
  beforeEach(async () => {
    await mockAuthenticatedState();
    queryClient.clear();
  });

  it('gives no creation time for a queue that exists only through its jobs', async () => {
    const now = new Date().toISOString();
    server.use(
      http.get(`${API_BASE}/api/v1/queues/:name`, ({ params }) =>
        HttpResponse.json({
          id: `implicit:${params.name}`,
          organization_id: 'org-1',
          queue_name: params.name,
          max_retries: 3,
          default_timeout: 300,
          rate_limit: null,
          enabled: true,
          settings: { implicit: true },
          created_at: now,
          updated_at: now,
        })
      )
    );
    render(<QueueDetailsPage queueName="on-the-fly" />);
    expect(await screen.findByText(/no settings saved for this queue yet/i)).toBeInTheDocument();
    expect(screen.queryByText(/^created /i)).not.toBeInTheDocument();
  });

  it('shows the jobs that wait for their time or for a retry', async () => {
    let queue: string | null = null;
    server.use(
      http.get(`${API_BASE}/api/v1/jobs/stats`, ({ request }) => {
        queue = new URL(request.url).searchParams.get('queue_name');
        return HttpResponse.json({
          total: 57,
          pending: 0,
          scheduled: 57,
          processing: 0,
          completed: 0,
          failed: 0,
          cancelled: 0,
          deadletter: 0,
        });
      })
    );
    render(<QueueDetailsPage queueName="default" />);
    expect(await screen.findByText('57')).toBeInTheDocument();
    expect(screen.getByText('Scheduled')).toBeInTheDocument();
    expect(queue).toBe('default');
  });
});
