import { test, expect, type Page, type WebSocketRoute } from '@playwright/test';

/**
 * The signed-in app in a real browser, against an API that answers from here. It runs in CI with
 * the production build: the sign-in form, the way back to the page that was asked for, the live
 * connection, and that nothing on the pages is refused by the security policy.
 */

const ORG = '5b1f7c1e-0000-4000-8000-000000000001';
const NOW = '2026-12-01T12:00:00Z';

const job = (id: string, type: string) => ({
  id,
  queue_name: 'emails',
  status: 'pending',
  priority: 0,
  attempt: 0,
  max_retries: 3,
  created_at: NOW,
  scheduled_at: null,
  started_at: null,
  completed_at: null,
  last_error: null,
  job_type: type,
});

interface Api {
  jobs: ReturnType<typeof job>[];
  /** Requests nobody prepared an answer for. */
  unknown: string[];
  /** The live connection of the page that is open. */
  socket: () => Promise<WebSocketRoute>;
}

async function fakeApi(page: Page): Promise<Api> {
  let newest: WebSocketRoute | undefined;
  const api: Api = {
    jobs: [job('aaaaaaaa-0000-4000-8000-000000000001', 'welcome_mail')],
    unknown: [],
    socket: async () => {
      await expect.poll(() => newest !== undefined).toBe(true);
      return newest as WebSocketRoute;
    },
  };
  await page.routeWebSocket(/\/api\/v1\/ws/, (socket) => {
    newest = socket;
  });
  await page.route(/\/api\/v1\//, (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const path = `${request.method()} ${pathname.slice(pathname.indexOf('/api/v1') + 7)}`;
    const answers: Record<string, () => unknown> = {
      'POST /auth/login': () => ({
        access_token: 'e2e-access',
        refresh_token: 'e2e-refresh',
        token_type: 'Bearer',
        expires_in: 86_400,
        refresh_expires_in: 2_592_000,
      }),
      'GET /auth/me': () => ({
        organization_id: ORG,
        api_key_id: 'key-1',
        queues: ['*'],
        issued_at: NOW,
        expires_at: '2099-01-01T00:00:00Z',
      }),
      [`GET /organizations/${ORG}`]: () => ({
        id: ORG,
        name: 'Browser Test Ltd',
        slug: 'browser-test',
        plan_tier: 'free',
        settings: {},
        created_at: NOW,
        updated_at: NOW,
      }),
      'GET /jobs': () => api.jobs,
      'GET /jobs/stats': () => ({
        pending: api.jobs.length,
        scheduled: 0,
        processing: 0,
        completed: 0,
        failed: 0,
        deadletter: 0,
        cancelled: 0,
        total: api.jobs.length,
      }),
      'GET /dashboard': () => ({
        system: { version: '0.1.134', uptime_seconds: 1, database_status: 'healthy' },
        jobs: {
          pending: api.jobs.length,
          processing: 0,
          completed_24h: 41,
          failed_24h: 0,
          deadletter: 0,
        },
        queues: [{ name: 'emails', pending: api.jobs.length, processing: 0, paused: false }],
        workers: { total: 1, healthy: 1, unhealthy: 0 },
        recent_activity: { jobs_created_1h: 1, jobs_completed_1h: 1, jobs_failed_1h: 0 },
      }),
      'GET /workers': () => [],
      'GET /organizations/usage': () => ({
        plan: 'free',
        plan_display_name: 'Free',
        limits: { max_payload_size_bytes: 1_048_576 },
        usage: Object.fromEntries(
          [
            'jobs_today',
            'active_jobs',
            'queues',
            'workers',
            'api_keys',
            'schedules',
            'workflows',
            'webhooks',
          ].map((name) => [name, { current: 1, limit: 10, percentage: 10, is_disabled: false }])
        ),
        warnings: [],
      }),
      'GET /schedules': () => [],
      'GET /queues': () => [
        {
          queue_name: 'emails',
          max_retries: 3,
          default_timeout: 300,
          rate_limit: null,
          enabled: true,
        },
      ],
    };
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
    if (request.method() === 'OPTIONS') {
      return route.fulfill({
        status: 204,
        headers: { ...cors, 'Access-Control-Allow-Methods': '*' },
      });
    }
    const answer = answers[path];
    if (!answer) {
      api.unknown.push(path);
      return route.fulfill({
        status: 404,
        headers: cors,
        json: { code: 'NOT_FOUND', message: path },
      });
    }
    return route.fulfill({
      headers: { ...cors, 'X-Has-More': 'false', 'Access-Control-Expose-Headers': 'X-Has-More' },
      json: answer(),
    });
  });
  return api;
}

