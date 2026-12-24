/**
 * Authentication Store
 *
 * Manages user authentication state including:
 * - The access token
 * - Organization context
 * - Login/logout operations
 * - The session that all tabs of the browser share
 *
 * Note: This system uses API keys for authentication, not email/password.
 * The "user" is really the API key context (org + key ID).
 *
 * SECURITY:
 * - Access tokens (short-lived, typically 24h) are persisted in localStorage
 * - The refresh token of the login response is dropped. It must not be kept in
 *   XSS-vulnerable storage, and memory does not survive the page load that follows a login
 * - Users stay logged in for the access token duration and sign in again after it;
 *   SessionExpiryNotice says so ahead of time
 */

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { LoginResponse, Organization } from '@/lib/types';
import { apiClient } from '@/lib/api/client';
import { loadRuntimeConfig } from '@/lib/config/runtime';
import { API_ENDPOINTS } from '@/lib/constants/api';
import { clearStoredTimeseries, timeseriesStorageKey } from '@/lib/hooks/timeseries-storage';
import { rememberReturnPath } from './return-path';
import {
  createSessionStorage,
  readStoredSession,
  replacingStoredSession,
  SESSION_STORAGE_KEY,
} from './session-storage';

/** How long the stored user and organization (name, plan, queues of the key) are trusted. */
const CONTEXT_MAX_AGE_MS = 5 * 60 * 1000;
/** Signing out waits this long for the server to end the session. */
const LOGOUT_TIMEOUT_MS = 5000;

/**
 * The organization as persisted in localStorage. `settings` carries the inbound webhook
 * token and `billing_email` is personal data; neither belongs in storage that outlives
 * the session. They stay in memory (fetchCurrentUser refills them after a reload).
 */
function toPersistedOrganization(org: Organization | null): Organization | null {
  if (!org) return null;
  const { billing_email: _billingEmail, settings: _settings, ...rest } = org;
  return { ...rest, settings: {} };
}

/** Current user/session info from /auth/me */
interface CurrentUser {
  organization_id: string;
  api_key_id: string;
  queues: string[];
  issued_at: string;
  expires_at: string;
}

interface AuthState {
  // State
  user: CurrentUser | null;
  accessToken: string | null;
  expiresAt: number | null;
  /** When `user` and `currentOrganization` were last loaded from the API. */
  contextLoadedAt: number | null;
  organizations: Organization[];
  currentOrganization: Organization | null;
  isLoading: boolean;
  isAuthenticated: boolean;

  // Actions
  setAuth: (data: LoginResponse) => Promise<void>;
  clearAuth: () => void;
  setUser: (user: CurrentUser) => void;
  fetchCurrentUser: () => Promise<void>;
  /**
   * The API refused this tab's token. Resolves when the tab has taken over a newer session of
   * the same organization, so the request can be sent again; rejects when the session is over.
   */
  recoverSession: () => Promise<void>;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      // Initial state
      user: null,
      accessToken: null,
      expiresAt: null,
      contextLoadedAt: null,
      organizations: [],
      currentOrganization: null,
      isLoading: true,
      isAuthenticated: false,

      // Set authentication data from login response.
      // A new token is a different organization. Clear the previous user and
      // organization in this same update, or persist keeps org A's name next to
      // org B's token and the next page skips fetchCurrentUser while both are set.
      setAuth: (data: LoginResponse) => {
        replacingStoredSession(() =>
          set({
            accessToken: data.access_token,
            expiresAt: Date.now() + data.expires_in * 1000,
            contextLoadedAt: null,
            isAuthenticated: true,
            isLoading: false,
            user: null,
            organizations: [],
            currentOrganization: null,
          })
        );
        return get().fetchCurrentUser();
      },

