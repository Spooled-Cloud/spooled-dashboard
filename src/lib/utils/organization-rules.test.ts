import { describe, expect, it } from 'vitest';
import { organizationNameError, organizationSlugError, slugFromName } from './organization-rules';

describe('organization rules', () => {
  it.each([
    ['3M Company', 'org-3m-company'],
    ["O'Reilly & Sons", 'o-reilly-sons'],
    ['  Acme   Inc. ', 'acme-inc'],
    ['---', ''],
  ])('makes a slug the API accepts from %j', (name, slug) => {
    expect(slugFromName(name)).toBe(slug);
    if (slug) expect(organizationSlugError(slug)).toBeNull();
  });

  it('cuts a long slug at 50 characters, without a hyphen at the end', () => {
    const slug = slugFromName(`${'a'.repeat(49)} bcd`);
    expect(slug).toBe('a'.repeat(49));
  });

  it.each(['3m-company', 'ab', 'a--b', '-abc', 'abc-', 'Abc', 'a'.repeat(51)])(
    'refuses the slug %j',
    (slug) => expect(organizationSlugError(slug)).not.toBeNull()
  );

  it('wants a name of 3 to 100 characters', () => {
    expect(organizationNameError('ab')).not.toBeNull();
    expect(organizationNameError('abc')).toBeNull();
    expect(organizationNameError('a'.repeat(101))).not.toBeNull();
  });
});
