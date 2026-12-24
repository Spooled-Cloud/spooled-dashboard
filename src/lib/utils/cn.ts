import { type ClassValue, clsx } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/** `stack-y-*` (global.css) replaces and is replaced like the `space-y-*` it stands in for. */
const twMerge = extendTailwindMerge<'stack-y'>({
  extend: {
    classGroups: { 'stack-y': [{ 'stack-y': [(value: string) => !isNaN(Number(value))] }] },
  },
});

/**
 * Utility function to merge Tailwind CSS classes
 * Combines clsx for conditional classes and tailwind-merge for deduplication
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
