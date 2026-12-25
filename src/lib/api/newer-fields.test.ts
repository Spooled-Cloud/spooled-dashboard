import { describe, it, expect } from 'vitest';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/mocks/server';
import { schedulesAPI } from './schedules';
import { jobsAPI } from './jobs';

const API = 'https://api.spooled.cloud/api/v1';

const scheduleRow = (id: string, last_run_status?: string | null) => ({
  id,
  organization_id: 'org-1',
  name: id,
  cron_expression: '0 * * * * *',
  timezone: 'UTC',
  queue_name: 'emails',
  payload_template: {},
  priority: 0,
  max_retries: 3,
  timeout_seconds: 300,
  is_active: true,
  run_count: 1,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  ...(last_run_status !== undefined && { last_run_status }),
});

describe('fields of backend 0.1.135', () => {
  it('reads how the last run of a schedule ended', async () => {
    server.use(
      http.get(`${API}/schedules`, () =>
        HttpResponse.json([
          scheduleRow('a', 'failed'),
          scheduleRow('b', 'success'),
          scheduleRow('c', 'running'),
          scheduleRow('d', null),
          scheduleRow('e'),
        ])
      )
    );

    const statuses = (await schedulesAPI.list()).map((schedule) => schedule.last_run_status);

    expect(statuses).toEqual(['failed', 'success', 'running', undefined, undefined]);
  });

  it('dates the failure of a listed job by its last change', async () => {
    const row = {
      id: 'job-9',
      queue_name: 'emails',
      status: 'deadletter',
      priority: 0,
      attempt: 3,
      max_retries: 3,
      created_at: '2026-01-01T00:00:00Z',
    };
    server.use(
      http.get(`${API}/jobs`, () =>
        HttpResponse.json([
          { ...row, updated_at: '2026-01-03T00:00:00Z' },
          { ...row, id: 'job-10' },
        ])
      )
    );

    const { data } = await jobsAPI.list();

    expect(data.map((job) => job.failed_at)).toEqual(['2026-01-03T00:00:00Z', undefined]);
    // The API sends no backoff type, so the model has none to show.
    expect(data[0]).not.toHaveProperty('backoff_type');
  });
});
