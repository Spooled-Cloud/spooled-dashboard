import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { render, screen, waitFor, mockAuthenticatedState } from '@/test/utils';
import { Toaster } from '@/components/ui/toast';
import { useAuthStore } from '@/stores/auth';
import { SessionExpiryNotice } from './SessionExpiryNotice';

describe('SessionExpiryNotice', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await mockAuthenticatedState();
  });

  afterEach(() => vi.useRealTimers());

  it('appears ten minutes before the session ends and goes away with a new sign-in', async () => {
    useAuthStore.setState({ expiresAt: Date.now() + 12 * 60_000 });
    render(
      <>
        <SessionExpiryNotice />
        <Toaster />
      </>
    );
    expect(screen.queryByText(/your session ends at/i)).not.toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(2 * 60_000 + 1000));
    const link = await screen.findByRole('link', { name: 'Sign in again in a new tab' });
    expect(link).toHaveAttribute('target', '_blank');
    // And a toast, which lies on the buttons of the page and has to go away again.
    expect(await screen.findAllByText(/your session ends at/i)).toHaveLength(2);
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    await waitFor(() => expect(screen.getAllByText(/your session ends at/i)).toHaveLength(1));

    act(() => useAuthStore.setState({ expiresAt: Date.now() + 24 * 3600_000 }));
    await waitFor(() =>
      expect(screen.queryByText(/your session ends at/i)).not.toBeInTheDocument()
    );
  });

  it('shows only the line on a page that is opened in the last minutes', async () => {
    useAuthStore.setState({ expiresAt: Date.now() + 9 * 60_000 });
    render(
      <>
        <Toaster />
        <SessionExpiryNotice />
      </>
    );
    for (const wait of [1000, 31_000]) {
      await act(() => vi.advanceTimersByTimeAsync(wait));
      expect(screen.getAllByText(/your session ends at/i)).toHaveLength(1);
    }
  });
});
