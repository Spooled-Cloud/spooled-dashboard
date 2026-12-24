/**
 * WebSocket Connection Status Indicator
 */

import { useEffect, useState } from 'react';
import { useWebSocketConnection, wsClient } from '@/lib/websocket';
import { cn } from '@/lib/utils/cn';

function formatSyncAge(iso: string | null): string | null {
  if (!iso) return null;
  const ms = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(ms) || ms < 0) return null;
  if (ms < 5000) return 'just now';
  if (ms < 60_000) return `${Math.floor(ms / 1000)}s ago`;
  if (ms < 3600_000) return `${Math.floor(ms / 60_000)}m ago`;
  return `${Math.floor(ms / 3600_000)}h ago`;
}

const AGE_REFRESH_MS = 5000;

/** The age of the last event, kept current while no event arrives. */
function useSyncAge(): string | null {
  // Nothing on the first render, which has to match the HTML of the server.
  const [age, setAge] = useState<string | null>(null);
  useEffect(() => {
    const update = () => setAge(formatSyncAge(wsClient.getLastEventAt()));
    update();
    const timer = setInterval(update, AGE_REFRESH_MS);
    return () => clearInterval(timer);
  }, []);
  return age;
}

export function ConnectionStatus() {
  const { isConnected, state, retry } = useWebSocketConnection();

  const statusConfig =
    state === 'live' || isConnected
      ? {
          label: 'Live',
          dotClass: 'bg-status-completed',
          pingClass: '',
          textClass: 'text-status-completed-foreground',
          showPing: true,
          showRetry: false,
        }
      : state === 'connecting' || state === 'reconnecting'
        ? {
            label: state === 'reconnecting' ? 'Reconnecting' : 'Connecting',
            dotClass: 'bg-status-retrying',
            pingClass: '',
            textClass: 'text-status-retrying-foreground',
            showPing: true,
            showRetry: false,
          }
        : state === 'degraded'
          ? {
              label: 'Degraded',
              dotClass: 'bg-status-warning',
              pingClass: '',
              textClass: 'text-status-warning-foreground',
              showPing: false,
              showRetry: true,
            }
          : state === 'auth_failed'
            ? {
                label: 'Auth lost',
                dotClass: 'bg-status-failed',
                pingClass: '',
                textClass: 'text-status-failed-text',
                showPing: false,
                showRetry: false,
              }
            : {
                label: state === 'offline' ? 'Offline' : 'Stopped',
                dotClass: 'bg-status-offline',
                pingClass: '',
                textClass: 'text-status-offline-foreground',
                showPing: false,
                showRetry: state === 'offline' || state === 'stopped',
              };

  const syncAge = useSyncAge();

  return (
    <div
      className={cn('flex items-center gap-2 text-xs font-medium', statusConfig.textClass)}
      title={syncAge ? `Last event ${syncAge}` : undefined}
      aria-label={`Realtime ${statusConfig.label}${syncAge ? `, last event ${syncAge}` : ''}`}
    >
      <span className="relative flex h-2 w-2" aria-hidden>
        {statusConfig.showPing ? (
          <span
            className={cn(
              'absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 motion-reduce:animate-none',
              statusConfig.pingClass
            )}
          />
        ) : null}
        <span className={cn('relative inline-flex h-2 w-2 rounded-full', statusConfig.dotClass)} />
      </span>
      <span className="hidden sm:inline">{statusConfig.label}</span>
      {syncAge && (state === 'live' || isConnected) ? (
        <span className="hidden text-muted-foreground md:inline">· {syncAge}</span>
      ) : null}
      {statusConfig.showRetry ? (
        <button
          type="button"
          onClick={() => retry()}
          className="hidden rounded px-1.5 py-0.5 text-[11px] font-semibold underline-offset-2 hover:underline sm:inline"
        >
          Retry
        </button>
      ) : null}
    </div>
  );
}
