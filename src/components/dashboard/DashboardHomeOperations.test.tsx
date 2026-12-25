import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { render, screen, waitFor, mockAuthenticatedState } from '@/test/utils';
import { server } from '@/test/mocks/server';
import { mockDashboard } from '@/test/mocks/handlers';
import { DashboardHomeEnhanced } from './DashboardHomeEnhanced';

const API_BASE = 'https://api.spooled.cloud';

const quietJobs = {
  total: 0,
  pending: 0,
  processing: 0,
  completed_24h: 0,
  failed_24h: 0,
  deadletter: 0,
  avg_wait_time_ms: null,
  avg_processing_time_ms: null,
};

function dashboard(overrides: {
  jobs?: Record<string, unknown>;
  queues?: Array<{ name: string; pending: number; processing: number; paused: boolean }>;
  workers?: { total: number; healthy: number; unhealthy: number; offline?: number };
}) {
  return {
    ...mockDashboard,
    // The mock's fixed start time: silence is measured with the clock of the server.
    system: { ...mockDashboard.system, started_at: new Date().toISOString(), uptime_seconds: 0 },
    jobs: { ...quietJobs, ...overrides.jobs },
    queues: overrides.queues ?? [],
    workers: overrides.workers ?? { total: 0, healthy: 0, unhealthy: 0 },
    recent_activity: { jobs_created_1h: 0, jobs_completed_1h: 0, jobs_failed_1h: 0 },
  };
}

function worker(id: string, status: string, heartbeat: string) {
  return {
    id,
    queue_name: 'default',
    hostname: id,
    status,
    current_jobs: status === 'healthy' ? 1 : 0,
    max_concurrency: 4,
    last_heartbeat: heartbeat,
    jobs_processed: 1,
    jobs_failed: 0,
  };
}

function stat(label: string) {
  return screen.getByRole('link', { name: (name) => name.trim().startsWith(label) });
}

