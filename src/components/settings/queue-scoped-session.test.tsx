import { beforeEach, describe, expect, it } from 'vitest';
import { mockAuthenticatedState, render, screen } from '@/test/utils';
import { server } from '@/test/mocks/server';
import { queryClient } from '@/lib/query-client';
import { useAuthStore } from '@/stores/auth';
import { ApiKeysListPage } from './ApiKeysListPage';
import { BillingPage } from './BillingPage';
import { WebhooksListPage } from './WebhooksListPage';

/** Paths an API key that is limited to queues gets a 403 for. */
const ORGANIZATION_ONLY = /\/(api-keys|outgoing-webhooks|webhooks\/deliveries|billing|usage)/;

describe('a session of a queue-scoped key', () => {
  let asked: string[];

  beforeEach(async () => {
    await mockAuthenticatedState();
    queryClient.clear();
    const user = useAuthStore.getState().user!;
    useAuthStore.setState({ user: { ...user, queues: ['emails'] } });
    asked = [];
    server.events.removeAllListeners();
    server.events.on('request:start', ({ request }) => {
      const { pathname } = new URL(request.url);
      if (ORGANIZATION_ONLY.test(pathname)) asked.push(pathname);
    });
    return () => server.events.removeAllListeners();
  });

  it.each([
    ['API keys', <ApiKeysListPage />, /create api key/i],
    ['webhooks', <WebhooksListPage />, /create webhook/i],
    ['billing', <BillingPage />, /pricing|portal/i],
  ])('is told what the %s page needs, without a failing request', async (_name, page, button) => {
    render(page);
    expect(await screen.findByTestId('needs-unrestricted-key')).toHaveTextContent(
      /key that covers every queue/
    );
    expect(screen.queryByRole('button', { name: button })).not.toBeInTheDocument();
    expect(asked).toEqual([]);
  });
});