      // Clear authentication
      clearAuth: () => {
        // The trend history belongs to the session's org/user: drop it with the session.
        // It clears the history of every session, so not while another tab holds a newer one.
        const { user, currentOrganization, accessToken } = get();
        const orgId = currentOrganization?.id ?? user?.organization_id;
        // Every end of a session comes through here, and only here it is known whose page this is.
        if (orgId) rememberReturnPath(orgId);
        const stored = readStoredSession().accessToken;
        if (!stored || stored === accessToken) {
          clearStoredTimeseries(
            orgId && user?.api_key_id ? timeseriesStorageKey(orgId, user.api_key_id) : null
          );
        }
        set({
          user: null,
          accessToken: null,
          expiresAt: null,
          contextLoadedAt: null,
          organizations: [],
          currentOrganization: null,
          isAuthenticated: false,
          isLoading: false,
        });
      },

      // Update user profile
      setUser: (user: CurrentUser) => {
        set({ user });
      },

      // Fetch current user info from /auth/me and organization details
      fetchCurrentUser: async () => {
        // The answers belong to the session that asked: another tab may have replaced it since.
        const token = get().accessToken;
        try {
          const user = await apiClient.get<CurrentUser>(API_ENDPOINTS.AUTH.ME);
          if (get().accessToken !== token) return;
          set({ user });

          // Also fetch organization details if we have an organization_id
          if (user.organization_id) {
            try {
              const org = await apiClient.get<Organization>(
                API_ENDPOINTS.ORGANIZATIONS.GET(user.organization_id)
              );
              if (get().accessToken !== token) return;
              set({
                currentOrganization: org,
                organizations: [org],
                contextLoadedAt: Date.now(),
              });
            } catch (orgError) {
              console.warn('Failed to fetch organization details:', orgError);
            }
          }
        } catch {
          // Silently fail - user info is optional for basic functionality
          console.warn('Failed to fetch current user info');
        }
      },

      recoverSession: async () => {
        const outcome = followStoredSession();
        if (outcome === 'taken-over') return;
        if (outcome === 'unchanged') endSession();
        throw new Error('The session has ended');
      },

      // Logout
      logout: async () => {
        try {
          // The backend ends the whole login session, its refresh token included. A server
          // that does not answer must not keep the user signed in here.
          await apiClient.post(API_ENDPOINTS.AUTH.LOGOUT, undefined, {
            timeoutMs: LOGOUT_TIMEOUT_MS,
          });
        } catch {
          // Silently ignore logout errors - we clear local state regardless
        } finally {
          get().clearAuth();
          if (typeof window !== 'undefined') {
            window.location.href = '/';
          }
        }
      },
    }),
    {
      name: SESSION_STORAGE_KEY,
      storage: createSessionStorage(),
      // Persist accessToken (short-lived) and organization context
      partialize: (state) => ({
        accessToken: state.accessToken,
        expiresAt: state.expiresAt,
        contextLoadedAt: state.contextLoadedAt,
        isAuthenticated: state.isAuthenticated,
        currentOrganization: toPersistedOrganization(state.currentOrganization),
        user: state.user,
      }),
      // Reading the storage again (another tab changed it) must not lose what is only in memory.
      merge: (persisted, current) => {
        const stored = (persisted ?? {}) as Partial<AuthState>;
        const merged = { ...current, ...stored };
        const known = current.currentOrganization;
        const org = stored.currentOrganization;
        if (known && org?.id === known.id) {
          merged.currentOrganization = { ...known, ...org, settings: known.settings };
        } else if (known && !org && stored.user?.organization_id === known.id) {
          // The other tab has loaded its user, but not yet the organization
          merged.currentOrganization = known;
        }
        return merged;
      },
      // v1: stop persisting organization settings (webhook token) and billing_email.
      // Returning from migrate makes zustand rewrite the stored value right away, which
      // scrubs copies written by older versions.
      version: 1,
      migrate: (persisted) => {
        const state = (persisted ?? {}) as { currentOrganization?: Organization | null };
        return {
          ...state,
          currentOrganization: toPersistedOrganization(state.currentOrganization ?? null),
        } as never;
      },
    }
  )
);

/** The login page has nothing to lead away from, but a form that somebody may be filling in. */
function isLoginPage(): boolean {
  return window.location.pathname === '/';
}

/** End this tab's session and go to the login page, which leads back here. */
function endSession(): void {
  useAuthStore.getState().clearAuth();
  if (!isLoginPage()) window.location.href = '/';
}

