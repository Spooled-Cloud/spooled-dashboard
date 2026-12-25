import { ProtectedPage } from '@/components/providers/ProtectedPage';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Figure, Figures } from '@/components/ui/figures';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { useQuery, useMutation } from '@tanstack/react-query';
import { RefreshFailed } from '@/components/ui/refresh-failed';
import { useQueryOutcome } from '@/lib/hooks/useQueryOutcome';
import { isNotFoundAnswer } from '@/lib/query-errors';
import { workersAPI, workerSuccessRate } from '@/lib/api/workers';
import { queryKeys } from '@/lib/query-client';
import { formatNumber, formatPercentage, formatRelativeTime } from '@/lib/utils/format';
import { ArrowLeft, RefreshCw, Trash2, Circle, AlertCircle } from 'lucide-react';
import type { WorkerStatus } from '@/lib/types';
import { toast } from 'sonner';
import { DEREGISTER_CONFIRM_TEXT, DEREGISTERED_TOAST } from './deregister-text';

const statusColors: Record<WorkerStatus, { badge: string; dot: string }> = {
  active: { badge: 'text-status-completed-foreground', dot: 'text-status-completed' },
  idle: { badge: 'text-status-scheduled-foreground', dot: 'text-status-scheduled' },
  offline: { badge: 'text-status-offline-foreground', dot: 'text-status-offline' },
  draining: { badge: 'text-status-paused-foreground', dot: 'text-status-paused' },
  degraded: { badge: 'text-status-degraded-foreground', dot: 'text-status-degraded' },
};

function WorkerStatusBadge({ status }: { status: WorkerStatus }) {
  const config = statusColors[status] || statusColors.offline;
  return (
    <Badge variant="outline" className={config.badge}>
      <Circle className={`mr-1.5 h-2 w-2 ${config.dot} fill-current`} />
      {status.charAt(0).toUpperCase() + status.slice(1)}
    </Badge>
  );
}

interface WorkerDetailsContentProps {
  workerId: string;
}

