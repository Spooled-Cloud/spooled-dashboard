import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen } from '@/test/utils';
import * as runtime from '@/lib/config/runtime';
import { OnboardingPage } from './OnboardingPage';

describe('the terms line of the sign-up form', () => {
  afterEach(() => vi.restoreAllMocks());

  it('links the terms and the privacy policy on the hosted service', () => {
    render(<OnboardingPage />);

    expect(screen.getByText(/by creating an organization you agree/i)).toBeInTheDocument();
    for (const [name, href] of [
      ['Terms of Service', 'https://spooled.cloud/terms/'],
      ['Privacy Policy', 'https://spooled.cloud/privacy/'],
    ]) {
      const link = screen.getByRole('link', { name });
      expect(link).toHaveAttribute('href', href);
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener');
    }
  });

  it('says nothing on a dashboard of a self-hosted backend', () => {
    vi.spyOn(runtime, 'isHostedService').mockReturnValue(false);

    render(<OnboardingPage />);

    expect(screen.queryByText(/by creating an organization you agree/i)).not.toBeInTheDocument();
  });
});
