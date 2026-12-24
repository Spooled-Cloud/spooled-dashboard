import { ErrorBoundary } from '@/components/error/ErrorBoundary';
import { RuntimeConfigBootstrap } from '@/components/providers/RuntimeConfigBootstrap';
import { AdminDashboard } from '@/components/admin/AdminDashboard';
import { AdminOrganizationDetail } from '@/components/admin/AdminOrganizationDetail';
import { AdminOrganizationsList } from '@/components/admin/AdminOrganizationsList';
import { AdminPlansPage } from '@/components/admin/AdminPlansPage';

export function AdminDashboardShell() {
  return (
    <RuntimeConfigBootstrap>
      <ErrorBoundary>
        <AdminDashboard />
      </ErrorBoundary>
    </RuntimeConfigBootstrap>
  );
}

export function AdminOrganizationsShell() {
  return (
    <RuntimeConfigBootstrap>
      <ErrorBoundary>
        <AdminOrganizationsList />
      </ErrorBoundary>
    </RuntimeConfigBootstrap>
  );
}

export function AdminOrganizationDetailShell({ orgId }: { orgId: string }) {
  return (
    <RuntimeConfigBootstrap>
      <ErrorBoundary>
        <AdminOrganizationDetail orgId={orgId} />
      </ErrorBoundary>
    </RuntimeConfigBootstrap>
  );
}

export function AdminPlansShell() {
  return (
    <RuntimeConfigBootstrap>
      <ErrorBoundary>
        <AdminPlansPage />
      </ErrorBoundary>
    </RuntimeConfigBootstrap>
  );
}
