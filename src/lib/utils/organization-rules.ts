/**
 * Rules of the backend for an organization's name and slug (`CreateOrganizationRequest`), so a
 * form can say what is wrong before it sends anything. Reserved slugs are the backend's own.
 */

/** HTML `pattern` for the slug: starts with a letter, single hyphens between words. */
export const SLUG_PATTERN = '[a-z][a-z0-9]*(-[a-z0-9]+)*';

export function organizationNameError(name: string): string | null {
  const length = [...name].length;
  return length < 3 || length > 100 ? 'The name must have 3 to 100 characters.' : null;
}

export function organizationSlugError(slug: string): string | null {
  if (slug.length < 3 || slug.length > 50) return 'The slug must have 3 to 50 characters.';
  if (!new RegExp(`^${SLUG_PATTERN}$`).test(slug)) {
    return 'The slug must start with a letter and hold only lowercase letters, digits and single hyphens.';
  }
  return null;
}

/** A slug for a name, made the way the backend makes one: "3M Company" is "org-3m-company". */
export function slugFromName(name: string): string {
  const words = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const slug = /^[0-9]/.test(words) ? `org-${words}` : words;
  return slug.slice(0, 50).replace(/-$/, '');
}
