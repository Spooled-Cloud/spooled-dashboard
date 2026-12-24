import { describe, it, expect, beforeEach, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import userEvent from '@testing-library/user-event';
import { fireEvent } from '@testing-library/react';
import { render, screen, waitFor, mockAuthenticatedState } from '@/test/utils';
import { server } from '@/test/mocks/server';
import { CreateApiKeyDialog } from './CreateApiKeyDialog';

const API_BASE = 'https://api.spooled.cloud';

async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  render(<CreateApiKeyDialog />);
  await user.click(screen.getByRole('button', { name: /create api key/i }));
  return screen.findByLabelText(/key name/i);
}

describe('CreateApiKeyDialog', () => {
  beforeEach(async () => {
    await mockAuthenticatedState();
  });

  it('sends the expiration as an RFC 3339 instant, not a bare datetime-local value', async () => {
    let body: Record<string, unknown> = {};
    server.use(
      http.post(`${API_BASE}/api/v1/api-keys`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          { id: 'k', name: 'ci', key: 'sp_test_abc', created_at: '2026-10-11T00:00:00Z' },
          { status: 201 }
        );
      })
    );
    const user = userEvent.setup();
    const name = await openDialog(user);
    await user.type(name, 'ci');
    const future = new Date(Date.now() + 7 * 24 * 3600 * 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    const local = `${future.getFullYear()}-${pad(future.getMonth() + 1)}-${pad(future.getDate())}T${pad(future.getHours())}:${pad(future.getMinutes())}`;
    const expiry = screen.getByLabelText(/expiration/i);
    await user.type(expiry, local);
    await user.click(screen.getAllByRole('button', { name: /create api key/i }).pop()!);

    await waitFor(() => expect(body.name).toBe('ci'));
    const sent = body.expires_at as string;
    expect(sent).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/);
    expect(new Date(sent).getTime()).toBe(new Date(local).getTime());
  });

  it('rejects an expiration in the past without calling the API', async () => {
    let called = false;
    server.use(
      http.post(`${API_BASE}/api/v1/api-keys`, () => {
        called = true;
        return HttpResponse.json({}, { status: 201 });
      })
    );
    const user = userEvent.setup();
    const name = await openDialog(user);
    await user.type(name, 'ci');
    await user.type(screen.getByLabelText(/expiration/i), '2020-01-01T10:00');
    await user.click(screen.getAllByRole('button', { name: /create api key/i }).pop()!);

    expect(await screen.findByText(/must be in the future/i)).toBeInTheDocument();
    expect(called).toBe(false);
  });

  describe('copying the new key', () => {
    function createKeyResponse() {
      return http.post(`${API_BASE}/api/v1/api-keys`, () =>
        HttpResponse.json(
          { id: 'k', name: 'ci', key: 'sp_test_abc', created_at: '2026-10-11T00:00:00Z' },
          { status: 201 }
        )
      );
    }

    async function createKey(user: ReturnType<typeof userEvent.setup>) {
      const name = await openDialog(user);
      await user.type(name, 'ci');
      await user.click(screen.getAllByRole('button', { name: /create api key/i }).pop()!);
      return screen.findByRole('button', { name: /copy/i });
    }

    it('shows Copied! once the key is on the clipboard', async () => {
      server.use(createKeyResponse());
      const user = userEvent.setup();
      const writeText = vi.spyOn(navigator.clipboard, 'writeText');
      await user.click(await createKey(user));
      expect(await screen.findByText('Copied!')).toBeInTheDocument();
      expect(writeText).toHaveBeenCalledWith('sp_test_abc');
    });

    it('points at the key field when the clipboard is blocked', async () => {
      server.use(createKeyResponse());
      const user = userEvent.setup();
      vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('NotAllowedError'));
      await user.click(await createKey(user));
      expect(await screen.findByText(/could not copy automatically/i)).toBeInTheDocument();
      expect(screen.queryByText('Copied!')).not.toBeInTheDocument();
    });
  });

  it('documents prefix queue patterns such as orders.*', async () => {
    const user = userEvent.setup();
    await openDialog(user);
    expect(screen.getByText('orders.*')).toBeInTheDocument();
  });

  describe('the key that is shown once', () => {
    async function createKey() {
      const user = userEvent.setup();
      const name = await openDialog(user);
      await user.type(name, 'ci');
      await user.click(screen.getAllByRole('button', { name: /create api key/i }).pop()!);
      const field = (await screen.findByLabelText('API Key')) as HTMLInputElement;
      return { user, field };
    }

    it('stays when Esc is pressed before it was copied', async () => {
      const { user, field } = await createKey();
      await user.keyboard('{Escape}');

      expect(field).toBeInTheDocument();
      expect(screen.getByText(/have not copied this key yet/i)).toBeInTheDocument();

      await user.keyboard('{Escape}');
      expect(field).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Close without copying' }));
      await waitFor(() => expect(field).not.toBeInTheDocument());
    });

    it('closes at once after it was copied, with the button or by hand', async () => {
      const { user, field } = await createKey();
      fireEvent.copy(field);
      await user.keyboard('{Escape}');
      await waitFor(() => expect(field).not.toBeInTheDocument());
    });
  });

  it('stays open while the key is being made', async () => {
    let answer = () => {};
    server.use(
      http.post(`${API_BASE}/api/v1/api-keys`, async () => {
        await new Promise<void>((resolve) => (answer = resolve));
        return HttpResponse.json(
          { id: 'k', name: 'ci', key: 'sp_test_abc', created_at: '2026-10-11T00:00:00Z' },
          { status: 201 }
        );
      })
    );
    const user = userEvent.setup();
    await user.type(await openDialog(user), 'ci');
    await user.click(screen.getAllByRole('button', { name: /create api key/i }).pop()!);
    await screen.findByText('Creating...');
    await user.keyboard('{Escape}');
    answer();
    expect(await screen.findByLabelText('API Key')).toHaveValue('sp_test_abc');
  });

  it('refuses a name the API refuses, and does not suggest one', async () => {
    let called = false;
    server.use(
      http.post(`${API_BASE}/api/v1/api-keys`, () => {
        called = true;
        return HttpResponse.json({ code: 'VALIDATION_ERROR', message: 'no' }, { status: 400 });
      })
    );
    const user = userEvent.setup();
    const name = await openDialog(user);
    expect(name.getAttribute('placeholder')).not.toContain('/');
    await user.type(name, 'CI/CD Pipeline');
    await user.click(screen.getAllByRole('button', { name: /create api key/i }).pop()!);
    expect(await screen.findByRole('alert')).toHaveTextContent('can only contain letters');
    expect(called).toBe(false);
  });

  it('forgets what was typed when it is cancelled', async () => {
    const user = userEvent.setup();
    const name = await openDialog(user);
    await user.type(name, 'CI/CD');
    await user.click(screen.getAllByRole('button', { name: /create api key/i }).pop()!);
    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: /create api key/i }));
    expect(await screen.findByLabelText(/key name/i)).toHaveValue('');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
