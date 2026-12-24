import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/mocks/server';
import * as runtime from '@/lib/config/runtime';
import { LoginPage } from './LoginPage';

const API = 'https://api.spooled.cloud/api/v1';

const setAuth = vi.fn();
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ setAuth }) }));

interface WidgetOptions {
  sitekey: string;
  callback: (token: string) => void;
  'error-callback': () => void;
}

/** Stands in for Cloudflare's script. */
function fakeTurnstile() {
  const widgets: WidgetOptions[] = [];
  const api = {
    render: vi.fn((_el: HTMLElement, options: WidgetOptions) => {
      widgets.push(options);
      return `w${widgets.length}`;
    }),
    reset: vi.fn(),
    remove: vi.fn(),
  };
  (window as unknown as { turnstile?: unknown }).turnstile = api;
  return { api, last: () => widgets[widgets.length - 1] };
}

function withSiteKey(turnstileSiteKey: string | undefined) {
  const config = runtime.getRuntimeConfig();
  vi.spyOn(runtime, 'getRuntimeConfig').mockReturnValue({ ...config, turnstileSiteKey });
}

/** Records the bodies of POST /auth/email/start. */
function recordStarts(answer?: () => Response) {
  const bodies: unknown[] = [];
  server.use(
    http.post(`${API}/auth/email/start`, async ({ request }) => {
      bodies.push(await request.json());
      return (
        answer?.() ??
        HttpResponse.json({
          message: 'Login code sent to your email',
          email_sent_to: 'o***@example.test',
        })
      );
    })
  );
  return bodies;
}

async function openEmailForm() {
  const user = userEvent.setup();
  render(<LoginPage />);
  await user.click(screen.getByRole('button', { name: /lost your api key/i }));
  await user.type(screen.getByLabelText('Email'), 'owner@example.test');
  return user;
}

const sendButton = () => screen.getByRole('button', { name: 'Send code' });
const resendButton = () => screen.getByRole('button', { name: 'Resend code' });

describe('email sign-in', () => {
  beforeEach(() => setAuth.mockReset());
  afterEach(() => {
    vi.restoreAllMocks();
    delete (window as unknown as { turnstile?: unknown }).turnstile;
  });

  it('sends the address alone when no Turnstile key is configured', async () => {
    withSiteKey(undefined);
    const bodies = recordStarts();
    const user = await openEmailForm();

    expect(screen.queryByTestId('turnstile')).not.toBeInTheDocument();
    await user.click(sendButton());

    expect(await screen.findByLabelText('Code')).toBeInTheDocument();
    expect(bodies).toEqual([{ email: 'owner@example.test' }]);
    expect(document.querySelector('script[src*="challenges.cloudflare.com"]')).toBeNull();
  });

  it('waits for the challenge and sends its token', async () => {
    withSiteKey('site-key');
    const turnstile = fakeTurnstile();
    const bodies = recordStarts();
    const user = await openEmailForm();

    expect(turnstile.last().sitekey).toBe('site-key');
    expect(sendButton()).toBeDisabled();

    act(() => turnstile.last().callback('token-1'));
    await user.click(sendButton());

    expect(await screen.findByLabelText('Code')).toBeInTheDocument();
    expect(bodies).toEqual([{ email: 'owner@example.test', turnstile_token: 'token-1' }]);
  });

  it('resends the code with the token of a new challenge', async () => {
    withSiteKey('site-key');
    const turnstile = fakeTurnstile();
    const bodies = recordStarts();
    const user = await openEmailForm();
    act(() => turnstile.last().callback('token-1'));
    await user.click(sendButton());
    await screen.findByLabelText('Code');

    expect(resendButton()).toBeDisabled();
    act(() => turnstile.last().callback('token-2'));
    await user.click(resendButton());

    expect(await screen.findByText('We sent a new code.')).toBeInTheDocument();
    expect(bodies).toEqual([
      { email: 'owner@example.test', turnstile_token: 'token-1' },
      { email: 'owner@example.test', turnstile_token: 'token-2' },
    ]);
  });

  it('starts a new challenge after a refused one', async () => {
    withSiteKey('site-key');
    const turnstile = fakeTurnstile();
    recordStarts(() =>
      HttpResponse.json(
        { code: 'CAPTCHA_FAILED', message: 'Complete the verification challenge and try again.' },
        { status: 400 }
      )
    );
    const user = await openEmailForm();
    act(() => turnstile.last().callback('token-1'));
    await user.click(sendButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Verification failed. Please complete the challenge again.'
    );
    expect(turnstile.api.reset).toHaveBeenCalled();
    expect(sendButton()).toBeDisabled();
  });

  it('does not lock the form when the challenge cannot run', async () => {
    withSiteKey('site-key');
    const turnstile = fakeTurnstile();
    const bodies = recordStarts();
    const user = await openEmailForm();
    act(() => turnstile.last()['error-callback']());

    await user.click(sendButton());

    expect(await screen.findByLabelText('Code')).toBeInTheDocument();
    expect(bodies).toEqual([{ email: 'owner@example.test' }]);
  });

  it('says how long to wait after too many codes', async () => {
    withSiteKey(undefined);
    recordStarts(() =>
      HttpResponse.json(
        { code: 'RATE_LIMITED', message: 'Too many login attempts. Please try again later.' },
        { status: 429, headers: { 'Retry-After': '90' } }
      )
    );
    const user = await openEmailForm();
    await user.click(sendButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('Try again in 90 seconds.');
  });

  it('takes a code pasted with spaces and asks for all six digits', async () => {
    withSiteKey(undefined);
    let verified: unknown;
    server.use(
      http.post(`${API}/auth/email/verify`, async ({ request }) => {
        verified = await request.json();
        return HttpResponse.json({ type: 'signup', signup_token: 't', email: 'x' });
      })
    );
    const user = await openEmailForm();
    await user.click(sendButton());
    const code = await screen.findByLabelText('Code');
    expect(code).toHaveAttribute('autocomplete', 'one-time-code');
    expect(screen.getByText(/10 minutes/)).toBeInTheDocument();

    await user.type(code, '1234');
    expect(screen.getByRole('button', { name: /verify/i })).toBeDisabled();

    await user.clear(code);
    await user.click(code);
    await user.paste(' 123 456 ');
    await user.click(screen.getByRole('button', { name: /verify/i }));
    await waitFor(() => expect(verified).toEqual({ email: 'owner@example.test', code: '123456' }));
  });
});

describe('API key sign-in', () => {
  it('ignores spaces around a pasted key', async () => {
    let sent: unknown;
    server.use(
      http.post(`${API}/auth/login`, async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json({ code: 'AUTHENTICATION_ERROR', message: 'no' }, { status: 401 });
      })
    );
    const user = userEvent.setup();
    render(<LoginPage />);
    await user.type(screen.getByLabelText('API Key'), 'sp_live_abc ');
    await user.click(screen.getByRole('button', { name: 'Sign In' }));
    await waitFor(() => expect(sent).toEqual({ api_key: 'sp_live_abc' }));
  });
});
