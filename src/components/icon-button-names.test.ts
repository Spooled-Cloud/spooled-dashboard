import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** Every `<Button size="icon">` of the components, with the file it is in. */
function iconButtons(): Array<[string, string]> {
  const root = 'src/components';
  return (readdirSync(root, { recursive: true }) as string[])
    .filter((file) => file.endsWith('.tsx') && !file.includes('.test.'))
    .flatMap((file) => {
      const source = readFileSync(join(root, file), 'utf8');
      return [...source.matchAll(/<Button\b[\s\S]*?<\/Button>/g)]
        .map(([code]) => code)
        .filter((code) => code.includes('size="icon"'))
        .map((code): [string, string] => [file, code]);
    });
}

describe('buttons that show only an icon', () => {
  it('all have a name for screen readers', () => {
    const buttons = iconButtons();
    expect(buttons.length).toBeGreaterThan(15);
    const nameless = buttons
      .filter(([, code]) => !/aria-label=|sr-only/.test(code))
      .map(([file, code]) => `${file}: ${code.slice(0, 120)}`);
    expect(nameless).toEqual([]);
  });
});
