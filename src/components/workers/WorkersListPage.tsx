import { useState } from 'react';
import { ProtectedPage } from '@/components/providers/ProtectedPage';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Fact } from '@/components/ui/panel';
import { Figure, Figures } from '@/components/ui/figures';
import { PageHeader } from '@/components/ui/page-header';
import { StatusBadge } from '@/components/ui/status-badge';
import { DangerConfirmDialog } from '@/components/ui/danger-confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { SlotPips } from '@/components/thread/SlotPips';
import { InlineError } from '@/components/ui/inline-error';
import { DataTableLoading } from '@/components/ui/data-table';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { RefreshFailed } from '@/components/ui/refresh-failed';
import { useQueryOutcome } from '@/lib/hooks/useQueryOutcome';
import { workersAPI, workerAddsCapacity } from '@/lib/api/workers';
import { useDashboard } from '@/lib/hooks/useDashboard';
import { DEREGISTER_EFFECT_WARNINGS, DEREGISTERED_TOAST } from './deregister-text';
import { queryKeys } from '@/lib/query-client';
import { formatNumber, formatRelativeTime } from '@/lib/utils/format';
import { RefreshCw, Trash2, Server } from 'lucide-react';
import { toast } from 'sonner';
import type { Worker, WorkerStatus } from '@/lib/types';

function WorkerStatusBadge({ status }: { status: WorkerStatus }) {
  const statusMap: Record<WorkerStatus, 'active' | 'inactive' | 'paused' | 'unhealthy'> = {
    active: 'active',
    idle: 'inactive',
    // Neutral: a worker that was shut down on purpose stays listed as offline for a week.
    offline: 'inactive',
    draining: 'paused',
    // Not `active`: a degraded worker is over capacity. The label stays "degraded".
    degraded: 'unhealthy',
  };
  return <StatusBadge status={statusMap[status] || 'inactive'} label={status} size="sm" />;
}

