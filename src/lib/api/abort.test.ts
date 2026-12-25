import { describe, it, expect } from 'vitest';
import { delay, http, HttpResponse } from 'msw';
import { server } from '@/test/mocks/server';
import { jobsAPI } from './jobs';
import { queuesAPI } from './queues';
import { schedulesAPI } from './schedules';
import { workflowsAPI } from './workflows';

/** A read that nobody waits for any more ends with the signal of its query. */
describe('reading calls and their signal', () => {
  it.each([
    ['jobs', (signal: AbortSignal) => jobsAPI.list({}, { signal })],
    ['one job', (signal: AbortSignal) => jobsAPI.get('job-1', { signal })],
    ['queues', (signal: AbortSignal) => queuesAPI.list({ signal })],
    ['schedules', (signal: AbortSignal) => schedulesAPI.list({ signal })],
    ['workflows', (signal: AbortSignal) => workflowsAPI.listPage(1, { signal })],
  ])('%s', async (_, read) => {
    server.use(
      http.get('https://api.spooled.cloud/api/v1/*', async () => {
        await delay('infinite');
        return HttpResponse.json([]);
      })
    );
    const controller = new AbortController();
    const answer = read(controller.signal);

    controller.abort();

    await expect(answer).rejects.toMatchObject({ name: 'AbortError' });
  });
});
