import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { http, HttpResponse } from 'msw';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { render, screen, waitFor, within, mockAuthenticatedState } from '@/test/utils';
import { server } from '@/test/mocks/server';
import { queryClient } from '@/lib/query-client';
import { mockWebhooks } from '@/test/mocks/handlers';
import { WebhooksListPage } from './WebhooksListPage';

const API_BASE = 'https://api.spooled.cloud';

describe('WebhooksListPage', () => {
  beforeEach(async () => {
    await mockAuthenticatedState();
    // Pages share the app-wide query client: start every test from an empty cache.
    queryClient.clear();
  });

  it('shows the delivery format of each webhook', async () => {
    server.use(
      http.get(`${API_BASE}/api/v1/outgoing-webhooks`, () =>
        HttpResponse.json([
          { ...mockWebhooks[0], format: 'slack' },
          { ...mockWebhooks[0], id: 'webhook-2', name: 'Team channel', format: 'teams' },
          { ...mockWebhooks[0], id: 'webhook-3', name: 'Plain', format: 'json' },
        ])
      )
    );
    render(<WebhooksListPage />);

    expect(await screen.findByTestId('webhook-format-webhook-1')).toHaveTextContent('Slack');
    expect(screen.getByTestId('webhook-format-webhook-2')).toHaveTextContent('Microsoft Teams');
    expect(screen.getByTestId('webhook-format-webhook-3')).toHaveTextContent('JSON');
  });

  it('shows no format for a backend that does not send one (0.1.121)', async () => {
    server.use(
      http.get(`${API_BASE}/api/v1/outgoing-webhooks`, () => {
        const { format: _format, ...older } = mockWebhooks[0];
        return HttpResponse.json([older]);
      })
    );
    render(<WebhooksListPage />);

    expect(await screen.findByText('Slack Notifications')).toBeInTheDocument();
    expect(screen.queryByTestId('webhook-format-webhook-1')).not.toBeInTheDocument();
  });

  it('opens the edit dialog with the webhook format', async () => {
    const user = userEvent.setup();
    render(<WebhooksListPage />);
    await user.click(await screen.findByTitle('Edit Webhook'));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Format')).toHaveValue('slack');
  });

  it('shows the incoming webhook log below the outgoing webhooks', async () => {
    render(<WebhooksListPage />);

    const log = await screen.findByTestId('inbound-webhook-log');
    expect(within(log).getByText('Incoming webhook log')).toBeInTheDocument();
    expect((await within(log).findAllByText('order.created')).length).toBeGreaterThan(0);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Outgoing Webhooks' })
    ).toBeInTheDocument();
  });

  it('keeps the outgoing webhooks when the log is refused for this key (403)', async () => {
    let logCalls = 0;
    server.use(
      http.get(`${API_BASE}/api/v1/webhooks/deliveries`, () => {
        logCalls += 1;
        return HttpResponse.json(
          {
            code: 'ACCESS_DENIED',
            message: 'Queue-scoped API keys cannot read the inbound webhook log',
          },
          { status: 403 }
        );
      })
    );
    render(<WebhooksListPage />);

    expect(await screen.findByText('Slack Notifications')).toBeInTheDocument();
    await waitFor(() => expect(logCalls).toBeGreaterThan(0));
    await waitFor(() =>
      expect(screen.queryByTestId('inbound-webhook-log')).not.toBeInTheDocument()
    );
    expect(screen.getByText('Slack Notifications')).toBeInTheDocument();
  });

  describe('deep link /settings/webhooks?webhook={id}', () => {
    // /settings/webhooks/{id} redirects to this address on the server.
    const open = (search: string, hash = '') =>
      window.history.replaceState({}, '', `/settings/webhooks${search}${hash}`);

    afterEach(() => {
      window.history.replaceState({}, '', '/');
      // Toasts are kept outside the components and a new Toaster shows the ones still open.
      toast.dismiss();
    });

    it('opens that webhook’s delivery history and keeps the address a deep link', async () => {
      open('?webhook=webhook-1');
      render(<WebhooksListPage />);

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Delivery History')).toBeInTheDocument();
      expect(within(dialog).getByText(/Deliveries to "Slack Notifications"/)).toBeInTheDocument();
      expect(window.location.pathname + window.location.search).toBe(
        '/settings/webhooks?webhook=webhook-1'
      );
    });

    it('drops the id from the address when the history is closed', async () => {
      const user = userEvent.setup();
      open('?webhook=webhook-1', '#incoming-webhook-log');
      render(<WebhooksListPage />);

      const dialog = await screen.findByRole('dialog');
      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(window.location.pathname + window.location.search).toBe('/settings/webhooks');
      expect(dialog).not.toBeInTheDocument();
      expect(window.location.hash).toBe('#incoming-webhook-log');
    });

    it('puts the id in the address when the history button is used', async () => {
      const user = userEvent.setup();
      open('');
      render(<WebhooksListPage />);

      await user.click(await screen.findByTitle('View Delivery History'));
      await screen.findByRole('dialog');
      expect(window.location.search).toBe('?webhook=webhook-1');
    });

    it('shows the list with a toast when the id is not a webhook of this organization', async () => {
      open('?webhook=does-not-exist');
      render(<WebhooksListPage />);

      expect(await screen.findByText('Webhook not found')).toBeInTheDocument();
      expect(screen.getByText('Slack Notifications')).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(window.location.pathname + window.location.search).toBe('/settings/webhooks');
    });

    it('opens nothing without the query', async () => {
      open('');
      render(<WebhooksListPage />);

      expect(await screen.findByText('Slack Notifications')).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.queryByText('Webhook not found')).not.toBeInTheDocument();
    });
  });

  it('tests a disabled webhook and keeps its posting secret off the page', async () => {
    let tested = '';
    server.use(
      http.get(`${API_BASE}/api/v1/outgoing-webhooks`, () =>
        HttpResponse.json([
          {
            ...mockWebhooks[0],
            url: 'https://hooks.slack.com/services/T000/B000/s3cr3tTOKEN',
            format: 'slack',
            enabled: false,
            last_status: 'auto_disabled',
            failure_count: 20,
          },
        ])
      ),
      http.post(`${API_BASE}/api/v1/outgoing-webhooks/:id/test`, ({ params }) => {
        tested = String(params.id);
        return HttpResponse.json({ success: true, status_code: 200, response_time_ms: 5 });
      })
    );
    const user = userEvent.setup();
    render(<WebhooksListPage />);
    const button = await screen.findByRole('button', { name: 'Test' });
    expect(document.body.textContent).not.toContain('s3cr3t');
    expect(button).toBeEnabled();
    await user.click(button);
    await waitFor(() => expect(tested).toBe(mockWebhooks[0].id));
  });
});
