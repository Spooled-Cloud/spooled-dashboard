import { describe, it, expect, beforeEach } from 'vitest';
import { http, HttpResponse } from 'msw';
import userEvent from '@testing-library/user-event';
import { render, screen, within, mockAuthenticatedState } from '@/test/utils';
import { server } from '@/test/mocks/server';
import { isVersionAtLeast, webhookEventsFor, type Webhook } from '@/lib/api/webhooks';
import { CreateWebhookDialog } from './CreateWebhookDialog';
import { WebhooksListPage } from './WebhooksListPage';
import { WebhookDeliveriesDialog } from './WebhookDeliveriesDialog';

const API = 'https://api.spooled.cloud/api/v1';

const offWebhook: Webhook = {
  id: 'webhook-off',
  organization_id: 'org-1',
  name: 'Alerts',
  url: 'https://hooks.example.com/x',
  events: ['job.failed'],
  enabled: false,
  last_status: 'auto_disabled',
  disabled_reason: '42 deliveries in a row failed. Last error: HTTP 503',
  failure_count: 42,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

describe('webhooks on backend 0.1.135', () => {
  beforeEach(async () => {
    await mockAuthenticatedState();
  });

  it('compares versions by number', () => {
    expect(isVersionAtLeast('0.1.135', '0.1.135')).toBe(true);
    expect(isVersionAtLeast('0.2.0', '0.1.135')).toBe(true);
    expect(isVersionAtLeast('0.1.134', '0.1.135')).toBe(false);
    expect(isVersionAtLeast('unknown', '0.1.135')).toBe(false);
  });

  it('keeps a subscription the webhook already has, whatever the version', () => {
    const values = webhookEventsFor(undefined, ['workflow.cancelled']).map((e) => e.value);
    expect(values).toContain('workflow.cancelled');
  });

  it('offers the cancelled workflow event', async () => {
    server.use(
      http.get(`${API}/dashboard`, () =>
        HttpResponse.json({ system: { version: '0.1.135' }, jobs: {}, queues: [], workers: {} })
      )
    );
    const user = userEvent.setup();
    render(<CreateWebhookDialog />);
    await user.click(screen.getByRole('button', { name: /create webhook/i }));
    const dialog = await screen.findByRole('dialog');

    const box = await within(dialog).findByRole('checkbox', { name: /workflow cancelled/i });
    expect(box).not.toBeChecked();
  });

  it('says why a webhook was switched off', async () => {
    server.use(http.get(`${API}/outgoing-webhooks`, () => HttpResponse.json([offWebhook])));

    render(<WebhooksListPage />);

    expect(await screen.findByText(/Why: 42 deliveries in a row failed/)).toBeInTheDocument();
    // Not "42/20", and no claim that it was switched off after twenty.
    expect(
      screen.getByText('42 consecutive failed deliveries', { exact: false })
    ).not.toHaveTextContent('/20');
    expect(screen.getByText('Disabled automatically')).toBeInTheDocument();
  });

  it('shows when a waiting delivery is sent again', async () => {
    server.use(
      http.get(`${API}/outgoing-webhooks/:id/deliveries`, () =>
        HttpResponse.json([
          {
            id: 'delivery-1',
            webhook_id: 'webhook-off',
            event: 'workflow.cancelled',
            payload: {},
            status: 'failed',
            attempts: 2,
            next_attempt_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
            created_at: new Date().toISOString(),
          },
        ])
      )
    );

    render(<WebhookDeliveriesDialog webhook={offWebhook} open onOpenChange={() => {}} />);

    expect(await screen.findByText(/Next attempt:/)).toHaveTextContent(/in about 1 hour/);
  });
});
