import { describe, it, expect, vi, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import { EmptyState } from './empty-state';

describe('EmptyState and reduced motion', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is there at once for a visitor who asked for less motion', () => {
    vi.stubGlobal(
      'matchMedia',
      (query: string) =>
        ({
          matches: query.includes('prefers-reduced-motion'),
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
          addListener: () => {},
          removeListener: () => {},
        }) as unknown as MediaQueryList
    );

    const { container } = render(<EmptyState title="Nothing here" />);
    const box = container.firstElementChild as HTMLElement;

    expect(box.style.opacity).not.toBe('0');
    expect(box.style.transform).not.toContain('scale(0.95)');
  });
});
