import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TurnstileState } from './turnstile';

const scripts = () =>
  [...document.querySelectorAll('script')].filter((s) => s.src.includes('challenges.cloudflare'));

describe('loading the Turnstile script', () => {
  let mountTurnstile: typeof import('./turnstile').mountTurnstile;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetModules();
    ({ mountTurnstile } = await import('./turnstile'));
  });
  afterEach(() => {
    vi.useRealTimers();
    scripts().forEach((s) => s.remove());
    delete (window as unknown as { turnstile?: unknown }).turnstile;
  });

  const mount = () => {
    const states: TurnstileState[] = [];
    const handle = mountTurnstile(document.createElement('div'), 'key', (s) => states.push(s));
    return { states, handle };
  };

  it('loads it once for several widgets', async () => {
    mount();
    mount();
    expect(scripts()).toHaveLength(1);
  });

  it('gives up on a blocked script and tries again for the next widget', async () => {
    const { states } = mount();
    scripts()[0].dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(0);
    expect(states).toEqual(['unavailable']);
    mount();
    expect(scripts()).toHaveLength(1);
  });

  it('gives up on a script that never answers', async () => {
    const { states } = mount();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(states).toEqual(['unavailable']);
  });

  it('renders nothing for a widget that has left the page', async () => {
    const { handle } = mount();
    handle.remove();
    const render = vi.fn();
    (window as unknown as { turnstile?: unknown }).turnstile = { render };
    scripts()[0].dispatchEvent(new Event('load'));
    await vi.advanceTimersByTimeAsync(0);
    expect(render).not.toHaveBeenCalled();
  });
});
