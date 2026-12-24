import { describe, expect, it, beforeEach } from 'vitest';
import { http, HttpResponse } from 'msw';
import { render, screen, mockAuthenticatedState } from '@/test/utils';
import { server } from '@/test/mocks/server';
import { queryClient } from '@/lib/query-client';
import { useAuthStore } from '@/stores/auth';
import { OrganizationSettingsPage } from './OrganizationSettings';

const API_BASE = 'https://api.spooled.cloud';

describe('Organization settings active API key count', () => {
  beforeEach(async () => {
    await mockAuthenticatedState();
    queryClient.clear();
  });

  const key = (id: string, over: object = {}) => ({
    id,
    name: id,
    queues: ['*'],
    is_active: true,
    is_system: false,
    created_at: '2026-01-01T00:00:00Z',
    ...over,
  });

  it('counts the keys that work, like the API keys page', async () => {
    server.use(
      http.get(`${API_BASE}/api/v1/api-keys`, () =>
        HttpResponse.json([
          key('live'),
          key('sign-in', { is_system: true }),
          key('expired', { expires_at: '2020-01-01T00:00:00Z' }),
          key('revoked', { is_active: false }),
        ])
      )
    );
    render(<OrganizationSettingsPage />);
    expect(await screen.findByTestId('active-api-key-count')).toHaveTextContent(/^2$/);
  });

  it('shows Unavailable instead of 0 when the keys cannot be listed', async () => {
    server.use(
      http.get(`${API_BASE}/api/v1/api-keys`, () =>
        HttpResponse.json({ code: 'FORBIDDEN', message: 'administer API keys' }, { status: 403 })
      )
    );
    render(<OrganizationSettingsPage />);
    expect(await screen.findByTestId('active-api-key-count')).toHaveTextContent('Unavailable');
  });

  it('offers a queue-scoped key nothing that ends in a 403', async () => {
    const refused: string[] = [];
    const refuse = ({ request }: { request: Request }) => {
      refused.push(new URL(request.url).pathname);
      return HttpResponse.json({ code: 'ACCESS_DENIED', message: 'no' }, { status: 403 });
    };
    server.use(
      http.get(`${API_BASE}/api/v1/api-keys`, refuse),
      http.get(`${API_BASE}/api/v1/organizations/usage`, refuse),
      http.get(`${API_BASE}/api/v1/organizations/webhook-token`, refuse)
    );
    const user = useAuthStore.getState().user!;
    useAuthStore.setState({ user: { ...user, queues: ['emails'] } });

    render(<OrganizationSettingsPage />);
    expect(await screen.findByTestId('active-api-key-count')).toHaveTextContent('Unavailable');
    expect(await screen.findByText('Slug')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /confirmation code/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /manage api keys/i })).not.toBeInTheDocument();
    expect(refused).toEqual([]);
  });
});