describe('operations home supplements', () => {
  beforeEach(async () => {
    await mockAuthenticatedState();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    server.use(
      http.get(`${API_BASE}/api/v1/workers`, () => HttpResponse.json([])),
      http.get(`${API_BASE}/api/v1/queues`, () => HttpResponse.json([])),
      http.get(`${API_BASE}/api/v1/jobs/stats`, () =>
        HttpResponse.json({
          total: 0,
          pending: 0,
          scheduled: 0,
          processing: 0,
          completed: 0,
          failed: 0,
          cancelled: 0,
          deadletter: 0,
        })
      )
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows scheduled jobs from the overview as a stat, not an incident', async () => {
    let statsCalls = 0;
    server.use(
      http.get(`${API_BASE}/api/v1/dashboard`, () =>
        HttpResponse.json(dashboard({ jobs: { scheduled: 8 } }))
      ),
      http.get(`${API_BASE}/api/v1/jobs/stats`, () => {
        statsCalls += 1;
        return HttpResponse.json({ scheduled: 0 });
      })
    );

    render(<DashboardHomeEnhanced />);
    expect(await screen.findByText(/All systems normal/)).toBeInTheDocument();
    expect(stat('Scheduled')).toHaveTextContent('8');
    expect(screen.queryByText('8 jobs scheduled')).not.toBeInTheDocument();
    expect(statsCalls).toBe(0);
  });

  it('falls back to job stats when the overview omits scheduled', async () => {
    server.use(
      http.get(`${API_BASE}/api/v1/dashboard`, () => HttpResponse.json(dashboard({}))),
      http.get(`${API_BASE}/api/v1/jobs/stats`, () =>
        HttpResponse.json({
          total: 4,
          pending: 0,
          scheduled: 4,
          processing: 0,
          completed: 0,
          failed: 0,
          cancelled: 0,
          deadletter: 0,
        })
      )
    );

    render(<DashboardHomeEnhanced />);
    await waitFor(() => expect(stat('Scheduled')).toHaveTextContent('4'));
    expect(screen.queryByText('4 jobs scheduled')).not.toBeInTheDocument();
  });

  it('says all clear only once scheduled is known to be zero', async () => {
    server.use(http.get(`${API_BASE}/api/v1/dashboard`, () => HttpResponse.json(dashboard({}))));

    render(<DashboardHomeEnhanced />);
    expect(await screen.findByText(/All systems normal/)).toBeInTheDocument();
    expect(stat('Scheduled')).toHaveTextContent('0');
  });

  function withWorkers(rows: Array<ReturnType<typeof worker>>, jobs: Record<string, unknown> = {}) {
    const healthy = rows.filter((row) => row.status === 'healthy').length;
    server.use(
      http.get(`${API_BASE}/api/v1/dashboard`, () =>
        HttpResponse.json(
          dashboard({
            jobs: { scheduled: 0, ...jobs },
            // What the API sends: everything that is not healthy is `unhealthy`.
            workers: { total: rows.length, healthy, unhealthy: rows.length - healthy },
          })
        )
      ),
      http.get(`${API_BASE}/api/v1/workers`, () => HttpResponse.json(rows))
    );
  }
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

  it('does not call workers that were shut down an incident', async () => {
    withWorkers([
      worker('w1', 'healthy', minutesAgo(0)),
      worker('w2', 'healthy', minutesAgo(0)),
      ...Array.from({ length: 20 }, (_, i) => worker(`old-${i}`, 'offline', minutesAgo(600))),
    ]);

    render(<DashboardHomeEnhanced />);
    expect(await screen.findByText(/All systems normal/)).toBeInTheDocument();
    expect(stat('Workers healthy')).toHaveTextContent('2 / 2');
    expect(stat('Workers healthy')).toHaveTextContent('20 offline');
    expect(screen.queryByText(/unhealthy/)).not.toBeInTheDocument();
  });

  it('calls a degraded worker an incident', async () => {
    withWorkers([
      worker('w1', 'healthy', minutesAgo(0)),
      worker('w2', 'degraded', minutesAgo(0)),
      worker('w3', 'offline', minutesAgo(600)),
    ]);

    render(<DashboardHomeEnhanced />);
    expect(await screen.findByText('1 worker unhealthy')).toBeInTheDocument();
    expect(stat('Workers healthy')).toHaveTextContent('1 / 2');
  });

  it('says so when jobs wait and no worker is left', async () => {
    withWorkers([worker('w1', 'offline', minutesAgo(30))], { pending: 140 });

    render(<DashboardHomeEnhanced />);
    expect(
      await screen.findByText('No worker is online and 140 jobs are pending')
    ).toBeInTheDocument();
    expect(screen.queryByText(/All systems normal/)).not.toBeInTheDocument();
  });

  it('does not say all clear when the workers could not be loaded', async () => {
    withWorkers([]);
    server.use(
      http.get(`${API_BASE}/api/v1/workers`, () =>
        HttpResponse.json({ code: 'RATE_LIMIT_EXCEEDED', message: 'slow down' }, { status: 429 })
      )
    );
    render(<DashboardHomeEnhanced />);
    expect(await screen.findByText('Could not check the workers')).toBeInTheDocument();
    expect(screen.queryByText(/All systems normal/)).not.toBeInTheDocument();
  });

  it('reports a database that the API calls unhealthy', async () => {
    server.use(
      http.get(`${API_BASE}/api/v1/dashboard`, () => {
        const data = dashboard({ jobs: { scheduled: 0 } });
        return HttpResponse.json({
          ...data,
          system: { ...data.system, database_status: 'unhealthy' },
        });
      })
    );
    render(<DashboardHomeEnhanced />);
    expect(
      await screen.findByText('Spooled reports its database as unhealthy')
    ).toBeInTheDocument();
  });

  describe('with more queues than the overview counts', () => {
    const configured = (name: string) => ({
      queue_name: name,
      max_retries: 3,
      default_timeout: 300,
      rate_limit: null,
      enabled: true,
    });
    // 24 queues by name; the API counts the first 20, and `webhooks` holds the backlog.
    const names = [...Array.from({ length: 23 }, (_, i) => `a${String(i).padStart(2, '0')}`)];

    beforeEach(() => {
      server.use(
        http.get(`${API_BASE}/api/v1/dashboard`, () =>
          HttpResponse.json(
            dashboard({
              jobs: { scheduled: 0, pending: 40_020 },
              queues: names
                .slice(0, 20)
                .map((name) => ({ name, pending: 1, processing: 0, paused: false })),
            })
          )
        ),
        http.get(`${API_BASE}/api/v1/queues`, () =>
          HttpResponse.json([...names, 'webhooks'].map(configured))
        )
      );
    });

    it('shows the backlog of the others and warns about it', async () => {
      render(<DashboardHomeEnhanced />);
      const others = await screen.findByRole('link', { name: 'Other queues' });
      const row = others.parentElement!.parentElement!;
      expect(row).toHaveTextContent('40,000 pending');
      expect(row.nextElementSibling).toHaveTextContent('a00');
      expect(
        await screen.findByText('Other queues hold 40,000 of 40,020 pending jobs')
      ).toBeInTheDocument();
    });

    it('does not warn about the others when the server lists the busiest queues', async () => {
      server.use(
        http.get(`${API_BASE}/api/v1/dashboard`, () =>
          HttpResponse.json(
            dashboard({
              jobs: { scheduled: 0, pending: 130 },
              workers: { total: 1, healthy: 1, unhealthy: 0, offline: 0 },
              queues: names
                .slice(0, 20)
                .map((name) => ({ name, pending: 1, processing: 0, paused: false })),
            })
          )
        )
      );
      render(<DashboardHomeEnhanced />);
      const others = await screen.findByRole('link', { name: 'Other queues' });
      expect(others.parentElement!.parentElement!).toHaveTextContent('110 pending');
      expect(screen.queryByText(/Other queues hold/)).not.toBeInTheDocument();
    });

    it('never shows a zero for a queue it did not count', async () => {
      server.use(
        http.get(`${API_BASE}/api/v1/queues`, () =>
          HttpResponse.json([
            ...names.map(configured),
            { ...configured('webhooks'), enabled: false },
          ])
        )
      );
      render(<DashboardHomeEnhanced />);
      const link = await screen.findByRole('link', { name: 'webhooks' });
      const row = link.parentElement!.parentElement!;
      expect(row).toHaveTextContent('— pending');
      expect(row).not.toHaveTextContent('0 pending');
    });
  });

  it('asks for the newest failures and shows when they failed', async () => {
    let query = new URLSearchParams();
    server.use(
      http.get(`${API_BASE}/api/v1/dashboard`, () =>
        HttpResponse.json(dashboard({ jobs: { scheduled: 0 } }))
      ),
      http.get(`${API_BASE}/api/v1/jobs`, ({ request }) => {
        query = new URL(request.url).searchParams;
        return HttpResponse.json([]);
      })
    );
    render(<DashboardHomeEnhanced />);
    await screen.findByText('No recent failures');
    expect(query.get('order_by')).toBe('updated_at');
    expect(query.get('order_dir')).toBe('desc');
  });

  it('includes a paused queue that the overview omitted', async () => {
    server.use(
      http.get(`${API_BASE}/api/v1/dashboard`, () =>
        HttpResponse.json(dashboard({ jobs: { scheduled: 0 }, queues: [] }))
      ),
      http.get(`${API_BASE}/api/v1/queues`, () =>
        HttpResponse.json([
          {
            queue_name: 'billing',
            max_retries: 3,
            default_timeout: 30,
            enabled: false,
          },
        ])
      )
    );

    render(<DashboardHomeEnhanced />);
    // Once in the live drawing, once in the list of queues.
    expect(await screen.findAllByText('billing')).toHaveLength(2);
    expect(screen.getByText('Paused')).toBeInTheDocument();
    expect(screen.getByText(/1 queue paused/)).toBeInTheDocument();
    expect(stat('Queues paused')).toHaveTextContent('1 / 1');
    expect(screen.queryByText('No queues configured')).not.toBeInTheDocument();
    expect(screen.queryByText(/All systems normal/)).not.toBeInTheDocument();
  });
});