function WorkerDetailsContent({ workerId }: WorkerDetailsContentProps) {
  const {
    data: worker,
    isLoading: isPendingLoad,
    error,
    refetch,
    errorUpdateCount,
  } = useQuery({
    queryKey: queryKeys.workers.detail(workerId),
    queryFn: ({ signal }) => workersAPI.get(workerId, { signal }),
    refetchInterval: (query) => (isNotFoundAnswer(query.state.error) ? false : 3000),
  });
  const { loadError, refreshError, isLoading } = useQueryOutcome({
    data: worker,
    error,
    isLoading: isPendingLoad,
    errorUpdateCount,
  });

  const deregisterMutation = useMutation({
    mutationFn: () => workersAPI.deregister(workerId),
    onSuccess: () => {
      toast.success(DEREGISTERED_TOAST.title, { description: DEREGISTERED_TOAST.description });
      window.location.href = '/workers';
    },
    onError: (error) => {
      toast.error('Failed to deregister worker', {
        description: error instanceof Error ? error.message : 'An error occurred',
      });
    },
  });

  const handleDeregister = () => {
    if (confirm(DEREGISTER_CONFIRM_TEXT)) {
      deregisterMutation.mutate();
    }
  };

  if (isLoading) {
    return (
      <div className="stack-y-6">
        <Skeleton className="h-20 w-full" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Skeleton className="h-96 w-full lg:col-span-2" />
          <Skeleton className="h-96 w-full" />
        </div>
      </div>
    );
  }

  if (loadError || !worker) {
    return (
      <Card>
        <CardContent className="p-8 text-center">
          <AlertCircle className="mx-auto mb-4 h-12 w-12 text-destructive" />
          <p className="text-lg font-medium text-destructive">Failed to load worker</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {loadError ? loadError.message : 'Worker not found'}
          </p>
          <Button variant="outline" onClick={() => window.history.back()} className="mt-4">
            <ArrowLeft className="h-4 w-4" />
            Go Back
          </Button>
        </CardContent>
      </Card>
    );
  }

  const utilization =
    worker.concurrency > 0 ? Math.min(100, (worker.current_jobs / worker.concurrency) * 100) : 0;
  // Counters exist from backend 0.1.122; an older backend sends none and nothing is shown.
  const hasCounters = worker.jobs_processed !== undefined || worker.jobs_failed !== undefined;
  const successRate = workerSuccessRate(worker);

  return (
    <div className="stack-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <Button variant="ghost" size="sm" onClick={() => window.history.back()}>
          <ArrowLeft className="h-4 w-4" />
          Back
        </Button>
        <div className="min-w-0 flex-1 basis-72">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight break-all">{worker.hostname}</h1>
            <WorkerStatusBadge status={worker.status} />
          </div>
          <p className="mt-1 font-mono text-sm break-all text-muted-foreground">{worker.id}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            <RefreshCw className="h-4 w-4" />
            Refresh
          </Button>
          <Button
            variant="danger"
            size="sm"
            onClick={handleDeregister}
            disabled={deregisterMutation.isPending}
          >
            <Trash2 className="h-4 w-4" />
            Deregister
          </Button>
        </div>
      </div>

      <RefreshFailed error={refreshError} />

      <Figures className="grid-cols-1">
        <Figure label="Current Load" value={`${worker.current_jobs} / ${worker.concurrency}`} />
      </Figures>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Worker Information</CardTitle>
            </CardHeader>
            <CardContent className="stack-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-sm text-muted-foreground">Worker ID</p>
                  <p className="mt-1 font-mono text-sm">{worker.id}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Hostname</p>
                  <p className="mt-1 text-sm font-medium">{worker.hostname}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Status</p>
                  <div className="mt-1">
                    <WorkerStatusBadge status={worker.status} />
                  </div>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Concurrency</p>
                  <p className="mt-1 text-sm font-medium">{worker.concurrency}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Started At</p>
                  <p className="mt-1 text-sm font-medium">
                    {worker.started_at ? formatRelativeTime(worker.started_at) : '—'}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Last Heartbeat</p>
                  <p className="mt-1 text-sm font-medium">
                    {formatRelativeTime(worker.last_heartbeat)}
                  </p>
                </div>
              </div>

              <div>
                <p className="mb-2 text-sm text-muted-foreground">Queues</p>
                <div className="flex flex-wrap gap-2">
                  {worker.queues.map((queue) => (
                    <a key={queue} href={`/queues/${queue}`}>
                      <Badge variant="outline" className="cursor-pointer hover:bg-muted">
                        {queue}
                      </Badge>
                    </a>
                  ))}
                </div>
              </div>

              {worker.metadata && Object.keys(worker.metadata).length > 0 && (
                <div>
                  <p className="mb-2 text-sm text-muted-foreground">Metadata</p>
                  <div className="rounded-md p-3">
                    {Object.entries(worker.metadata).map(([key, value]) => (
                      <div key={key} className="flex justify-between gap-4 py-1">
                        <span className="text-xs text-muted-foreground">{key}</span>
                        <span className="font-mono text-xs break-all">
                          {typeof value === 'string' ? value : JSON.stringify(value)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="stack-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Performance</CardTitle>
            </CardHeader>
            <CardContent className="stack-y-4">
              <div>
                <div className="mb-2 flex justify-between">
                  <span className="text-sm text-muted-foreground">Utilization</span>
                  <span className="text-sm font-medium">{utilization.toFixed(0)}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-primary transition-all"
                    style={{
                      width: `${utilization}%`,
                    }}
                  />
                </div>
              </div>
              {hasCounters && (
                <div className="stack-y-2 border-t pt-4" data-testid="worker-counters">
                  {worker.jobs_processed !== undefined && (
                    <div className="flex justify-between">
                      <span className="text-sm text-muted-foreground">Jobs processed</span>
                      <span className="text-sm font-medium">
                        {formatNumber(worker.jobs_processed)}
                      </span>
                    </div>
                  )}
                  {worker.jobs_failed !== undefined && (
                    <div className="flex justify-between">
                      <span className="text-sm text-muted-foreground">Jobs failed</span>
                      <span className="text-sm font-medium">
                        {formatNumber(worker.jobs_failed)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-sm text-muted-foreground">Success rate</span>
                    <span className="text-sm font-medium">
                      {successRate === undefined ? '—' : formatPercentage(successRate)}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Counted while this worker holds a job lease: each completion, and each retry or
                    dead-letter it reports. Jobs released after a lease expiry are not counted.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-status-failed-text">Danger Zone</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="mb-3 text-sm text-muted-foreground">
                Deregistering marks the worker offline. It does not stop the worker process: if that
                is still running, its next heartbeat brings it back online.
              </p>
              <Button
                variant="danger"
                className="w-full"
                onClick={handleDeregister}
                disabled={deregisterMutation.isPending}
              >
                <Trash2 className="h-4 w-4" />
                Deregister Worker
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

export function WorkerDetailsPage({ workerId }: { workerId: string }) {
  return (
    <ProtectedPage>
      <WorkerDetailsContent workerId={workerId} />
    </ProtectedPage>
  );
}
