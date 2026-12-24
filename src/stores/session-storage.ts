/**
 * The stored session, which all tabs of the browser share.
 *
 * Every tab keeps its own copy of the session in memory, and zustand's `persist` writes the
 * whole copy back on every change. Without a check an old tab therefore put its own token over
 * the session of a newer sign-in, or emptied it when its own session ended. A tab writes only
 * while the stored token is the one it last read or wrote itself; `replacing` is the exception
 * for a sign-in, which is meant to take the place of whatever is stored.
 */

import type { PersistStorage, StorageValue } from 'zustand/middleware';

export const SESSION_STORAGE_KEY = 'auth-storage';

interface PersistedSession {
  accessToken?: string | null;
  expiresAt?: number | null;
  user?: { organization_id?: string } | null;
}

export interface StoredSession {
  accessToken: string | null;
  expiresAt: number | null;
  /** Missing while the tab that signed in is still loading its organization. */
  organizationId: string | null;
}

/** Token this tab last read from or wrote to the storage. */
let ownToken: string | null = null;
let replacingSession = false;

function readRaw(): StorageValue<PersistedSession> | null {
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as StorageValue<PersistedSession>) : null;
  } catch {
    // Storage unavailable or not ours to read
    return null;
  }
}

export function readStoredSession(): StoredSession {
  const state = readRaw()?.state;
  return {
    accessToken: state?.accessToken || null,
    expiresAt: state?.expiresAt ?? null,
    organizationId: state?.user?.organization_id ?? null,
  };
}

/** Run a store update that may replace the session of another tab: a sign-in. */
export function replacingStoredSession(update: () => void): void {
  replacingSession = true;
  try {
    update();
  } finally {
    replacingSession = false;
  }
}

export function createSessionStorage<S extends PersistedSession>(): PersistStorage<S> | undefined {
  if (typeof window === 'undefined') return undefined;
  return {
    getItem: () => {
      const value = readRaw() as StorageValue<S> | null;
      ownToken = value?.state?.accessToken || null;
      return value;
    },
    setItem: (name, value) => {
      if (!replacingSession && readStoredSession().accessToken !== ownToken) return;
      window.localStorage.setItem(name, JSON.stringify(value));
      ownToken = value.state.accessToken || null;
    },
    removeItem: (name) => window.localStorage.removeItem(name),
  };
}
