import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw';
import userEvent from '@testing-library/user-event';
import { render, screen, waitFor, within } from '@/test/utils';
import { server } from '@/test/mocks/server';
import { clearAdminKey, setAdminKey } from '@/lib/api/admin';
import { AdminOrganizationDetail } from './AdminOrganizationDetail';

const API = 'https://api.spooled.cloud/api/v1/admin';
const ORG = `${API}/organizations/org-9`;

const limits = {
  tier: 'free',
  display_name: 'Free',
  max_jobs_per_day: 500,
  max_active_jobs: 10,
  max_queues: 5,
  max_workers: 2,
  max_api_keys: 2,
  max_schedules: 2,
  max_workflows: 2,
  max_webhooks: 2,
  max_payload_size_bytes: 65536,
  rate_limit_requests_per_second: 5,
  rate_limit_burst: 10,
  job_retention_days: 7,
  history_retention_days: 7,
};
const item = { current: 0, limit: 5, percentage: 0, is_disabled: false };
const org = {
  id: 'org-9',
  name: 'Acme',
  slug: 'acme',
  plan_tier: 'free',
  billing_email: null,
  created_at: '2026-10-01T00:00:00Z',
  updated_at: '2026-10-01T00:00:00Z',
  settings: {},
  custom_limits: { max_jobs_per_day: 500 } as Record<string, number> | null,
  stripe_customer_id: 'cus_1' as string | null,
  stripe_subscription_id: null as string | null,
  stripe_subscription_status: null as string | null,
  stripe_current_period_end: null,
  stripe_cancel_at_period_end: null,
  usage_info: {
    plan: 'free',
    plan_display_name: 'Free',
    limits,
    usage: {
      jobs_today: item,
      active_jobs: { ...item, current: 3 },
      queues: item,
      workers: item,
      api_keys: item,
      schedules: item,
      workflows: item,
      webhooks: item,
    },
    warnings: [],
  },
  api_keys_count: 1,
  total_jobs: 0,
};

const refusal = (message: string) =>
  HttpResponse.json({ code: 'VALIDATION_ERROR', message }, { status: 400 });

