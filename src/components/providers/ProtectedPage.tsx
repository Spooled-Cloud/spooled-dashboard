import { AuthGuard } from '@/components/auth/AuthGuard';
import { SessionExpiryNotice } from '@/components/auth/SessionExpiryNotice';
import { ErrorBoundary } from '@/components/error/ErrorBoundary';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { RuntimeConfigBootstrap } from '@/components/providers/RuntimeConfigBootstrap';
import { RealtimeProvider } from '@/components/realtime/RealtimeProvider';
import { Toaster } from '@/components/ui/toast';

interface ProtectedPageProps {
  children: React.ReactNode;
}

/**
 * ProtectedPage - Wraps page content with configuration, authentication, and query provider
 *
 * Use this for all dashboard pages to ensure:
 * 1. Runtime config is loaded before API/WebSocket use
 * 2. User is authenticated (redirects to login if not)
 * 3. TanStack Query context is available
 * 4. Real-time WebSocket updates are enabled
 * 5. Toast notifications are available
 * 6. A page that fails to render shows an error card instead of an empty content area
 */
export function ProtectedPage({ children }: ProtectedPageProps) {
  return (
    <RuntimeConfigBootstrap>
      <QueryProvider>
        <AuthGuard>
          <RealtimeProvider>
            <SessionExpiryNotice />
            <ErrorBoundary>{children}</ErrorBoundary>
            <Toaster richColors position="top-right" />
          </RealtimeProvider>
        </AuthGuard>
      </QueryProvider>
    </RuntimeConfigBootstrap>
  );
}
