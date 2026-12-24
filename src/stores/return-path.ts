/**
 * Where to send the user after they sign in again.
 *
 * The path (including query and hash) is kept in sessionStorage under
 * `redirect_after_login` when a protected page bounces to the login page.
 */

const KEY = 'redirect_after_login';
/** The organization the page belonged to, when it is known. */
const ORG_KEY = 'redirect_after_login_org';

/**
 * Remember the current page (path + query + hash) unless it is the login page itself.
 *
 * The end of a session is noticed in more than one place. The first knows whose page it was; one
 * that comes later for the same page, when the session is gone, must not make it nobody's.
 */
export function rememberReturnPath(organizationId?: string | null): void {
  if (typeof window === 'undefined') return;
  const { pathname, search, hash } = window.location;
  if (pathname === '/') return;
  try {
    const path = `${pathname}${search}${hash}`;
    if (organizationId) sessionStorage.setItem(ORG_KEY, organizationId);
    else if (sessionStorage.getItem(KEY) !== path) sessionStorage.removeItem(ORG_KEY);
    sessionStorage.setItem(KEY, path);
  } catch {
    // storage unavailable
  }
}

/**
 * Read and clear the remembered path. Only same-origin destinations are returned.
 * The value is resolved against our own origin and kept only if it stays
 * same-origin; this rejects absolute URLs ("https://evil.com"), protocol-relative
 * ("//evil.com") and backslash-normalized ("/\evil.com") open redirects that a simple
 * leading-slash check would let through.
 *
 * A page of another organization than the one that signed in now is not returned: its job,
 * queue or workflow is a 404 there.
 */
export function consumeReturnPath(organizationId?: string | null): string | null {
  if (typeof window === 'undefined') return null;
  let stored: string | null;
  let owner: string | null;
  try {
    stored = sessionStorage.getItem(KEY);
    owner = sessionStorage.getItem(ORG_KEY);
    sessionStorage.removeItem(KEY);
    sessionStorage.removeItem(ORG_KEY);
  } catch {
    return null;
  }
  if (!stored || (owner && organizationId && owner !== organizationId)) return null;
  try {
    const url = new URL(stored, window.location.origin);
    if (url.origin === window.location.origin) {
      return url.pathname + url.search + url.hash;
    }
  } catch {
    // fall through
  }
  return null;
}