describe('actions on an organization', () => {
  let current: typeof org;
  let patches: Record<string, unknown>[];
  let deletes: string[];

  beforeEach(() => {
    setAdminKey('test-admin-key');
    current = org;
    patches = [];
    deletes = [];
    server.use(
      http.get(ORG, () => HttpResponse.json(current)),
      http.patch(ORG, async ({ request }) => {
        patches.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ id: 'org-9', name: 'Acme', plan_tier: current.plan_tier });
      }),
      http.delete(ORG, ({ request }) => {
        deletes.push(new URL(request.url).search);
        return refusal('The subscription could not be canceled');
      }),
      http.get(`${API}/plans`, () => HttpResponse.json([{ ...limits, max_jobs_per_day: 1000 }]))
    );
  });
  afterEach(() => clearAdminKey());

  async function open() {
    const user = userEvent.setup();
    render(<AdminOrganizationDetail orgId="org-9" />);
    await screen.findByText('Danger Zone');
    return user;
  }

  describe('delete forever', () => {
    it('needs the slug, and says what is still running', async () => {
      const user = await open();
      await user.click(screen.getByRole('button', { name: /delete forever/i }));
      const dialog = await screen.findByRole('alertdialog');
      expect(dialog).toHaveTextContent('3 active jobs');
      const confirm = within(dialog).getByRole('button', { name: 'Delete forever' });
      expect(confirm).toBeDisabled();
      expect(deletes).toEqual([]);

      await user.type(within(dialog).getByRole('textbox'), 'acme');
      await user.click(confirm);
      expect(deletes).toEqual(['?hard_delete=true']);
      expect(await screen.findByText('The subscription could not be canceled')).toBeInTheDocument();
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
  });

  describe('Stripe link', () => {
    async function openLink() {
      const user = await open();
      await user.click(screen.getByRole('button', { name: /link stripe/i }));
      const dialog = await screen.findByRole('dialog');
      return { user, dialog, save: within(dialog).getByRole('button', { name: 'Save' }) };
    }

    it('is not removed by an empty field', async () => {
      const { user, dialog, save } = await openLink();
      await user.clear(within(dialog).getByLabelText('Stripe Customer ID'));
      await user.click(save);
      expect(await within(dialog).findByRole('alert')).toHaveTextContent('use Unlink');
      expect(patches).toEqual([]);
    });

    it('is removed by Unlink, after a question', async () => {
      const { user, dialog } = await openLink();
      await user.click(within(dialog).getByRole('button', { name: 'Unlink' }));
      expect(patches).toEqual([]);
      await user.click(await screen.findByRole('button', { name: 'Unlink customer' }));
      await waitFor(() =>
        expect(patches).toEqual([{ stripe_customer_id: null, stripe_subscription_id: null }])
      );
      expect(await screen.findByText('Stripe customer unlinked.')).toBeInTheDocument();
    });

    it.each([
      ['active', 'Subscription status: active'],
      [null, 'could not read the subscription'],
    ])('says what came of the subscription (%s)', async (status, text) => {
      const { user, dialog, save } = await openLink();
      await user.type(within(dialog).getByLabelText(/subscription id/i), 'sub_1');
      current = { ...org, stripe_subscription_id: 'sub_1', stripe_subscription_status: status };
      await user.click(save);
      expect(await screen.findByText(new RegExp(text))).toBeInTheDocument();
      expect(patches).toEqual([{ stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1' }]);
    });
  });

  describe('custom limits', () => {
    async function openLimits() {
      const user = await open();
      await user.click(screen.getByRole('button', { name: /edit limits/i }));
      const dialog = await screen.findByRole('dialog');
      return {
        user,
        dialog,
        field: within(dialog).getByLabelText('Max Jobs Per Day'),
        save: within(dialog).getByRole('button', { name: /save limits/i }),
      };
    }

    it('reads 1e6 as a million', async () => {
      const { user, field, save } = await openLimits();
      await user.clear(field);
      await user.type(field, '1e6');
      await user.click(save);
      await waitFor(() =>
        expect(patches).toEqual([{ custom_limits: { max_jobs_per_day: 1_000_000 } }])
      );
    });

    it.each(['-5', '1.5', 'ten'])('refuses %s and names the field', async (value) => {
      const { user, dialog, field, save } = await openLimits();
      await user.clear(field);
      await user.type(field, value);
      await user.click(save);
      expect(await within(dialog).findByRole('alert')).toHaveTextContent('Max Jobs Per Day');
      expect(patches).toEqual([]);
      expect(screen.queryByText(/updated successfully/)).not.toBeInTheDocument();
    });

    it('shows the default of the plan, not the override', async () => {
      const { user, field } = await openLimits();
      await user.clear(field);
      await waitFor(() => expect(field).toHaveAttribute('placeholder', '1000'));
    });

    it('shows why the API refused, in the dialog', async () => {
      server.use(http.patch(ORG, () => refusal('must be a whole number from 0 to 4294967295')));
      const { user, dialog, field, save } = await openLimits();
      await user.type(field, '0');
      await user.click(save);
      expect(await within(dialog).findByRole('alert')).toHaveTextContent('must be a whole number');
    });
  });

  it('forgets a new key once the dialog is closed, and asks before that', async () => {
    let made = 0;
    server.use(
      http.post(`${ORG}/api-keys`, () => {
        made += 1;
        return HttpResponse.json(
          { id: 'k', name: 'ci', key: `sp_live_${made}`, created_at: '2026-10-11T00:00:00Z' },
          { status: 201 }
        );
      })
    );
    const user = await open();
    await user.click(screen.getByRole('button', { name: /create key/i }));
    await user.type(await screen.findByLabelText('Key Name'), 'ci');
    await user.click(screen.getAllByRole('button', { name: /create key/i }).pop()!);
    expect(await screen.findByText('sp_live_1')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.getByText('sp_live_1')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close without copying' }));
    await waitFor(() => expect(screen.queryByText('sp_live_1')).not.toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: /create key/i }));
    expect(await screen.findByLabelText('Key Name')).toHaveValue('');
  });

  it('shows a refused key name in the dialog', async () => {
    server.use(http.post(`${ORG}/api-keys`, () => refusal('api keys limit reached')));
    const user = await open();
    await user.click(screen.getByRole('button', { name: /create key/i }));
    await user.type(await screen.findByLabelText('Key Name'), 'ci');
    await user.click(screen.getAllByRole('button', { name: /create key/i }).pop()!);
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent(
      'api keys limit reached'
    );
  });

  it('drops an old error when the next action works', async () => {
    const user = await open();
    await user.click(screen.getByRole('button', { name: /soft delete/i }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Soft Delete' })
    );
    expect(await screen.findByText('The subscription could not be canceled')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /reset daily usage/i }));
    server.use(http.post(`${ORG}/reset-usage`, () => HttpResponse.json({ success: true })));
    await user.click(await screen.findByRole('button', { name: 'Reset Usage' }));
    expect(await screen.findByText(/counters reset/i)).toBeInTheDocument();
    expect(screen.queryByText('The subscription could not be canceled')).not.toBeInTheDocument();
  });

  it('says what a restored organization still needs', async () => {
    current = { ...org, plan_tier: 'deleted' };
    await open();
    expect(screen.getByText(/stay switched off/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restore' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /soft delete/i })).not.toBeInTheDocument();
  });
});
