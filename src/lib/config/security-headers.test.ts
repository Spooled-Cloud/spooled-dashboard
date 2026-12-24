import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { onRequest } from '@/middleware';
import { contentSecurityPolicy } from './security-headers';

const config = { apiUrl: 'https://api.example.com/spooled', wsUrl: 'wss://live.example.com' };

function directives(policy: string): Record<string, string[]> {
  return Object.fromEntries(
    policy.split('; ').map((directive) => {
      const [name, ...sources] = directive.split(' ');
      return [name, sources];
    })
  );
}

describe('content security policy', () => {
  it('lets the page talk to the configured hosts only', () => {
    const policy = directives(
      contentSecurityPolicy({ ...config, sentryDsn: 'https://key@o1.ingest.sentry.io/42' })
    );
    expect(policy['connect-src']).toEqual([
      "'self'",
      'https://api.example.com',
      'wss://live.example.com',
      'https://o1.ingest.sentry.io',
    ]);
    expect(policy['frame-ancestors']).toEqual(["'none'"]);
  });

  it('allows the inline scripts of the page by their hash, and no others', () => {
    const code = '(()=>{self.Astro={}})()';
    const hash = createHash('sha256').update(code).digest('base64');
    const policy = directives(
      contentSecurityPolicy(config, `<script>${code}</script><script src="/_astro/a.js"></script>`)
    );
    expect(policy['script-src']).toEqual(["'self'", `'sha256-${hash}'`]);
  });

  it('allows Cloudflare only for a deployment with a Turnstile key', () => {
    const turnstile = 'https://challenges.cloudflare.com';
    expect(contentSecurityPolicy(config)).not.toContain(turnstile);
    const policy = directives(contentSecurityPolicy({ ...config, turnstileSiteKey: '0x4' }));
    expect(policy['script-src']).toContain(turnstile);
    expect(policy['frame-src']).toEqual([turnstile]);
  });

  it('leaves out an address it cannot read', () => {
    const policy = directives(contentSecurityPolicy({ apiUrl: 'not a url', wsUrl: '' }));
    expect(policy['connect-src']).toEqual(["'self'"]);
  });
});

describe('the headers of an answer', () => {
  afterEach(() => vi.unstubAllEnvs());

  type Handler = (
    context: { request: Request },
    next: () => Promise<Response>
  ) => Promise<Response>;
  const answer = (response: Response) =>
    (onRequest as unknown as Handler)(
      { request: new Request('http://localhost/', { headers: { host: 'dash.example.com' } }) },
      async () => response
    );

  it('enforce the policy for a page and keep the page as it is', async () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('PUBLIC_API_URL', 'https://api.example.com');
    const html = '<html><script>start()</script></html>';
    const page = await answer(new Response(html, { headers: { 'Content-Type': 'text/html' } }));

    const policy = page.headers.get('Content-Security-Policy') ?? '';
    expect(policy).toContain("script-src 'self' 'sha256-");
    expect(policy).toContain('https://api.example.com wss://api.example.com');
    expect(policy).not.toMatch(/script-src[^;]*unsafe/);
    expect(page.headers.get('X-Frame-Options')).toBe('DENY');
    expect(await page.text()).toBe(html);
  });

  it('leave a policy alone that is already there', async () => {
    vi.stubEnv('DEV', false);
    const page = await answer(
      new Response('', { headers: { 'Content-Security-Policy': "default-src 'none'" } })
    );
    expect(page.headers.get('Content-Security-Policy')).toBe("default-src 'none'");
  });
});

describe('fonts', () => {
  it('come from here: no file of the app names a font server', () => {
    const files = (readdirSync('src', { recursive: true }) as string[])
      .filter((file) => /\.(astro|css|tsx?|mjs)$/.test(file) && !file.includes('.test.'))
      .map((file) => join('src', file));
    expect(files.length).toBeGreaterThan(100);
    const naming = files.filter((file) =>
      /fonts\.(googleapis|gstatic)\.com|use\.typekit|fonts\.bunny/.test(readFileSync(file, 'utf8'))
    );
    expect(naming).toEqual([]);
  });
});
