/** Retry results, paging and selection of the dead-letter page. */
import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { server } from '@/test/mocks/server';
import { render, screen, waitFor, mockAuthenticatedState } from '@/test/utils';
import { queryClient } from '@/lib/query-client';
import { DeadLetterActionBar } from '@/components/dashboard/DashboardHomeEnhanced';
import { DeadLetterQueuePage } from './DeadLetterQueuePage';

vi.mock('sonner', async (importOriginal) => ({
  ...(await importOriginal<typeof import('sonner')>()),
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), dismiss: vi.fn() },
}));

const API_BASE = 'https://api.spooled.cloud';

const rows = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `dead-${from + i}`,
    queue_name: 'emails',
    status: 'deadletter',
    priority: 0,
    attempt: 3,
    max_retries: 3,
    job_type: 'send',
    last_error: 'Connection refused',
    created_at: '2026-01-01T00:03:00Z',
    scheduled_at: null,
    started_at: '2026-01-01T00:03:30Z',
    completed_at: null,
  }));

/** The dead-letter list as the API pages it. */
function deadLetters(all: () => ReturnType<typeof rows>, total = () => all().length) {
  server.use(
    http.get(`${API_BASE}/api/v1/jobs/dlq`, ({ request }) => {
      const query = new URL(request.url).searchParams;
      const offset = Number(query.get('offset') ?? 0);
      const limit = Number(query.get('limit') ?? 50);
      const page = all().slice(offset, offset + limit);
      return HttpResponse.json(page, {
        headers: { 'X-Has-More': String(all().length > offset + limit) },
      });
    }),
    http.get(`${API_BASE}/api/v1/jobs/stats`, () =>
      HttpResponse.json({
        total: total(),
        pending: 0,
        scheduled: 0,
        processing: 0,
        completed: 0,
        failed: 0,
        cancelled: 0,
        deadletter: total(),
      })
    )
  );
}

async function retrySelected(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('checkbox', { name: 'Select all jobs on this page' }));
  await user.click(screen.getByRole('button', { name: /retry selected/i }));
  await user.click(await screen.findByRole('button', { name: 'Retry' }));
}

describe('dead-letter page', () => {
  beforeEach(async () => {
    await mockAuthenticatedState();
    queryClient.clear();
    vi.clearAllMocks();
  });

  it('warns about the jobs that stayed and keeps them selected', async () => {
    let left = rows(0, 3);
    deadLetters(() => left);
    server.use(
      http.post(`${API_BASE}/api/v1/jobs/dlq/retry`, () => {
        left = left.slice(1);
        return HttpResponse.json({
          retried_count: 1,
          retried_jobs: ['dead-0'],
          skipped_jobs: ['dead-1', 'dead-2'],
        });
      })
    );
    const user = userEvent.setup();
    render(<DeadLetterQueuePage />);
    await screen.findByText('Select all');
    await retrySelected(user);

    await waitFor(() => expect(toast.warning).toHaveBeenCalled());
    expect(vi.mocked(toast.warning).mock.calls[0][0]).toBe('1 of 3 jobs retried');
    expect(toast.success).not.toHaveBeenCalled();
    expect(await screen.findByText('2 selected')).toBeInTheDocument();
  });

  it('gives the reason of the API when one job cannot be retried', async () => {
    deadLetters(() => rows(0, 1));
    server.use(
      // The bulk route leaves such a job out without a word.
      http.post(`${API_BASE}/api/v1/jobs/dlq/retry`, () =>
        HttpResponse.json({ retried_count: 0, retried_jobs: [], skipped_jobs: [] })
      ),
      http.post(`${API_BASE}/api/v1/jobs/dead-0/retry`, () =>
        HttpResponse.json(
          {
            code: 'CONFLICT',
            message: 'Job belongs to a cancelled workflow and cannot be retried',
          },
          { status: 409 }
        )
      )
    );
    const user = userEvent.setup();
    render(<DeadLetterQueuePage />);
    await user.click(await screen.findByTitle('Retry job'));
    await user.click(await screen.findByRole('button', { name: 'Retry' }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Failed to retry jobs', {
        description: 'Job belongs to a cancelled workflow and cannot be retried',
      })
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('reaches the jobs after the first hundred', async () => {
    deadLetters(() => rows(0, 125));
    const user = userEvent.setup();
    render(<DeadLetterQueuePage />);
    expect(await screen.findByText('Select these 100')).toBeInTheDocument();
    expect(await screen.findByText('Page 1 of 2')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /next/i }));
    expect(
      await screen.findByRole('checkbox', { name: 'Select job dead-124' })
    ).toBeInTheDocument();
    expect(screen.getAllByRole('checkbox', { name: /select job/i })).toHaveLength(25);
  });

  it('steps back when the last page has become empty', async () => {
    let count = 125;
    deadLetters(() => rows(0, count));
    const user = userEvent.setup();
    render(<DeadLetterQueuePage />);
    await user.click(await screen.findByRole('button', { name: /next/i }));
    await screen.findByRole('checkbox', { name: 'Select job dead-124' });

    count = 90;
    await user.click(screen.getByRole('button', { name: /refresh/i }));
    expect(await screen.findByRole('checkbox', { name: 'Select job dead-0' })).toBeInTheDocument();
    expect(screen.queryByText(/queue is empty/i)).not.toBeInTheDocument();
  });

  it('forgets selected jobs that left the list', async () => {
    let from = 0;
    deadLetters(() => rows(from, 3));
    const user = userEvent.setup();
    render(<DeadLetterQueuePage />);
    await user.click(await screen.findByRole('checkbox', { name: 'Select job dead-0' }));
    await user.click(screen.getByRole('checkbox', { name: 'Select job dead-1' }));
    expect(screen.getByText('Retry Selected (2)')).toBeInTheDocument();

    from = 1;
    await act(() => queryClient.refetchQueries());
    expect(await screen.findByText('Retry Selected (1)')).toBeInTheDocument();
  });

  it('does not call the queue empty when only the filter has no match', async () => {
    deadLetters(() => []);
    const user = userEvent.setup();
    render(<DeadLetterQueuePage />);
    await screen.findByText('Dead-letter queue is empty');
    await user.type(screen.getByPlaceholderText('Filter by queue...'), 'nope');
    expect(await screen.findByText('No dead-lettered jobs in "nope"')).toBeInTheDocument();
  });

  it('Retry all on the home page says when only a part went back', async () => {
    server.use(
      http.post(`${API_BASE}/api/v1/jobs/dlq/retry`, () =>
        HttpResponse.json({ retried_count: 0, retried_jobs: [], skipped_jobs: [] })
      )
    );
    const user = userEvent.setup();
    render(<DeadLetterActionBar />);
    await user.click(await screen.findByRole('button', { name: /retry all/i }));
    await user.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(toast.warning).toHaveBeenCalled());
    expect(vi.mocked(toast.warning).mock.calls[0][0]).toBe('No job was retried');
    expect(toast.success).not.toHaveBeenCalled();
  });
});
