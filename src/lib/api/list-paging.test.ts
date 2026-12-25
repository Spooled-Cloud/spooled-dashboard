import { describe, it, expect } from 'vitest';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/mocks/server';
import { queuesAPI } from './queues';
import { workersAPI } from './workers';

const API = 'https://api.spooled.cloud/api/v1';

const queueRow = (i: number) => ({
  queue_name: `queue-${String(i).padStart(4, '0')}`,
  max_retries: 3,
  default_timeout: 300,
  enabled: true,
});

const workerRow = (i: number) => ({
  id: `worker-${i}`,
  queue_name: 'emails',
  hostname: `host-${i}`,
  status: 'healthy',
  current_jobs: 0,
  max_concurrency: 1,
  last_heartbeat: '2026-01-01T00:00:00Z',
});

/** A server that pages with `limit` / `offset` and says whether more follows. */
function paging<T>(path: string, rows: T[], offsets: number[]) {
  return http.get(`${API}/${path}`, ({ request }) => {
    const url = new URL(request.url);
    const limit = Number(url.searchParams.get('limit') ?? 100);
    const offset = Number(url.searchParams.get('offset') ?? 0);
    offsets.push(offset);
    return HttpResponse.json(rows.slice(offset, offset + limit) as object[], {
      headers: { 'X-Has-More': String(offset + limit < rows.length) },
    });
  });
}

describe('queue and worker lists', () => {
  it.each([
    ['queues', 250, [0, 100, 200]],
    ['queues', 200, [0, 100]],
  ])('reads every page of %s (%i rows)', async (_, count, expected) => {
    const offsets: number[] = [];
    server.use(
      paging(
        'queues',
        Array.from({ length: count }, (_, i) => queueRow(i)),
        offsets
      )
    );

    const list = await queuesAPI.list();

    expect(list.queues).toHaveLength(count);
    expect(list.complete).toBe(true);
    expect(offsets).toEqual(expected);
  });

  it('reads every page of the workers', async () => {
    const offsets: number[] = [];
    server.use(
      paging(
        'workers',
        Array.from({ length: 130 }, (_, i) => workerRow(i)),
        offsets
      )
    );

    const list = await workersAPI.list();

    expect(list.workers).toHaveLength(130);
    expect(list.complete).toBe(true);
    expect(offsets).toEqual([0, 100]);
  });

  it('stops after the first page of a server that cannot page the workers', async () => {
    let requests = 0;
    server.use(
      http.get(`${API}/workers`, () => {
        requests += 1;
        return HttpResponse.json(Array.from({ length: 100 }, (_, i) => workerRow(i)));
      })
    );

    const list = await workersAPI.list();

    expect(requests).toBe(1);
    expect(list.workers).toHaveLength(100);
    expect(new Set(list.workers.map((w) => w.id)).size).toBe(100);
    expect(list.complete).toBe(false);
  });

  it('takes a short page without the header as the whole list', async () => {
    server.use(http.get(`${API}/workers`, () => HttpResponse.json([workerRow(1)])));

    await expect(workersAPI.list()).resolves.toMatchObject({ complete: true });
  });

  it('shows a row once when a later page repeats it', async () => {
    server.use(
      http.get(`${API}/queues`, () =>
        HttpResponse.json(
          Array.from({ length: 100 }, (_, i) => queueRow(i)),
          {
            headers: { 'X-Has-More': 'true' },
          }
        )
      )
    );

    const list = await queuesAPI.list();

    expect(list.queues).toHaveLength(100);
    expect(list.complete).toBe(false);
  });
});
