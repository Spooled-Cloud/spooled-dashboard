/**
 * Several tabs share one stored session. Each `openTab()` is a fresh instance of the store
 * module on the same localStorage, which is what a new tab is.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/mocks/server';

const API_BASE = 'https://api.spooled.cloud';
const HOUR = 3600_000;

const stored = new Map<string, string>();
const location = {
  href: '',
  pathname: '/jobs',
  hostname: 'localhost',
  origin: 'http://localhost:3000',
};
Object.defineProperty(window, 'location', { value: location, writable: true });

/** Tokens the API accepts, each with its organization. */
const sessions = new Map<string, { org: string; name: string }>();

function login(token: string, expiresIn = 86400) {
  return {
    access_token: token,
    refresh_token: 'unused',
    token_type: 'Bearer',
    expires_in: expiresIn,
    refresh_expires_in: 0,
  };
}

function storedState(): {
  accessToken: string | null;
  currentOrganization: { name: string } | null;
} {
  return JSON.parse(stored.get('auth-storage') ?? '{"state":{}}').state;
}

/** Listeners of the tabs opened by a test, so that they are gone in the next one. */
const listeners: Array<() => void> = [];
for (const target of [window, document]) {
  const add = target.addEventListener.bind(target);
  target.addEventListener = (type: string, listener: EventListener, options?: unknown) => {
    add(type, listener, options as AddEventListenerOptions);
    listeners.push(() => target.removeEventListener(type, listener));
  };
}

async function openTab() {
  vi.resetModules();
  const { useAuthStore } = await import('./auth');
  const { apiClient } = await import('@/lib/api/client');
  return { store: useAuthStore, api: apiClient };
}

/** What the browser tells every other tab after a write. */
function storageEvent() {
  window.dispatchEvent(new StorageEvent('storage', { key: 'auth-storage' }));
}

