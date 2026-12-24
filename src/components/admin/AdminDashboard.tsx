import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Figure, Figures } from '@/components/ui/figures';
import { PageHeader } from '@/components/ui/page-header';
import { InlineError } from '@/components/ui/inline-error';
import { Skeleton } from '@/components/ui/skeleton';
import { Building2, Shield, LogOut } from 'lucide-react';
import { adminAPI, clearAdminKey, isAdminAuthenticated, type PlatformStats } from '@/lib/api/admin';
import { CreateOrganizationDialog } from './CreateOrganizationDialog';

export function AdminDashboard() {
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!isAdminAuthenticated()) {
      window.location.href = '/admin/login';
      return;
    }

    loadStats();
  }, []);

  const loadStats = async () => {
    setError(null);
    setIsLoading(true);
    try {
      const data = await adminAPI.getStats();
      setStats(data);
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to load stats'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogout = () => {
    clearAdminKey();
    window.location.href = '/admin/login';
  };

  if (isLoading) {
    return (
      <div className="stack-y-6 p-6">
        <div className="flex items-center justify-between">
          <Skeleton className="h-10 w-64" />
          <Skeleton className="h-10 w-24" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-64" />
          <Skeleton className="h-64" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center p-6">
        <InlineError title="Error Loading Dashboard" error={error} onRetry={loadStats} />
      </div>
    );
  }

  // failed / (completed + failed): the share of finished jobs that failed. n/a when none finished.
  const finished24h = (stats?.jobs.completed_24h ?? 0) + (stats?.jobs.failed_24h ?? 0);
  const failureRatePct =
    finished24h > 0 ? ((stats?.jobs.failed_24h ?? 0) / finished24h) * 100 : null;

  return (
    <div className="stack-y-6 p-6">
      {/* Header */}
      <PageHeader
        title="Admin Dashboard"
        description="Platform management and monitoring"
        actions={
          <Button variant="outline" onClick={handleLogout}>
            <LogOut className="h-4 w-4" />
            Logout
          </Button>
        }
        badge={
          <Badge variant="outline" className="border-status-warning text-status-warning-foreground">
            <Shield className="mr-1.5 h-3 w-3" />
            Admin Access
          </Badge>
        }
      />

      {/* Quick Stats */}
      <Figures className="grid-cols-2 lg:grid-cols-4">
        <Figure
          label="Organizations"
          value={stats?.organizations.total ?? 0}
          caption={`${stats?.organizations.created_this_week ?? 0} new this week, +${stats?.organizations.created_today ?? 0} today`}
        />
        <Figure
          label="Active Jobs"
          value={stats?.jobs.total_active ?? 0}
          caption="Pending, scheduled and processing"
        />
        <Figure
          label="Workers"
          value={stats?.workers.total ?? 0}
          caption={`${stats?.workers.healthy ?? 0} healthy`}
          tone={stats?.workers.healthy === stats?.workers.total ? 'default' : 'warning'}
        />
        <Figure
          label="24h Throughput"
          value={stats?.jobs.completed_24h?.toLocaleString() ?? 0}
          caption={
            failureRatePct === null
              ? 'n/a failure rate'
              : `${failureRatePct.toFixed(1)}% failure rate`
          }
          tone={failureRatePct !== null && failureRatePct >= 5 ? 'failed' : 'default'}
        />
      </Figures>

      {/* Organizations by Plan & Job Stats */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Organizations by Plan</CardTitle>
            <CardDescription>Distribution across plan tiers</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="stack-y-4">
              {stats?.organizations.by_plan.map((item) => {
                const percentage = Math.round(
                  (item.count / (stats?.organizations.total || 1)) * 100
                );
                return (
                  <div key={item.plan} className="stack-y-2">
                    <div className="flex items-center justify-between text-sm">
                      <div className="flex items-center gap-2">
                        <Badge
                          variant={
                            item.plan === 'enterprise'
                              ? 'default'
                              : item.plan === 'pro'
                                ? 'secondary'
                                : 'outline'
                          }
                          className="capitalize"
                        >
                          {item.plan}
                        </Badge>
                      </div>
                      <span className="font-medium">{item.count}</span>
                    </div>
                    <div className="h-2 rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary transition-all"
                        style={{ width: `${percentage}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Job Statistics</CardTitle>
            <CardDescription>Current job queue status</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="divide-y">
              <div className="flex items-center justify-between py-2.5 text-sm">
                <dt>Pending</dt>
                <dd className="text-lg font-semibold tabular-nums">{stats?.jobs.pending ?? 0}</dd>
              </div>
              <div className="flex items-center justify-between py-2.5 text-sm">
                <dt>Processing</dt>
                <dd className="text-lg font-semibold tabular-nums">
                  {stats?.jobs.processing ?? 0}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5 text-sm">
                <dt>Completed (24h)</dt>
                <dd className="text-lg font-semibold tabular-nums">
                  {stats?.jobs.completed_24h?.toLocaleString() ?? 0}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5 text-sm">
                <dt>Failed (24h)</dt>
                <dd className="text-lg font-semibold tabular-nums">
                  {stats?.jobs.failed_24h?.toLocaleString() ?? 0}
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      </div>

      {/* Quick Actions */}
      <Card>
        <CardHeader>
          <CardTitle>Quick Actions</CardTitle>
          <CardDescription>Common administrative tasks</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-3">
            <CreateOrganizationDialog onSuccess={loadStats} />
            <Button variant="outline" asChild>
              <a href="/admin/organizations">
                <Building2 className="h-4 w-4" />
                Manage Organizations
              </a>
            </Button>
            <Button variant="outline" asChild>
              <a href="/admin/plans">View Plan Limits</a>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
