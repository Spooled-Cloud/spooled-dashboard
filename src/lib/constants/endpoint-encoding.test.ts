import { describe, it, expect } from 'vitest';
import { API_ENDPOINTS } from './api';

const NAME = 'a/b?c#d e';
const ENCODED = 'a%2Fb%3Fc%23d%20e';

type Builder = (...args: string[]) => string;

function builders(node: object, path: string): Array<[string, Builder]> {
  return Object.entries(node).flatMap(([key, value]) => {
    const name = path ? `${path}.${key}` : key;
    if (typeof value === 'function') return [[name, value as Builder] as [string, Builder]];
    return typeof value === 'object' ? builders(value, name) : [];
  });
}

describe('API_ENDPOINTS', () => {
  const all = builders(API_ENDPOINTS, '');

  it('has builders to check', () => {
    expect(all.length).toBeGreaterThan(30);
  });

  it.each(all)('%s keeps an id or a name inside its path segment', (_, build) => {
    const args = Array.from({ length: build.length }, () => NAME);
    const url = new URL(build(...args), 'https://api.example.com');

    expect(url.search).toBe('');
    expect(url.hash).toBe('');
    expect(url.pathname.split('/').filter((part) => part === ENCODED)).toHaveLength(args.length);
  });
});
