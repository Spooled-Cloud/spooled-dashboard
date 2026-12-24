/**
 * Tests for OnboardingPage component
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OnboardingPage } from './OnboardingPage';
import { organizationsAPI } from '@/lib/api/organizations';

// Mock the clipboard API
const mockClipboard = {
  writeText: vi.fn().mockResolvedValue(undefined),
};
Object.assign(navigator, { clipboard: mockClipboard });

describe('OnboardingPage', () => {
  it('should render the organization creation form', () => {
    render(<OnboardingPage />);

    expect(screen.getByRole('heading', { name: 'Create Organization' })).toBeInTheDocument();
    expect(screen.getByLabelText('Organization Name')).toBeInTheDocument();
    expect(screen.getByLabelText('URL Slug')).toBeInTheDocument();
    expect(screen.getByLabelText('Billing Email (optional)')).toBeInTheDocument();
  });

  it('should have a disabled submit button when fields are empty', () => {
    render(<OnboardingPage />);

    const submitButton = screen.getByRole('button', { name: 'Create Organization' });
    expect(submitButton).toBeDisabled();
  });

  it('should auto-generate slug from name', async () => {
    const user = userEvent.setup();
    render(<OnboardingPage />);

    const nameInput = screen.getByLabelText('Organization Name');
    await user.type(nameInput, 'My Test Company');

    const slugInput = screen.getByLabelText('URL Slug');
    expect(slugInput).toHaveValue('my-test-company');
  });

  it('should handle special characters in name when generating slug', async () => {
    const user = userEvent.setup();
    render(<OnboardingPage />);

    const nameInput = screen.getByLabelText('Organization Name');
    await user.type(nameInput, 'Company @#$ Name!');

    const slugInput = screen.getByLabelText('URL Slug');
    expect(slugInput).toHaveValue('company-name');
  });

  it('should allow manual slug editing', async () => {
    const user = userEvent.setup();
    render(<OnboardingPage />);

    const slugInput = screen.getByLabelText('URL Slug');
    await user.type(slugInput, 'custom-slug');

    expect(slugInput).toHaveValue('custom-slug');
  });

  it('should enable submit button when required fields are filled', async () => {
    const user = userEvent.setup();
    render(<OnboardingPage />);

    const nameInput = screen.getByLabelText('Organization Name');
    await user.type(nameInput, 'Test Organization');

    const submitButton = screen.getByRole('button', { name: 'Create Organization' });
    expect(submitButton).not.toBeDisabled();
  });

  it('should toggle admin key section', async () => {
    const user = userEvent.setup();
    render(<OnboardingPage />);

    // Admin key section should be hidden by default
    expect(screen.queryByLabelText('Admin API Key')).not.toBeInTheDocument();

    // Click to show admin key section
    const adminToggle = screen.getByText('Admin Access');
    await user.click(adminToggle);

    // Admin key input should now be visible
    expect(screen.getByLabelText('Admin API Key')).toBeInTheDocument();
  });

  it('should display sign in link', () => {
    render(<OnboardingPage />);

    const signInLink = screen.getByText('Already have an API key? Sign in');
    expect(signInLink).toBeInTheDocument();
    expect(signInLink).toHaveAttribute('href', '/');
  });

  it('should allow typing in billing email field', async () => {
    const user = userEvent.setup();
    render(<OnboardingPage />);

    const emailInput = screen.getByLabelText('Billing Email (optional)');
    await user.type(emailInput, 'billing@example.com');

    expect(emailInput).toHaveValue('billing@example.com');
  });

  it('should display helpful description', () => {
    render(<OnboardingPage />);

    expect(screen.getByText('You get an API key for it right away.')).toBeInTheDocument();
  });

  it('should display slug format hint', () => {
    render(<OnboardingPage />);

    expect(screen.getByText(/starting with a letter/)).toBeInTheDocument();
  });
});

describe('OnboardingPage slug generation', () => {
  it('should convert spaces to hyphens', async () => {
    const user = userEvent.setup();
    render(<OnboardingPage />);

    const nameInput = screen.getByLabelText('Organization Name');
    await user.type(nameInput, 'Test Company Name');

    const slugInput = screen.getByLabelText('URL Slug');
    expect(slugInput).toHaveValue('test-company-name');
  });

  it('should convert to lowercase', async () => {
    const user = userEvent.setup();
    render(<OnboardingPage />);

    const nameInput = screen.getByLabelText('Organization Name');
    await user.type(nameInput, 'TEST COMPANY');

    const slugInput = screen.getByLabelText('URL Slug');
    expect(slugInput).toHaveValue('test-company');
  });

  it('should remove leading and trailing hyphens', async () => {
    const user = userEvent.setup();
    render(<OnboardingPage />);

    const nameInput = screen.getByLabelText('Organization Name');
    await user.type(nameInput, ' Test Company ');

    const slugInput = screen.getByLabelText('URL Slug');
    // Slug should not start or end with hyphen
    const value = (slugInput as HTMLInputElement).value;
    expect(value.startsWith('-')).toBe(false);
    expect(value.endsWith('-')).toBe(false);
  });

  it('should collapse multiple hyphens', async () => {
    const user = userEvent.setup();
    render(<OnboardingPage />);

    const nameInput = screen.getByLabelText('Organization Name');
    await user.type(nameInput, 'Test   Company');

    const slugInput = screen.getByLabelText('URL Slug');
    const value = (slugInput as HTMLInputElement).value;
    expect(value.includes('--')).toBe(false);
  });
});

describe('OnboardingPage copy API key', () => {
  it('shows a message instead of an unhandled rejection when the clipboard is blocked', async () => {
    vi.spyOn(organizationsAPI, 'create').mockResolvedValueOnce({
      organization: {
        id: 'org-1',
        name: 'Acme',
        slug: 'acme',
        plan_tier: 'free',
        settings: {},
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
      api_key: {
        id: 'key-1',
        key: 'sk_live_abc',
        name: 'Default',
        created_at: '2026-01-01T00:00:00Z',
      },
    } as unknown as Awaited<ReturnType<typeof organizationsAPI.create>>);

    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const user = userEvent.setup();
      vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(
        new Error('NotAllowedError')
      );
      render(<OnboardingPage />);
      await user.type(screen.getByLabelText('Organization Name'), 'Acme');
      await user.click(screen.getByRole('button', { name: /create organization/i }));

      await user.click(await screen.findByRole('button', { name: 'Copy API key' }));

      expect(await screen.findByText(/could not copy automatically/i)).toBeInTheDocument();
      await waitFor(() => expect(unhandled).not.toHaveBeenCalled());
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('keeps a slug that was edited by hand, and makes one the API accepts', async () => {
    const user = userEvent.setup();
    render(<OnboardingPage />);
    const name = screen.getByLabelText(/organization name/i);
    const slug = screen.getByLabelText(/url slug/i);
    await user.type(name, '3M');
    expect(slug).toHaveValue('org-3m');
    await user.clear(slug);
    await user.type(slug, 'mmm');
    await user.type(name, ' Company');
    expect(slug).toHaveValue('mmm');
  });

  it('says what is wrong with a slug before it is sent', async () => {
    const create = vi.spyOn(organizationsAPI, 'create');
    create.mockClear();
    const user = userEvent.setup();
    render(<OnboardingPage />);
    await user.type(screen.getByLabelText(/organization name/i), 'Acme');
    const slug = screen.getByLabelText(/url slug/i);
    await user.clear(slug);
    await user.type(slug, '3m-company');
    // Past the browser's own check, as with a browser that has none.
    slug.closest('form')!.noValidate = true;
    await user.click(screen.getByRole('button', { name: /create organization/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('must start with a letter');
    expect(create).not.toHaveBeenCalled();
  });
});
