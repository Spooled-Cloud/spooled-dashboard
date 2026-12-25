import { describe, it, expect, beforeEach, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { render, screen } from '@/test/utils';
import { server } from '@/test/mocks/server';
import { useAuthStore } from '@/stores/auth';
import { apiClient } from '@/lib/api/client';
import { LoginPage } from './LoginPage';

const API = 'https://api.spooled.cloud/api/v1';
const replace = vi.fn();

describe('the sign-in page with a stored session', () => {
  beforeEach(() => {
    replace.mockClear();
    Object.defineProperty(window, 'location', {
      value: {
        href: 'http://localhost:3000/',
        origin: 'http://localhost:3000',
        pathname: '/',
        search: '',
        hash: '',
        replace,
      },
      writable: true,
      configurable: true,
    });
    useAuthStore.setState({
      accessToken: 'stored-token',
      expiresAt: Date.now() + 60_000,
      isAuthenticated: true,
      isLoading: false,
    });
  });

  it('goes on to the overview without showing the form', async () => {
    render(<LoginPage />);

    expect(screen.queryByLabelText('API Key')).not.toBeInTheDocument();
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/dashboard'));
    expect(screen.queryByLabelText('API Key')).not.toBeInTheDocument();
  });

  it('shows the form, and goes nowhere, when the server refuses the token', async () => {
    server.use(http.get(`${API}/auth/me`, () => new HttpResponse(null, { status: 401 })));

    render(<LoginPage />);

    expect(await screen.findByLabelText('API Key')).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it('does not wait long for an API that does not answer', () => {
    const get = vi.spyOn(apiClient, 'get').mockReturnValue(new Promise<never>(() => {}));
    useAuthStore.setState({ accessToken: 'token', isAuthenticated: true, expiresAt: null });

    render(<LoginPage />);

    expect(get).toHaveBeenCalledWith('/api/v1/auth/me', undefined, { timeoutMs: 5000 });
    get.mockRestore();
  });

  it('shows the form at once without a session', () => {
    useAuthStore.setState({ accessToken: null, expiresAt: null, isAuthenticated: false });

    render(<LoginPage />);

    expect(screen.getByLabelText('API Key')).toBeInTheDocument();
  });
});