test('sign in, get back to the page that was asked for, and see a new job arrive', async ({
  page,
}) => {
  const complaints: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') complaints.push(message.text());
  });
  page.on('pageerror', (error) => complaints.push(String(error)));
  const elsewhere: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (!/^(data|blob):/.test(url.protocol) && !url.pathname.includes('/api/v1/')) {
      if (
        url.origin !== new URL(page.url() === 'about:blank' ? request.url() : page.url()).origin
      ) {
        elsewhere.push(url.origin);
      }
    }
  });
  const api = await fakeApi(page);

  await page.goto('/jobs');
  await page.getByLabel('API Key').fill('sp_test_browser');
  await page.getByRole('button', { name: 'Sign In' }).click();

  await expect(page).toHaveURL(/\/jobs$/);
  await expect(page.getByText('welcome_mail')).toBeVisible();
  await expect(page.getByLabel(/^Realtime Live/).first()).toBeVisible();

  // The event brings the row; polling could not be this fast after the state is "Live".
  const socket = await api.socket();
  const id = 'bbbbbbbb-0000-4000-8000-000000000002';
  api.jobs = [job(id, 'arrived_live'), ...api.jobs];
  socket.send(
    JSON.stringify({
      type: 'JobCreated',
      data: { job_id: id, queue_name: 'emails', priority: 0, timestamp: NOW },
    })
  );
  await expect(page.getByText(id.slice(0, 12))).toBeVisible({ timeout: 5_000 });

  // The form of the page works too: a dialog, its queue list and its texts.
  await page.getByRole('button', { name: 'Create Job' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Create New Job' });
  await expect(dialog.getByLabel('Queue *')).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();

  expect(api.unknown).toEqual([]);
  // Nothing is loaded from other hosts (fonts!), and the policy refused nothing.
  expect(elsewhere).toEqual([]);
  expect(complaints).toEqual([]);
});

test('jump to the home page and see a job travel through the live drawing', async ({ page }) => {
  const complaints: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') complaints.push(message.text());
  });
  page.on('pageerror', (error) => complaints.push(String(error)));
  const api = await fakeApi(page);

  await page.goto('/jobs');
  await page.getByLabel('API Key').fill('sp_test_browser');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page.getByText('welcome_mail')).toBeVisible();

  await page.keyboard.press('ControlOrMeta+k');
  await expect(page.getByRole('option', { name: 'emails' })).toBeVisible();
  await page.keyboard.type('dashb');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/dashboard$/);

  const drawing = page.getByRole('region', { name: 'Jobs right now' });
  await expect(drawing.getByRole('link', { name: 'emails' })).toBeVisible();
  await expect(drawing.getByRole('link', { name: '41 completed in 24 h' })).toBeVisible();
  await expect(page.getByLabel(/^Realtime Live/).first()).toBeVisible();

  // The dot leaves the page when it has arrived, so it is caught by an observer.
  const travelled = drawing.locator('.live-flights').evaluate(
    (layer) =>
      new Promise<boolean>((resolve) => {
        new MutationObserver(() => resolve(true)).observe(layer, { childList: true });
      })
  );
  const socket = await api.socket();
  socket.send(
    JSON.stringify({
      type: 'JobCompleted',
      data: { job_id: api.jobs[0].id, queue_name: 'emails', duration_ms: 5, timestamp: NOW },
    })
  );
  expect(await travelled).toBe(true);
  expect(api.unknown).toEqual([]);
  expect(complaints).toEqual([]);
});

test('a signed-in visitor of the sign-in page lands on the overview', async ({ page }) => {
  await fakeApi(page);
  await page.goto('/');
  await page.getByLabel('API Key').fill('sp_test_browser');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  // Note whether the form ever appears, also for a moment.
  await page.addInitScript(() => {
    new MutationObserver(() => {
      if (document.getElementById('apiKey')) sessionStorage.setItem('saw-form', 'yes');
    }).observe(document, { subtree: true, childList: true });
  });
  await page.goto('/');

  await expect(page).toHaveURL(/\/dashboard$/);
  expect(await page.evaluate(() => sessionStorage.getItem('saw-form'))).toBeNull();
});
