import { describe, it, expect, beforeEach } from 'vitest';
import { consumeReturnPath, rememberReturnPath } from './return-path';

const store = new Map<string, string>();
Object.defineProperty(window, 'sessionStorage', {
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  },
  configurable: true,
});

function setLocation(pathname: string, search = '', hash = '') {
  Object.defineProperty(window, 'location', {
    value: { pathname, search, hash, origin: 'https://dash.example.com', href: '' },
    writable: true,
    configurable: true,
  });
}

describe('return path', () => {
  beforeEach(() => store.clear());

  it('round-trips path, query and hash and clears the stored value', () => {
    setLocation('/jobs', '?status=failed', '#top');
    rememberReturnPath();
    expect(consumeReturnPath()).toBe('/jobs?status=failed#top');
    expect(consumeReturnPath()).toBeNull();
  });

  it('does not remember the login page', () => {
    setLocation('/');
    rememberReturnPath();
    expect(consumeReturnPath()).toBeNull();
  });

  it('rejects off-origin destinations', () => {
    setLocation('/');
    for (const bad of ['https://evil.com/x', '//evil.com', '/\\evil.com']) {
      store.set('redirect_after_login', bad);
      expect(consumeReturnPath()).toBeNull();
    }
  });

  it('does not lead into a page of the organization that was signed in before', () => {
    setLocation('/jobs/job-of-one');
    rememberReturnPath('org-one');
    expect(consumeReturnPath('org-two')).toBeNull();

    rememberReturnPath('org-one');
    expect(consumeReturnPath('org-one')).toBe('/jobs/job-of-one');

    // Nobody was signed in when the page was opened: the link may well be meant for them.
    rememberReturnPath();
    expect(consumeReturnPath('org-two')).toBe('/jobs/job-of-one');
  });

  it('keeps whose page it was when the end of the session is noticed twice', () => {
    setLocation('/jobs/job-of-one');
    rememberReturnPath('org-one');
    rememberReturnPath();
    expect(consumeReturnPath('org-two')).toBeNull();

    rememberReturnPath('org-one');
    setLocation('/queues');
    rememberReturnPath();
    expect(consumeReturnPath('org-two')).toBe('/queues');
  });
});
