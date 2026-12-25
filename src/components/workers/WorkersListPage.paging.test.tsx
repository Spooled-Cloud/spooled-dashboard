import { describe, it, expect, beforeEach } from 'vitest';
import { http, HttpResponse } from 'msw';
import { mockAuthenticatedState, render, screen, waitFor } from '@/test/utils';
import { server } from '@/test/mocks/server';
import { queryClient } from '@/lib/query-client';
import { WorkersListPage } from './WorkersListPage';

const API = 'https://api.spooled.cloud/api/v1';

const workers = Array.from({ length: 100 }, (_, i) => ({
  id: `worker-${i}`,
  queue_name: 'emails',
  hostname: `host-${i}`,
  status: 'healthy',
  current_jobs: 0,
  max_concurrency: 1,
  last_heartbeat: new Date().toISOString(),
}));

describe('a worker list the server cannot page', () => {
  beforeEach(async () => {
    queryClient.clear();
    await mockAuthenticatedState();
  });

  it('says that it is cut off, and shows the offline workers the overview counted', async () => {
    server.use(
      http.get(`${API}/workers`, () => HttpResponse.json(workers)),
      http.get(`${API}/dashboard`, () =>
        HttpResponse.json({
          system: {},
          jobs: {},
          queues: [],
          workers: { total: 130, healthy: 100, unhealthy: 30, offline: 30 },
        })
      )
    );

    render(<WorkersListPage />);

    expect(await screen.findByText(/only the 100 workers/i)).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByText('Offline', { exact: true }).parentElement).toHaveTextContent('30')
    );
  });
});
