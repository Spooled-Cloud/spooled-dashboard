/** A request that failed must not read as "there is nothing". */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { render, screen, mockAuthenticatedState } from '@/test/utils';
import { server } from '@/test/mocks/server';
import { queryClient } from '@/lib/query-client';
import { DashboardHome } from '@/components/dashboard/DashboardHome';
import { QueueDetailsPage } from '@/components/queues/QueueDetailsPage';
import { ScheduleDetailsPage } from '@/components/schedules/ScheduleDetailsPage';
import { OrganizationSettingsPage } from '@/components/settings/OrganizationSettings';

const API_BASE = 'https://api.spooled.cloud';

function refuse(path: string) {
  server.use(
    http.get(`${API_BASE}${path}`, () =>
      HttpResponse.json(
        { code: 'RATE_LIMIT_EXCEEDED', message: 'Rate limit exceeded' },
        { status: 429 }
      )
    )
  );
}

describe('a part of a page that could not be loaded', () => {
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

  it('schedule history', async () => {
    refuse('/api/v1/schedules/:id/history');
    render(<ScheduleDetailsPage scheduleId="schedule-1" />);
    expect(await screen.findByText('Could not load the execution history')).toBeInTheDocument();
    expect(screen.queryByText('No execution history yet')).not.toBeInTheDocument();
  });

  it('queue statistics', async () => {
    refuse('/api/v1/queues/:name/stats');
    render(<QueueDetailsPage queueName="default" />);
    expect(await screen.findByText('Could not load the queue statistics')).toBeInTheDocument();
  });

  it('workers of a queue', async () => {
    refuse('/api/v1/workers');
    render(<QueueDetailsPage queueName="default" />);
    expect(await screen.findByText('Could not load the workers')).toBeInTheDocument();
    expect(screen.queryByText('No Workers')).not.toBeInTheDocument();
  });

  it('recent failures on the home page', async () => {
    refuse('/api/v1/jobs');
    render(<DashboardHome />);
    expect(await screen.findByText('Could not load recent failures')).toBeInTheDocument();
    expect(screen.queryByText('No recent failures')).not.toBeInTheDocument();
  });

  it('organization details', async () => {
    refuse('/api/v1/organizations/:id');
    render(<OrganizationSettingsPage />);
    expect(await screen.findByText('Could not load the organization')).toBeInTheDocument();
    expect(screen.queryByText('Not set')).not.toBeInTheDocument();
  });
});
