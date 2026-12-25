import { useEffect, useRef, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AlertCircle, Loader2 } from 'lucide-react';
import { useAuthStore } from '@/stores/auth';
import { consumeReturnPath } from '@/stores/return-path';
import { apiClient } from '@/lib/api/client';
import { API_ENDPOINTS } from '@/lib/constants/api';
import { getRuntimeConfig } from '@/lib/config/runtime';
import {
  CAPTCHA_PENDING,
  emailStartBody,
  emailStartErrorMessage,
  turnstileBlocksSend,
  type TurnstileHandle,
  type TurnstileState,
} from '@/lib/turnstile';
import type { EmailLoginStartResponse, LoginResponse } from '@/lib/types';
import { AuthFrame } from './AuthFrame';
import { TurnstileWidget } from './TurnstileWidget';

/** Digits of a sign-in code (backend: exactly this many). */
const CODE_LENGTH = 6;

/** POST /auth/email/verify is a tagged union: login tokens or a signup token. */
export function loginTokensFromEmailVerify(response: {
  type?: string;
  access_token?: string;
  refresh_token?: string;
  token_type?: string;
  expires_in?: number;
  refresh_expires_in?: number;
  unverified_org_exists?: boolean;
}): LoginResponse | 'signup' | 'unconfirmed' | null {
  if (response.type === 'signup') {
    // An org uses this address but never confirmed it, so email login cannot
    // open it (backend 0.1.117). Its owner signs in with an API key instead.
    return response.unverified_org_exists ? 'unconfirmed' : 'signup';
  }
  if (typeof response.access_token !== 'string' || response.access_token.length === 0) {
    return null;
  }
  return {
    access_token: response.access_token,
    refresh_token: response.refresh_token ?? '',
    token_type: response.token_type ?? 'Bearer',
    expires_in: response.expires_in ?? 0,
    refresh_expires_in: response.refresh_expires_in ?? 0,
  };
}

/** An API that does not answer must not keep the sign-in form away for long. */
export const SESSION_CHECK_TIMEOUT_MS = 5_000;

/**
 * Sends a visitor who is signed in on to the overview. True while that is being decided, so
 * that the sign-in form does not show first. Asked once: signing in on this page has its own
 * way onwards, and a session the server refuses is cleared and gets the form.
 */