/**
 * Bring this tab in line with the stored session after another tab changed it.
 * - `unchanged`: the stored session is this tab's own, or not usable (yet).
 * - `taken-over`: a newer sign-in to the same organization; the page stays as it is.
 * - `left`: signed out elsewhere, or signed in to another organization. The page on screen
 *   belongs to neither, so it is replaced: nobody should act on one organization while the
 *   next click opens another.
 */
function followStoredSession(): 'unchanged' | 'taken-over' | 'left' {
  const { accessToken, currentOrganization, user } = useAuthStore.getState();
  if (!accessToken) return 'unchanged';
  const stored = readStoredSession();
  if (stored.accessToken === accessToken) return 'unchanged';
  if (!stored.accessToken) {
    endSession();
    return 'left';
  }
  if (stored.expiresAt !== null && Date.now() > stored.expiresAt) return 'unchanged';
  // The other tab is still loading its organization; its next write brings us here again.
  if (!stored.organizationId) return 'unchanged';
  const ownOrganizationId = currentOrganization?.id ?? user?.organization_id;
  if (stored.organizationId === ownOrganizationId || isLoginPage()) {
    void useAuthStore.persist.rehydrate();
    return 'taken-over';
  }
  window.location.href = '/dashboard';
  return 'left';
}

// Initialize API client with auth store
if (typeof window !== 'undefined') {
  apiClient.setTokenGetter(() => useAuthStore.getState().accessToken);
  apiClient.setSessionRecovery(() => useAuthStore.getState().recoverSession());

  // Check if token is expired and clear auth if so
  function checkTokenExpiration() {
    const { accessToken, expiresAt } = useAuthStore.getState();
    if (!accessToken || !expiresAt || Date.now() <= expiresAt) return;
    if (followStoredSession() !== 'unchanged') return;
    console.warn('Token expired, clearing auth');
    endSession();
  }

  // After rehydration, check if token is still valid. localStorage hydration is
  // synchronous and has already finished inside create(), so a listener added now would
  // never fire: run the check right away, and keep the listener for async storages.
  const onHydrated = (state: AuthState | undefined) => {
    // Set loading to false after hydration
    useAuthStore.setState({ isLoading: false });
    if (!state) return;

    // If we have a token but it's expired, clear auth
    if (state.accessToken && state.expiresAt) {
      if (Date.now() > state.expiresAt) {
        useAuthStore.getState().clearAuth();
        return;
      }

      // We have a valid token. If user/organization context wasn't restored (prior fetch
      // failed, or storage was partially cleared), fetch it now so pages like
      // /settings/organization don't get stuck on "No organization selected". Fetch it as
      // well when it is old: the plan, the name and the queues of the key change while a
      // session runs. Not on every page load, which would cost two requests each time.
      //
      // Wait for the runtime config first: until /api/config answers, the API client only
      // knows the hosted default host, and this request carries the session token. If
      // the config cannot be loaded (hosted dashboards refuse to guess a host), skip it.
      const contextAge = Date.now() - (state.contextLoadedAt ?? 0);
      if (!state.user || !state.currentOrganization || contextAge > CONTEXT_MAX_AGE_MS) {
        loadRuntimeConfig()
          .then(() => useAuthStore.getState().fetchCurrentUser())
          .catch(() => {});
      }
    }
  };

  if (useAuthStore.persist.hasHydrated()) {
    onHydrated(useAuthStore.getState());
  } else {
    useAuthStore.persist.onFinishHydration(onHydrated);
  }

  // Periodically check token expiration (every minute)
  setInterval(checkTokenExpiration, 60 * 1000);

  // Another tab signed in, signed out or renamed the organization. `key` is null when the
  // whole storage was cleared.
  window.addEventListener('storage', (event) => {
    if (event.key !== SESSION_STORAGE_KEY && event.key !== null) return;
    const own = useAuthStore.getState().accessToken;
    if (own && readStoredSession().accessToken === own) {
      void useAuthStore.persist.rehydrate();
      return;
    }
    followStoredSession();
  });

  // Also check on visibility change (when user comes back to tab): a tab the browser had
  // frozen gets neither the timer nor the storage event.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && followStoredSession() === 'unchanged') {
      checkTokenExpiration();
    }
  });
}
