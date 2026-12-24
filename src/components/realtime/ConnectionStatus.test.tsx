import { act } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { mockAuthenticatedState } from '@/test/utils';
import { wsClient } from '@/lib/websocket';
import { ConnectionStatus } from './ConnectionStatus';

describe('ConnectionStatus', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    await mockAuthenticatedState();
    vi.spyOn(wsClient, 'setAccessToken').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('is rendered as connecting on the server, whatever the client has become', () => {
    vi.spyOn(wsClient, 'getConnectionState').mockReturnValue('live');
    const html = renderToString(<ConnectionStatus />);
    expect(html).toContain('Realtime Connecting');
    expect(html).not.toContain('Offline');
    expect(html).not.toContain('Retry');
  });

  it('shows the age of the last event and lets it grow', () => {
    vi.spyOn(wsClient, 'getConnectionState').mockReturnValue('live');
    let last: string | null = null;
    vi.spyOn(wsClient, 'getLastEventAt').mockImplementation(() => last);
    render(<ConnectionStatus />);
    expect(screen.getByLabelText('Realtime Live')).toBeInTheDocument();

    last = new Date().toISOString();
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.getByLabelText('Realtime Live, last event 5s ago')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(60_000));
    expect(screen.getByLabelText('Realtime Live, last event 1m ago')).toBeInTheDocument();
  });
});