function useSignedInRedirect(accessToken: string | null, expiresAt: number | null): boolean {
  // The stored session as the page found it; one that has run out is not worth asking about.
  const [stored] = useState(() => Boolean(accessToken) && (!expiresAt || Date.now() < expiresAt));
  const [checking, setChecking] = useState(stored);

  useEffect(() => {
    if (!stored) return;
    let cancelled = false;
    apiClient
      .get(API_ENDPOINTS.AUTH.ME, undefined, { timeoutMs: SESSION_CHECK_TIMEOUT_MS })
      .then(() => {
        if (!cancelled) window.location.replace('/dashboard');
      })
      .catch(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [stored]);

  return checking;
}

export function LoginPage() {
  const [apiKey, setApiKey] = useState('');
  const [mode, setMode] = useState<'api_key' | 'email'>('api_key');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [emailStep, setEmailStep] = useState<'start' | 'verify'>('start');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const { setAuth, accessToken, expiresAt } = useAuthStore();
  const checkingSession = useSignedInRedirect(accessToken, expiresAt);
  const turnstileSiteKey = getRuntimeConfig().turnstileSiteKey;
  const captcha = useRef<TurnstileHandle | null>(null);
  const [captchaState, setCaptchaState] = useState<TurnstileState | null>(null);
  const captchaOpen = Boolean(turnstileSiteKey) && turnstileBlocksSend(captchaState);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      const response = await apiClient.post<LoginResponse>(
        API_ENDPOINTS.AUTH.LOGIN,
        { api_key: apiKey.trim() },
        { skipAuth: true }
      );

      // Persist the new organization before leaving. Navigating sooner left the
      // previous org's name in storage, and the next page would not fetch again.
      await setAuth(response);

      // Return to the page the user was sent away from (same-origin paths only).
      const redirectPath = consumeReturnPath(useAuthStore.getState().currentOrganization?.id);
      window.location.href = redirectPath || '/dashboard';
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed. Please check your API key.');
    } finally {
      setIsLoading(false);
    }
  };

  /** Mail a code to the address. False when none was sent; the reason is on screen then. */
  const sendCode = async (): Promise<boolean> => {
    setError('');
    setNotice('');
    if (captchaOpen) {
      setError(CAPTCHA_PENDING);
      return false;
    }
    setIsLoading(true);
    const challenge = captcha.current;
    const challengeState = challenge?.state() ?? null;
    try {
      await apiClient.post<EmailLoginStartResponse>(
        API_ENDPOINTS.AUTH.EMAIL_START,
        emailStartBody(email, challenge?.takeToken() ?? null),
        { skipAuth: true }
      );
      return true;
    } catch (err) {
      setError(emailStartErrorMessage(err, challengeState));
      return false;
    } finally {
      // A token works once, whatever the answer was.
      challenge?.reset();
      setIsLoading(false);
    }
  };

  const handleEmailStart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await sendCode()) setEmailStep('verify');
  };

  const handleResend = async () => {
    if (await sendCode()) {
      setCode('');
      setNotice('We sent a new code.');
    }
  };

  const handleEmailVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setIsLoading(true);
    try {
      const response = await apiClient.post<{
        type?: string;
        access_token?: string;
        refresh_token?: string;
        token_type?: string;
        expires_in?: number;
        refresh_expires_in?: number;
        unverified_org_exists?: boolean;
      }>(API_ENDPOINTS.AUTH.EMAIL_VERIFY, { email, code }, { skipAuth: true });

      const login = loginTokensFromEmailVerify(response);
      if (login === 'unconfirmed') {
        setError(
          'An organization uses this email but has not confirmed it yet, so email sign-in cannot open it. Sign in with its API key, then confirm the address under Settings → Organization.'
        );
        return;
      }
      if (login === 'signup') {
        setError('No account found for this email. Sign in with an API key instead.');
        return;
      }
      if (!login) {
        setError('Invalid email or code.');
        return;
      }

      await setAuth(login);
      const redirectPath = consumeReturnPath(useAuthStore.getState().currentOrganization?.id);
      window.location.href = redirectPath || '/dashboard';
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid email or code.');
    } finally {
      setIsLoading(false);
    }
  };

  if (checkingSession) {
    return (
      <AuthFrame title="Sign In">
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Checking your session...
        </p>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame
      title={mode === 'api_key' ? 'Sign In' : 'Recover Access'}
      subtitle={
        mode === 'api_key'
          ? 'Enter the API key of your organization.'
          : 'Get a one-time code by email and sign in with it.'
      }
    >
      {mode === 'api_key' ? (
        <form onSubmit={handleLogin} className="stack-y-4">
          {error && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <div>
            <label htmlFor="apiKey" className="text-sm font-medium">
              API Key
            </label>
            <Input
              id="apiKey"
              type="password"
              placeholder="sp_live_..."
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              required
              disabled={isLoading}
              className="mt-1 font-mono"
              autoComplete="current-password"
            />
            <p className="mt-1 text-xs text-muted-foreground">
              Your API key starts with sp_live_ or sp_test_
            </p>
          </div>

          <Button type="submit" className="w-full" disabled={isLoading || !apiKey}>
            {isLoading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Signing in...
              </>
            ) : (
              'Sign In'
            )}
          </Button>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setMode('email');
                setEmailStep('start');
                setEmail('');
                setCode('');
                setError('');
              }}
              className="text-sm text-muted-foreground hover:text-foreground"
            >
              Lost your API key?
            </button>

            <a href="/onboarding" className="text-sm text-muted-foreground hover:text-foreground">
              Need to create an organization?
            </a>
          </div>
        </form>
      ) : (
        <form
          onSubmit={emailStep === 'start' ? handleEmailStart : handleEmailVerify}
          className="stack-y-4"
        >
          {error && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <div>
            <label htmlFor="email" className="text-sm font-medium">
              Email
            </label>
            <Input
              id="email"
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              disabled={isLoading || emailStep === 'verify'}
              className="mt-1"
              autoComplete="email"
            />
            <p className="mt-1 text-xs text-muted-foreground">
              We’ll send a 6-digit code to this address. It opens the organization that has
              confirmed it as its billing email.
            </p>
          </div>

          {emailStep === 'start' && turnstileSiteKey ? (
            <TurnstileWidget
              siteKey={turnstileSiteKey}
              handleRef={captcha}
              onChange={setCaptchaState}
            />
          ) : null}

          {emailStep === 'verify' ? (
            <div>
              <label htmlFor="code" className="text-sm font-medium">
                Code
              </label>
              <Input
                id="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="123456"
                value={code}
                // Pasted codes come with spaces or a hyphen; a maxLength would cut them.
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, CODE_LENGTH))}
                required
                disabled={isLoading}
                className="mt-1 font-mono tracking-widest"
              />
              <p className="mt-1 text-xs text-muted-foreground">Codes expire after 10 minutes.</p>
            </div>
          ) : null}

          {notice && (
            <p role="status" className="text-sm text-muted-foreground">
              {notice}
            </p>
          )}

          <Button
            type="submit"
            className="w-full"
            disabled={
              isLoading ||
              !email ||
              (emailStep === 'start' ? captchaOpen : code.length !== CODE_LENGTH)
            }
          >
            {isLoading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {emailStep === 'start' ? 'Sending code...' : 'Verifying...'}
              </>
            ) : emailStep === 'start' ? (
              'Send code'
            ) : (
              'Verify & sign in'
            )}
          </Button>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setMode('api_key');
                setError('');
                setNotice('');
              }}
              className="text-sm text-muted-foreground hover:text-foreground"
            >
              Back to API key login
            </button>

            {emailStep === 'verify' ? (
              <div className="flex gap-4">
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => {
                    setEmailStep('start');
                    setCode('');
                    setError('');
                    setNotice('');
                  }}
                  className="text-sm text-muted-foreground hover:text-foreground"
                >
                  Change email
                </button>
                <button
                  type="button"
                  disabled={isLoading || captchaOpen}
                  onClick={handleResend}
                  className="text-sm text-muted-foreground hover:text-foreground disabled:opacity-50"
                >
                  Resend code
                </button>
              </div>
            ) : null}
          </div>

          {/* A new code needs a new challenge. */}
          {emailStep === 'verify' && turnstileSiteKey ? (
            <TurnstileWidget
              siteKey={turnstileSiteKey}
              handleRef={captcha}
              onChange={setCaptchaState}
            />
          ) : null}
        </form>
      )}
    </AuthFrame>
  );
}