function WorkersListContent() {
  const queryClient = useQueryClient();
  const [deregisterDialogOpen, setDeregisterDialogOpen] = useState(false);
  const [workerToDeregister, setWorkerToDeregister] = useState<Worker | null>(null);

  const {
    data: list,
    isLoading: isPendingLoad,
    error,
    refetch,
    isFetching,
    errorUpdateCount,
  } = useQuery({
    queryKey: queryKeys.workers.list(),
    queryFn: ({ signal }) => workersAPI.list({ signal }),
    refetchInterval: 5000,
  });
  const workers = list?.workers;
  const { loadError, refreshError, isLoading } = useQueryOutcome({
    data: list,
    error,
    isLoading: isPendingLoad,
    errorUpdateCount,
  });

  const deregisterMutation = useMutation({
    mutationFn: (id: string) => workersAPI.deregister(id),
    onSuccess: () => {
      toast.success(DEREGISTERED_TOAST.title, { description: DEREGISTERED_TOAST.description });
      queryClient.invalidateQueries({ queryKey: queryKeys.workers.list() });
      setDeregisterDialogOpen(false);
      setWorkerToDeregister(null);
    },
    onError: (error) => {
      toast.error('Failed to deregister worker', {
        description: error instanceof Error ? error.message : 'An error occurred',
      });
    },
  });

  const handleOpenDeregisterDialog = (worker: Worker) => {
    setWorkerToDeregister(worker);
    setDeregisterDialogOpen(true);
  };

  const handleConfirmDeregister = () => {
    if (workerToDeregister) {
      deregisterMutation.mutate(workerToDeregister.id);
    }
  };

  const activeWorkers = workers?.filter((w) => w.status === 'active').length || 0;
  const idleWorkers = workers?.filter((w) => w.status === 'idle').length || 0;
  const degradedWorkers = workers?.filter((w) => w.status === 'degraded').length || 0;
  // In the total and in none of the other status cards, so it needs its own card or that
  // total does not add up.
  const drainingWorkers = workers?.filter((w) => w.status === 'draining').length || 0;
  const offlineWorkers = workers?.filter((w) => w.status === 'offline').length || 0;
  // Offline and draining workers take no jobs, so their slots are not capacity.
  const totalConcurrency =
    workers?.filter(workerAddsCapacity).reduce((acc, w) => acc + w.concurrency, 0) || 0;

  // A server that cannot page the list answers with the workers of the latest heartbeats only.
  // The overview counts all of them; the figures per status exist for the listed ones only.
  const cutOff = list !== undefined && !list.complete;
  const { data: overview } = useDashboard({ enabled: cutOff });
  const total = Math.max(overview?.workers?.total ?? 0, workers?.length ?? 0);
  const ofShown = (title: string) => (cutOff ? `${title} shown` : title);
  // Backend 0.1.135 counts them itself, the ones beyond the list too.
  const countedOffline = cutOff ? overview?.workers?.offline : undefined;

  return (
    <div className="stack-y-6">
      <PageHeader
        title="Workers"
        description="Monitor worker processes and their performance"
        actions={
          <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        }
      />

      <RefreshFailed error={refreshError} />

      {!isLoading && workers && (
        <Figures className="grid-cols-2 md:grid-cols-4 xl:grid-cols-7">
          <Figure label="Total Workers" value={cutOff && !overview ? `${total}+` : total} />
          <Figure label={ofShown('Active')} value={activeWorkers} />
          <Figure label={ofShown('Idle')} value={idleWorkers} />
          <Figure
            label={ofShown('Degraded')}
            value={degradedWorkers}
            tone={degradedWorkers > 0 ? 'warning' : 'default'}
          />
          <Figure label={ofShown('Draining')} value={drainingWorkers} />
          <Figure
            label={countedOffline === undefined ? ofShown('Offline') : 'Offline'}
            value={countedOffline ?? offlineWorkers}
          />
          <Figure
            label={cutOff ? 'Capacity shown' : 'Total Capacity'}
            value={totalConcurrency}
            className="col-span-2 md:col-span-1"
          />
        </Figures>
      )}

      {cutOff && (
        <p role="status" className="text-sm text-status-warning-foreground">
          Only the {formatNumber(workers?.length ?? 0)} workers with the latest heartbeat are shown
          {overview ? ` of ${formatNumber(total)}` : ''}. The figures per status count those.
        </p>
      )}

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <DataTableLoading rows={5} columns={6} />
          ) : loadError ? (
            <InlineError
              title="Failed to load workers"
              error={loadError}
              onRetry={() => refetch()}
              isRetrying={isFetching}
            />
          ) : !workers || workers.length === 0 ? (
            <EmptyState
              title="No workers registered"
              description="Workers will appear here once they connect to the system"
              icon={Server}
            />
          ) : (
            <div className="divide-y">
              {workers.map((worker) => (
                <div key={worker.id} className="px-5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                    <div className="min-w-0 flex-1 basis-72">
                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={`/workers/${worker.id}`}
                          className="font-semibold break-all hover:text-primary hover:underline"
                        >
                          {worker.hostname}
                        </a>
                        <WorkerStatusBadge status={worker.status} />
                        <span className="text-xs text-muted-foreground">
                          Last heartbeat {formatRelativeTime(worker.last_heartbeat)}
                        </span>
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
                        {/* The list carries one queue per worker; the details page has all. */}
                        <Fact label="Primary queue">
                          <span className="flex flex-wrap gap-1">
                            {worker.queues.slice(0, 3).map((queue) => (
                              <Badge key={queue} variant="outline" className="text-xs">
                                {queue}
                              </Badge>
                            ))}
                            {worker.queues.length > 3 && (
                              <Badge variant="secondary" className="text-xs">
                                +{worker.queues.length - 3}
                              </Badge>
                            )}
                          </span>
                        </Fact>
                        <Fact label="Concurrency">{worker.concurrency}</Fact>
                        <Fact label="Current Jobs">
                          <span className="inline-flex items-center gap-2">
                            {worker.current_jobs} / {worker.concurrency}
                            <SlotPips busy={worker.current_jobs} slots={worker.concurrency} />
                          </span>
                        </Fact>
                        {/* Counters exist from backend 0.1.122; an older backend sends none. */}
                        {worker.jobs_processed !== undefined && (
                          <Fact label="Processed" data-testid={`worker-processed-${worker.id}`}>
                            {formatNumber(worker.jobs_processed)}
                          </Fact>
                        )}
                        {worker.jobs_failed !== undefined && (
                          <Fact label="Failed" data-testid={`worker-failed-${worker.id}`}>
                            {formatNumber(worker.jobs_failed)}
                          </Fact>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <Button variant="outline" size="sm" asChild>
                        <a href={`/workers/${worker.id}`}>View Details</a>
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleOpenDeregisterDialog(worker)}
                        disabled={deregisterMutation.isPending}
                        aria-label={`Deregister ${worker.hostname}`}
                        className="text-muted-foreground hover:text-status-failed-text"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Deregister Confirmation Dialog */}
      <DangerConfirmDialog
        open={deregisterDialogOpen}
        onOpenChange={(open) => {
          setDeregisterDialogOpen(open);
          if (!open) setWorkerToDeregister(null);
        }}
        onConfirm={handleConfirmDeregister}
        title="Deregister Worker"
        description={
          workerToDeregister ? (
            <>
              Are you sure you want to deregister <strong>{workerToDeregister.hostname}</strong>?
            </>
          ) : (
            'Are you sure you want to deregister this worker?'
          )
        }
        confirmLabel="Deregister"
        isLoading={deregisterMutation.isPending}
        warnings={[
          ...(workerToDeregister?.current_jobs && workerToDeregister.current_jobs > 0
            ? [
                `Worker has ${workerToDeregister.current_jobs} job(s) currently processing`,
                'Jobs return to the queue when their lease expires, not right away',
              ]
            : []),
          ...DEREGISTER_EFFECT_WARNINGS,
        ]}
      />
    </div>
  );
}

export function WorkersListPage() {
  return (
    <ProtectedPage>
      <WorkersListContent />
    </ProtectedPage>
  );
}
