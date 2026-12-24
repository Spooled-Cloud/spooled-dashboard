/**
 * Cloudflare Turnstile for the email sign-in form.
 *
 * The API checks `turnstile_token` on POST /auth/email/start only when it has a Turnstile
 * secret. The widget is shown only when /api/config returns a site key, so a deployment
 * without Turnstile never loads anything from Cloudflare.
 */

import { APIError } from '@/lib/api/client';
import type { EmailLoginStartRequest } from '@/lib/types';

export const TURNSTILE_SCRIPT_SRC =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

/** Shown when a code is asked for while the challenge is still open. */
export const CAPTCHA_PENDING = 'Please complete the verification challenge first.';
const CAPTCHA_AGAIN = 'Verification failed. Please complete the challenge again.';
const CAPTCHA_BLOCKED =
  'The verification challenge could not load in this browser. Allow challenges.cloudflare.com (an ad blocker may stop it) and reload the page.';

/** A script that neither loads nor fails must not keep the form closed. */
const SCRIPT_TIMEOUT_MS = 10_000;

/** The narrowest box the normal widget fits in, in CSS pixels. */
const FLEXIBLE_MIN_WIDTH = 300;

/**
 * loading: the script is on its way. waiting: the challenge is on screen and not solved yet.
 * ready: there is a token to send. unavailable: the challenge cannot run in this browser.
 */
export type TurnstileState = 'loading' | 'waiting' | 'ready' | 'unavailable';

export interface TurnstileHandle {
  state(): TurnstileState;
  /** The token went out with a request. Cloudflare accepts each one once. */
  takeToken(): string | null;
  /** Start a new challenge. */
  reset(): void;
  /** Take the widget off the page. */
  remove(): void;
}

interface TurnstileApi {
  render(el: HTMLElement, options: Record<string, unknown>): string;
  reset(id: string): void;
  remove(id: string): void;
}

function turnstileApi(): TurnstileApi | undefined {
  return (window as unknown as { turnstile?: TurnstileApi }).turnstile;
}

let scriptLoad: Promise<void> | null = null;

function loadScript(): Promise<void> {
  scriptLoad ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    const fail = () => {
      scriptLoad = null; // the next widget tries again
      script.remove();
      reject(new Error('Turnstile did not load'));
    };
    const timer = setTimeout(fail, SCRIPT_TIMEOUT_MS);
    script.src = TURNSTILE_SCRIPT_SRC;
    script.async = true;
    script.onload = () => {
      clearTimeout(timer);
      resolve();
    };
    script.onerror = () => {
      clearTimeout(timer);
      fail();
    };
    document.head.appendChild(script);
  });
  return scriptLoad;
}

/**
 * True while a request would go out without a token although one is coming. A challenge that
 * cannot run never blocks: the API decides then.
 */
export function turnstileBlocksSend(state: TurnstileState | null): boolean {
  return state === 'loading' || state === 'waiting';
}

/** Loads the script (once per page) and renders the widget into `el`. */
export function mountTurnstile(
  el: HTMLElement,
  siteKey: string,
  onChange: (state: TurnstileState) => void
): TurnstileHandle {
  let state: TurnstileState = 'loading';
  let token: string | null = null;
  let widgetId: string | null = null;
  let removed = false;

  const change = (next: TurnstileState, value: string | null = null) => {
    if (removed) return;
    state = next;
    token = value;
    onChange(next);
  };

  const renderWidget = () => {
    const api = turnstileApi();
    if (removed) return;
    if (!api) return change('unavailable');
    change('waiting');
    try {
      widgetId = api.render(el, {
        sitekey: siteKey,
        size: el.clientWidth < FLEXIBLE_MIN_WIDTH ? 'compact' : 'flexible',
        theme: 'light',
        callback: (value: string) => change('ready', value),
        'expired-callback': () => change('waiting'),
        'error-callback': () => change('unavailable'),
      });
    } catch {
      change('unavailable');
    }
  };

  if (turnstileApi()) renderWidget();
  else loadScript().then(renderWidget, () => change('unavailable'));

  return {
    state: () => state,
    takeToken: () => {
      const value = token;
      if (value !== null) change('waiting');
      return value;
    },
    reset: () => {
      if (widgetId === null) return;
      change('waiting');
      turnstileApi()?.reset(widgetId);
    },
    remove: () => {
      removed = true;
      if (widgetId !== null) turnstileApi()?.remove(widgetId);
    },
  };
}

export function emailStartBody(email: string, token: string | null): EmailLoginStartRequest {
  return token ? { email, turnstile_token: token } : { email };
}

/** What to tell the user when no code was sent. */
export function emailStartErrorMessage(err: unknown, captcha: TurnstileState | null): string {
  if (err instanceof APIError) {
    if (err.isRateLimited()) {
      const seconds = err.retryAfterMs ? Math.ceil(err.retryAfterMs / 1000) : 0;
      return seconds > 0
        ? `Too many attempts. Try again in ${seconds} second${seconds === 1 ? '' : 's'}.`
        : err.message;
    }
    if (err.code === 'CAPTCHA_FAILED') {
      return captcha === 'unavailable' ? CAPTCHA_BLOCKED : CAPTCHA_AGAIN;
    }
  }
  return err instanceof Error ? err.message : 'Failed to send the code.';
}