describe('tabs that share a session', () => {
  beforeEach(() => {
    stored.clear();
    sessions.clear();
    location.href = 'http://localhost:3000/jobs';
    location.pathname = '/jobs';
    (localStorage.getItem as Mock).mockImplementation((key: string) => stored.get(key) ?? null);
    (localStorage.setItem as Mock).mockImplementation((key: string, value: string) => {
      stored.set(key, value);
    });
    (localStorage.removeItem as Mock).mockImplementation((key: string) => stored.delete(key));
    const session = (request: Request) =>
      sessions.get((request.headers.get('Authorization') ?? '').replace('Bearer ', ''));
    const refused = () =>
      HttpResponse.json({ code: 'UNAUTHORIZED', message: 'Session revoked' }, { status: 401 });
    server.use(
      http.get('http://localhost:3000/api/config', () => HttpResponse.error()),
      http.get(`${API_BASE}/api/v1/auth/me`, ({ request }) => {
        const found = session(request);
        if (!found) return refused();
        return HttpResponse.json({
          organization_id: found.org,
          api_key_id: 'key',
          queues: ['*'],
          issued_at: '',
          expires_at: '',
        });
      }),
      http.get(`${API_BASE}/api/v1/organizations/:id`, ({ request }) => {
        const found = session(request);
        if (!found) return refused();
        return HttpResponse.json({
          id: found.org,
          name: found.name,
          slug: found.org,
          plan_tier: 'pro',
          settings: { webhook_token: 'whtok' },
          created_at: '',
          updated_at: '',
        });
      }),
      http.get(`${API_BASE}/api/v1/queues`, ({ request }) =>
        session(request) ? HttpResponse.json([]) : refused()
      )
    );
  });

  afterEach(() => {
    listeners.splice(0).forEach((remove) => remove());
    (localStorage.getItem as Mock).mockReset();
    (localStorage.setItem as Mock).mockReset();
    (localStorage.removeItem as Mock).mockReset();
  });

  it('a change in an old tab leaves the newer session alone', async () => {
    sessions.set('one', { org: 'org-1', name: 'One' });
    sessions.set('two', { org: 'org-2', name: 'Two' });
    const old = await openTab();
    await old.store.getState().setAuth(login('one'));
    const recent = await openTab();
    await recent.store.getState().setAuth(login('two'));

    old.store.setState({
      currentOrganization: { ...old.store.getState().currentOrganization!, name: 'One renamed' },
    });

    expect(storedState().accessToken).toBe('two');
    expect(storedState().currentOrganization?.name).toBe('Two');
  });

  it('an old tab whose own session is over does not sign the newer one out', async () => {
    sessions.set('one', { org: 'org-1', name: 'One' });
    sessions.set('two', { org: 'org-2', name: 'Two' });
    const old = await openTab();
    await old.store.getState().setAuth(login('one'));
    const recent = await openTab();
    await recent.store.getState().setAuth(login('two'));
    stored.set('spooled_dashboard_timeseries:org-2:key', '[]');

    sessions.delete('one');
    await expect(old.api.get('/api/v1/queues')).rejects.toThrow('Session revoked');

    expect(storedState().accessToken).toBe('two');
    expect(stored.has('spooled_dashboard_timeseries:org-2:key')).toBe(true);
  });

  it('the expiry timer of an old tab does not sign the newer session out', async () => {
    sessions.set('one', { org: 'org-1', name: 'One' });
    sessions.set('again', { org: 'org-1', name: 'One' });
    const old = await openTab();
    await old.store.getState().setAuth(login('one', 60));
    const recent = await openTab();
    await recent.store.getState().setAuth(login('again'));

    old.store.setState({ expiresAt: Date.now() - 1 });
    document.dispatchEvent(new Event('visibilitychange'));

    expect(storedState().accessToken).toBe('again');
    expect(old.store.getState().accessToken).toBe('again');
    expect(location.href).toBe('http://localhost:3000/jobs');
  });

  it('a request refused in one tab goes through with the newer session of the same organization', async () => {
    sessions.set('one', { org: 'org-1', name: 'One' });
    const old = await openTab();
    await old.store.getState().setAuth(login('one'));
    sessions.set('again', { org: 'org-1', name: 'One' });
    const recent = await openTab();
    await recent.store.getState().setAuth(login('again'));

    sessions.delete('one');
    await expect(old.api.get('/api/v1/queues')).resolves.toEqual([]);

    expect(old.store.getState().accessToken).toBe('again');
    // What is only in memory survives reading the storage again.
    expect(old.store.getState().currentOrganization?.settings).toEqual({ webhook_token: 'whtok' });
    expect(location.href).toBe('http://localhost:3000/jobs');
  });

  it('opens the dashboard when another tab signed in to another organization', async () => {
    sessions.set('one', { org: 'org-1', name: 'One' });
    sessions.set('two', { org: 'org-2', name: 'Two' });
    const old = await openTab();
    await old.store.getState().setAuth(login('one'));
    const recent = await openTab();
    await recent.store.getState().setAuth(login('two'));

    storageEvent();

    expect(location.href).toBe('/dashboard');
    expect(storedState().accessToken).toBe('two');
  });

  it('waits for the organization of a sign-in that is still loading', async () => {
    sessions.set('one', { org: 'org-1', name: 'One' });
    const old = await openTab();
    await old.store.getState().setAuth(login('one'));
    stored.set(
      'auth-storage',
      JSON.stringify({
        state: { accessToken: 'two', expiresAt: Date.now() + HOUR, user: null },
        version: 1,
      })
    );
    storageEvent();
    expect(location.href).toBe('http://localhost:3000/jobs');
    expect(old.store.getState().accessToken).toBe('one');
  });

  it('signs out here when another tab signed out', async () => {
    sessions.set('one', { org: 'org-1', name: 'One' });
    const first = await openTab();
    await first.store.getState().setAuth(login('one'));
    const second = await openTab();
    second.store.getState().clearAuth();
    expect(storedState().accessToken).toBeNull();

    storageEvent();

    expect(first.store.getState().accessToken).toBeNull();
    expect(location.href).toBe('/');
  });

  it('keeps the name of the organization while the other tab is still loading it', async () => {
    sessions.set('one', { org: 'org-1', name: 'One' });
    const first = await openTab();
    await first.store.getState().setAuth(login('one'));
    const state = JSON.parse(stored.get('auth-storage')!);
    Object.assign(state.state, { accessToken: 'again', currentOrganization: null });
    stored.set('auth-storage', JSON.stringify(state));
    storageEvent();
    expect(first.store.getState().accessToken).toBe('again');
    expect(first.store.getState().currentOrganization?.name).toBe('One');
  });

  it('does not lead away from a login form that somebody is filling in', async () => {
    sessions.set('one', { org: 'org-1', name: 'One' });
    sessions.set('two', { org: 'org-2', name: 'Two' });
    const form = await openTab();
    await form.store.getState().setAuth(login('one'));
    const other = await openTab();
    await other.store.getState().setAuth(login('two'));
    location.href = 'http://localhost:3000/';
    location.pathname = '/';
    storageEvent();
    other.store.getState().clearAuth();
    storageEvent();
    expect(location.href).toBe('http://localhost:3000/');
    expect(form.store.getState().accessToken).toBeNull();
  });

  it('follows a rename made in another tab', async () => {
    sessions.set('one', { org: 'org-1', name: 'One' });
    const first = await openTab();
    await first.store.getState().setAuth(login('one'));
    const second = await openTab();
    second.store.setState({
      currentOrganization: { ...second.store.getState().currentOrganization!, name: 'New name' },
    });
    storageEvent();
    expect(first.store.getState().currentOrganization?.name).toBe('New name');
  });

  it('ends the session once when the API refuses the only one there is', async () => {
    sessions.set('one', { org: 'org-1', name: 'One' });
    const tab = await openTab();
    await tab.store.getState().setAuth(login('one'));
    sessions.delete('one');
    const answers = await Promise.allSettled([
      tab.api.get('/api/v1/queues'),
      tab.api.get('/api/v1/queues'),
    ]);
    expect(answers.map((a) => a.status)).toEqual(['rejected', 'rejected']);
    expect(storedState().accessToken).toBeNull();
    expect(location.href).toBe('/');
  });

  it('loads the plan and the name again when the stored copy is old, not on every page', async () => {
    sessions.set('one', { org: 'org-1', name: 'One' });
    const first = await openTab();
    await first.store.getState().setAuth(login('one'));
    sessions.set('one', { org: 'org-1', name: 'Upgraded' });

    const soon = await openTab();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(soon.store.getState().currentOrganization?.name).toBe('One');

    const state = JSON.parse(stored.get('auth-storage')!);
    state.state.contextLoadedAt = Date.now() - HOUR;
    stored.set('auth-storage', JSON.stringify(state));
    const later = await openTab();
    await waitFor(() => expect(later.store.getState().currentOrganization?.name).toBe('Upgraded'));
  });
});
