import { afterEach, describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@/test/utils';
import { server } from '@/test/mocks/server';
import { adminAPI, clearAdminKey, getAdminKey, setAdminKey } from '@/lib/api/admin';
import { AdminLoginPage } from './AdminLoginPage';

const STATS = 'https://api.spooled.cloud/api/v1/admin/stats';

describe('admin sign-in', () => {
  afterEach(() => clearAdminKey());

  it.each([
    [
      'a wrong key',
      () => HttpResponse.json({ error: 'invalid_admin_key', message: 'no' }, { status: 401 }),
      'Invalid admin key',
    ],
    [
      'a server without an admin key',
      () =>
        HttpResponse.json(
          {
            error: 'admin_not_configured',
            message: 'Admin access is not configured on this server',
          },
          { status: 401 }
        ),
      'Admin access is not configured on this server',
    ],
    [
      'the rate limit',
      () => HttpResponse.json({ code: 'RATE_LIMITED', message: 'Slow down' }, { status: 429 }),
      'Slow down',
    ],
    ['a broken server', () => new HttpResponse('oops', { status: 502 }), 'answered 502'],
    ['no connection', () => HttpResponse.error(), 'Could not reach the server'],
  ])('tells %s apart', async (_name, answer, text) => {
    server.use(http.get(STATS, answer));
    const user = userEvent.setup();
    render(<AdminLoginPage />);
    await user.type(document.querySelector('input[type="password"]')!, 'key');
    await user.click(screen.getByRole('button', { name: /access|sign in|log ?in/i }));
    expect(await screen.findByText(new RegExp(text))).toBeInTheDocument();
    expect(getAdminKey()).toBeNull();
  });

  it('forgets a key the server no longer takes, and keeps the code of an error', async () => {
    setAdminKey('old');
    server.use(
      http.get(STATS, () =>
        HttpResponse.json({ error: 'invalid_admin_key', message: 'no' }, { status: 401 })
      )
    );
    await expect(adminAPI.getStats()).rejects.toMatchObject({ code: 'invalid_admin_key' });
    expect(getAdminKey()).toBeNull();

    setAdminKey('new');
    server.use(
      http.get(STATS, () =>
        HttpResponse.json({ code: 'INTERNAL_ERROR', message: 'no' }, { status: 500 })
      )
    );
    await expect(adminAPI.getStats()).rejects.toMatchObject({ code: 'INTERNAL_ERROR' });
    expect(getAdminKey()).toBe('new');
  });
});
