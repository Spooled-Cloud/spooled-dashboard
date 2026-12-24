import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import userEvent from '@testing-library/user-event';
import { render, screen, waitFor } from '@/test/utils';
import { server } from '@/test/mocks/server';
import { clearAdminKey, setAdminKey } from '@/lib/api/admin';
import { CreateOrganizationDialog } from './CreateOrganizationDialog';

const URL = 'https://api.spooled.cloud/api/v1/admin/organizations';

describe('CreateOrganizationDialog', () => {
  let bodies: Record<string, unknown>[];
  let onSuccess: ReturnType<typeof vi.fn<() => void>>;

  beforeEach(() => {
    bodies = [];
    onSuccess = vi.fn<() => void>();
    setAdminKey('admin-key');
    server.use(
      http.post(URL, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        bodies.push(body);
        return HttpResponse.json(
          {
            organization: {
              id: 'org-9',
              name: body.name,
              slug: body.slug,
              plan_tier: body.plan_tier ?? 'enterprise',
              billing_email: null,
              created_at: '2026-01-01T00:00:00Z',
              updated_at: '2026-01-01T00:00:00Z',
            },
            api_key: {
              id: 'key-9',
              key: 'sp_live_only_once',
              name: 'Initial Admin Key',
              created_at: '2026-01-01T00:00:00Z',
            },
          },
          { status: 201 }
        );
      })
    );
  });
  afterEach(() => clearAdminKey());

  async function open() {
    const user = userEvent.setup();
    render(<CreateOrganizationDialog onSuccess={onSuccess} />);
    await user.click(screen.getByRole('button', { name: /create organization/i }));
    return { user, name: await screen.findByLabelText('Organization Name') };
  }
  const submit = () => screen.getByRole('button', { name: 'Create Organization' });

  it('leaves the plan to the server unless one is chosen', async () => {
    const { user, name } = await open();
    await user.type(name, 'Acme Corp');
    await user.click(submit());

    expect(await screen.findByTestId('admin-created-api-key')).toHaveTextContent(
      'sp_live_only_once'
    );
    expect(bodies).toEqual([{ name: 'Acme Corp', slug: 'acme-corp' }]);
    expect(screen.getByText('enterprise')).toBeInTheDocument();
  });

  it('makes a slug the API accepts, and keeps one that was edited', async () => {
    const { user, name } = await open();
    const slug = screen.getByLabelText('Slug');
    await user.type(name, '3M');
    expect(slug).toHaveValue('org-3m');
    await user.clear(slug);
    await user.type(slug, 'mmm');
    await user.type(name, ' Company');
    expect(slug).toHaveValue('mmm');
  });

  it('reloads the page data however it is closed, and asks before the key is lost', async () => {
    const { user, name } = await open();
    await user.type(name, 'Acme Corp');
    await user.click(submit());
    const key = await screen.findByTestId('admin-created-api-key');

    await user.keyboard('{Escape}');
    expect(key).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close without copying' }));

    await waitFor(() => expect(key).not.toBeInTheDocument());
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('shows why the API refused', async () => {
    server.use(
      http.post(URL, () =>
        HttpResponse.json(
          { code: 'CONFLICT', message: "Slug 'acme-corp' is already taken" },
          { status: 409 }
        )
      )
    );
    const { user, name } = await open();
    await user.type(name, 'Acme Corp');
    await user.click(submit());
    expect(await screen.findByText(/already taken/)).toBeInTheDocument();
    expect(onSuccess).not.toHaveBeenCalled();
  });
});
