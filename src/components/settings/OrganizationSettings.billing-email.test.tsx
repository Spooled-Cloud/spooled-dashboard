import { beforeEach, describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw';
import userEvent from '@testing-library/user-event';
import { mockAuthenticatedState, render, screen, waitFor } from '@/test/utils';
import { server } from '@/test/mocks/server';
import { mockOrganization } from '@/test/mocks/handlers';
import { queryClient } from '@/lib/query-client';
import { OrganizationSettingsPage } from './OrganizationSettings';

const API = 'https://api.spooled.cloud/api/v1';

describe('billing email in the organization form', () => {
  let sent: Record<string, unknown>[];

  beforeEach(async () => {
    await mockAuthenticatedState();
    queryClient.clear();
    sent = [];
    server.use(
      http.get(`${API}/organizations/${mockOrganization.id}`, () =>
        HttpResponse.json({ ...mockOrganization, billing_email: null })
      ),
      http.put(`${API}/organizations/${mockOrganization.id}`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        sent.push(body);
        return HttpResponse.json({ ...mockOrganization, ...body });
      })
    );
  });

  async function edit() {
    const user = userEvent.setup();
    render(<OrganizationSettingsPage />);
    const button = await screen.findByRole('button', { name: 'Edit' });
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    return { user, email: screen.getByLabelText('Billing Email') };
  }

  it('can be set, and only the change is sent', async () => {
    const { user, email } = await edit();
    await user.type(email, 'owner@example.test');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toEqual([{ billing_email: 'owner@example.test' }]));
  });

  it('asks for a new code after the address was changed', async () => {
    let address = 'first@example.test';
    server.use(
      http.get(`${API}/organizations/${mockOrganization.id}`, () =>
        HttpResponse.json({ ...mockOrganization, billing_email: address })
      ),
      http.put(`${API}/organizations/${mockOrganization.id}`, () => {
        address = 'second@example.test';
        return HttpResponse.json({ ...mockOrganization, billing_email: address });
      }),
      http.post(`${API}/organizations/billing-email/verification`, () =>
        HttpResponse.json({ status: 'code_sent', email_sent_to: 'f***@example.test' })
      )
    );
    const { user, email } = await edit();
    await user.click(await screen.findByRole('button', { name: /send confirmation code/i }));
    expect(await screen.findByText('Sent to f***@example.test')).toBeInTheDocument();

    await user.clear(email);
    await user.type(email, 'second@example.test');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByRole('button', { name: /send confirmation code/i })
    ).toBeInTheDocument();
    expect(screen.queryByText('Sent to f***@example.test')).not.toBeInTheDocument();
  });

  it('says what is wrong with an address before it is sent', async () => {
    const { user, email } = await edit();
    await user.type(email, 'owner');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/not a valid address/)).toBeInTheDocument();
    expect(sent).toEqual([]);
  });

  it('says that a name is too short', async () => {
    const { user } = await edit();
    const name = screen.getByLabelText('Organization Name');
    await user.clear(name);
    await user.type(name, 'ab');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/3 to 100 characters/)).toBeInTheDocument();
    expect(sent).toEqual([]);
  });
});
