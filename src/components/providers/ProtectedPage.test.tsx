import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, mockAuthenticatedState } from '@/test/utils';
import { useAuthStore } from '@/stores/auth';
import { ProtectedPage } from './ProtectedPage';

function Broken(): never {
  throw new Error('render failed');
}

describe('ProtectedPage', () => {
  beforeEach(async () => {
    await mockAuthenticatedState();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    delete window.Sentry;
    vi.restoreAllMocks();
  });

  it('shows an error card, and reports it, when the page fails to render', async () => {
    const captureException = vi.fn();
    window.Sentry = { captureException };
    render(
      <ProtectedPage>
        <Broken />
      </ProtectedPage>
    );

    expect(await screen.findByText('Something went wrong')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
    expect(captureException).toHaveBeenCalledOnce();
  });

  it('shows the session notice on a page that is opened shortly before the end', async () => {
    useAuthStore.setState({ expiresAt: Date.now() + 9 * 60_000 });
    render(
      <ProtectedPage>
        <p>Content</p>
      </ProtectedPage>
    );
    expect(await screen.findByText(/your session ends at/i)).toBeInTheDocument();
  });
});
