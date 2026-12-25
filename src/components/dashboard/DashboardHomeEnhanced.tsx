/**
 * Dashboard Home — Operational Command Center
 *
 * Incident-oriented layout: abnormal signals (paused queues, backlog
 * concentration, unhealthy workers, DLQ, elevated failure rate) surface
 * first. Everything else is organized as flat, ruled bands rather than a
 * grid of equal-weight KPI cards, with explicit time windows/units so
 * "right now" is never confused with a windowed total.
 */

import React, { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { EmptyState } from '@/components/ui/empty-state';
import { useDashboard } from '@/lib/hooks/useDashboard';
import { formatNumber, formatRelativeTime, formatDuration } from '@/lib/utils/format';
import { cn } from '@/lib/utils/cn';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { RefreshFailed } from '@/components/ui/refresh-failed';
import { InlineError } from '@/components/ui/inline-error';
import { useQueryOutcome } from '@/lib/hooks/useQueryOutcome';
import { queuesAPI } from '@/lib/api/queues';
import { jobsAPI, DLQ_PURGE_MAX_LIMIT, DLQ_RETRY_MAX_LIMIT } from '@/lib/api/jobs';
import { workersAPI } from '@/lib/api/workers';
import {
  homeWorkerHealth,
  liveLanes,
  mergeHomeQueues,
  overviewTime,
  OVERVIEW_QUEUE_LIMIT,
  queueBacklog,
  scheduledCountFromOverview,
  scheduledCountFromStats,
  uncountedBacklog,
  visibleHomeQueues,
  type HomeQueueRow,
  type HomeWorkerHealth,
} from '@/lib/dashboard/operations';
import { describeDlqRetry } from '@/lib/dashboard/dlq-retry';
import { DangerConfirmDialog } from '@/components/ui/danger-confirm-dialog';
import { queryKeys } from '@/lib/query-client';
import { useAuthStore } from '@/stores/auth';
import { isQueueScopedKey } from '@/lib/utils/key-scope';
import { toast } from 'sonner';
import {
  Key,
  Layers,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Plus,
  Play,
  Pause,
  RefreshCw,
  Trash2,
  RotateCcw,
  ChevronRight,
  ExternalLink,
  Skull,
  Database,
} from 'lucide-react';
import { Figure, Figures } from '@/components/ui/figures';
import { Panel } from '@/components/ui/panel';
import { StatusDistributionChart } from './charts/StatusDistributionChart';
import { TrendsSection } from './TrendsSection';
import { UsageWidget } from '@/components/usage/UsageWidget';
import { CreateJobDialog } from '@/components/jobs/CreateJobDialog';
import { LiveLine } from '@/components/thread/LiveLine';
import { CreateApiKeyDialog } from '@/components/settings/CreateApiKeyDialog';
import { CreateQueueDialog } from '@/components/queues/CreateQueueDialog';
import type { Job, DashboardData } from '@/lib/types';

/** Re-render periodically so relative "last updated" text stays fresh. */
function useTick(intervalMs: number) {
  const [, setTick] = React.useState(0);
  React.useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
}

// ============================================================================
// Incident signals — computed from live backend fields only
// ============================================================================

type SignalSeverity = 'critical' | 'warning';

interface Signal {
  id: string;
  severity: SignalSeverity;
  message: string;
  href?: string;
}

function isUp(status: string | undefined): boolean {
  return status === undefined || ['ok', 'healthy'].includes(status.toLowerCase());
}

function computeSignals(
  data: DashboardData | undefined,
  queues: HomeQueueRow[],
  workers: HomeWorkerHealth
): Signal[] {
  if (!data) return [];
  const signals: Signal[] = [];

  if (!isUp(data.system?.database_status)) {
    signals.push({
      id: 'database',
      severity: 'critical',
      message: `Spooled reports its database as ${data.system.database_status}`,
    });
  }
  if (!isUp(data.system?.cache_status)) {
    signals.push({
      id: 'cache',
      severity: 'warning',
      message: `Spooled reports its cache as ${data.system.cache_status}; live updates may be late`,
    });
  }

  const deadletter = data.jobs?.deadletter ?? 0;
  if (deadletter > 0) {
    signals.push({
      id: 'dlq',
      severity: 'critical',
      message: `${formatNumber(deadletter)} job${deadletter === 1 ? '' : 's'} stuck in the dead-letter queue`,
      href: '/jobs/dlq',
    });
  }

  // Scheduled jobs (delayed jobs, retries waiting for their backoff) are
  // normal work, not an incident: they are a neutral stat in "Current state".

  if (workers.unhealthy > 0) {
    signals.push({
      id: 'workers',
      severity: 'critical',
      message: `${workers.unhealthy} worker${workers.unhealthy === 1 ? '' : 's'} unhealthy`,
      href: '/workers',
    });
  }

  const totalPending = data.jobs?.pending ?? 0;

  // Offline alone is no incident: a worker that was shut down on purpose is listed as offline
  // for a week. It is one when nobody is left to take the jobs that wait.
  if (workers.online === 0 && (workers.offline ?? 0) > 0 && totalPending > 0) {
    signals.push({
      id: 'no-workers',
      severity: 'warning',
      message: `No worker is online and ${formatNumber(totalPending)} job${totalPending === 1 ? ' is' : 's are'} pending`,
      href: '/workers',
    });
  }

  const pausedQueues = queues.filter((q) => q.paused);
  if (pausedQueues.length > 0) {
    const names = pausedQueues
      .slice(0, 3)
      .map((q) => q.name)
      .join(', ');
    signals.push({
      id: 'paused-queues',
      severity: 'warning',
      message: `${pausedQueues.length} queue${pausedQueues.length === 1 ? '' : 's'} paused (${names}${pausedQueues.length > 3 ? '…' : ''})`,
      href: '/queues',
    });
  }

  const completed24h = data.jobs?.completed_24h ?? 0;
  const failed24h = data.jobs?.failed_24h ?? 0;
  const totalProcessed24h = completed24h + failed24h;
  const failureRate = totalProcessed24h > 0 ? (failed24h / totalProcessed24h) * 100 : 0;
  if (totalProcessed24h >= 10 && failureRate >= 5) {
    signals.push({
      id: 'failure-rate',
      severity: failureRate >= 15 ? 'critical' : 'warning',
      message: `${failureRate.toFixed(1)}% failure rate over 24h (${formatNumber(failed24h)} of ${formatNumber(totalProcessed24h)})`,
      href: '/jobs?status=deadletter',
    });
  }

  const busiestQueue = [...queues].sort((a, b) => queueBacklog(b) - queueBacklog(a))[0];
  const busiestPending = busiestQueue?.pending ?? 0;
  const uncounted = uncountedBacklog(data.jobs, data.queues)?.pending ?? 0;
  if (totalPending >= 20 && busiestPending / totalPending >= 0.6) {
    signals.push({
      id: 'backlog',
      severity: 'warning',
      message: `Backlog concentrated in "${busiestQueue.name}" (${formatNumber(busiestPending)} pending)`,
      href: `/jobs?queue=${busiestQueue.name}&status=pending`,
    });
    // Before backend 0.1.135 the listed queues were not the busiest ones, so a full queue
    // could be among the others. That version is the first that counts offline workers.
  } else if (
    data.workers?.offline === undefined &&
    totalPending >= 20 &&
    uncounted / totalPending >= 0.6
  ) {
    signals.push({
      id: 'backlog',
      severity: 'warning',
      message: `Other queues hold ${formatNumber(uncounted)} of ${formatNumber(totalPending)} pending jobs`,
      href: '/jobs?status=pending',
    });
  }

  return signals;
}

function IncidentBand({
  signals,
  isLoading,
  unchecked,
}: {
  signals: Signal[];
  isLoading: boolean;
  /** What could not be loaded, so that its absence among the signals means nothing. */
  unchecked: string[];
}) {
  if (isLoading) {
    return <Skeleton className="h-12 w-full" />;
  }

  if (signals.length === 0 && unchecked.length > 0) {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-status-warning/40 bg-amber-50 px-5 py-3 text-sm">
        <AlertTriangle className="h-4 w-4 shrink-0 text-status-warning" />
        <span className="font-medium text-status-warning-foreground">
          Could not check {unchecked.join(' and ')}
        </span>
        <span className="text-muted-foreground">— no other incidents detected</span>
      </div>
    );
  }

  if (signals.length === 0) {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card px-5 py-3 text-sm shadow-xs">
        <CheckCircle2 className="h-4 w-4 shrink-0 text-status-completed" />
        <span className="font-medium text-status-completed-foreground">All systems normal</span>
        <span className="text-muted-foreground">— no active incidents detected</span>
      </div>
    );
  }

  const critical = signals.some((signal) => signal.severity === 'critical');
  const listed = signals.filter((signal) => signal.id !== 'dlq');

  return (
    <div
      className={cn(
        'divide-y overflow-hidden rounded-lg border',
        critical
          ? 'divide-status-failed/20 border-status-failed/30 bg-red-50'
          : 'divide-status-warning/30 border-status-warning/40 bg-amber-50'
      )}
      role="alert"
    >
      {/* The dead-letter queue is a line with its own buttons. */}
      {listed.length < signals.length && <DeadLetterActionBar />}
      {listed.map((signal) => (
        <a
          key={signal.id}
          href={signal.href}
          className={cn(
            'flex items-center justify-between gap-3 px-5 py-3 text-sm',
            signal.href && 'hover:underline'
          )}
        >
          <span className="flex min-w-0 items-center gap-2">
            <AlertTriangle
              className={cn(
                'h-4 w-4 shrink-0',
                signal.severity === 'critical' ? 'text-status-failed' : 'text-status-warning'
              )}
            />
            <span
              className={cn(
                'font-medium',
                signal.severity === 'critical'
                  ? 'text-status-failed-text'
                  : 'text-status-warning-foreground'
              )}
            >
              {signal.message}
            </span>
          </span>
          {signal.href && <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />}
        </a>
      ))}
    </div>
  );
}

// ============================================================================
// Dead-letter queue action bar
// ============================================================================

export function DeadLetterActionBar() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useDashboard();
  const deadletterCount = data?.jobs?.deadletter ?? 0;
  // Retry all and Purge name no queue, which the backend refuses (403) to a queue-scoped key.
  // Such a key retries and purges per queue on the DLQ page.
  const queueScoped = isQueueScopedKey(useAuthStore((s) => s.user?.queues));

  // The counts the user confirmed in the dialogs: each request is capped to its count, so
  // jobs that dead-letter while a dialog is open are not retried or purged unseen.
  const [showRetryDialog, setShowRetryDialog] = React.useState(false);
  const [retryCount, setRetryCount] = React.useState(0);
  const [showPurgeDialog, setShowPurgeDialog] = React.useState(false);
  const [purgeCount, setPurgeCount] = React.useState(0);

  const retryMutation = useMutation({
    mutationFn: (limit: number) => jobsAPI.retryDeadLetter({ limit }),
    onSuccess: (response, requested) => {
      const message = describeDlqRetry(requested, response);
      const show = message.complete ? toast.success : toast.warning;
      show(message.title, { description: message.description });
      setShowRetryDialog(false);
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.overview() });
      queryClient.invalidateQueries({ queryKey: queryKeys.jobs.all });
    },
    onError: (error) => {
      toast.error('Failed to retry DLQ jobs', {
        description: error instanceof Error ? error.message : 'Unknown error',
      });
    },
  });

  const purgeMutation = useMutation({
    mutationFn: (limit: number) => jobsAPI.purgeDeadLetter({ limit, confirm: true }),
    onSuccess: (response) => {
      toast.success('DLQ purged', {
        description: `${response.purged_count} job(s) deleted`,
      });
      setShowPurgeDialog(false);
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.overview() });
      queryClient.invalidateQueries({ queryKey: queryKeys.jobs.all });
    },
    onError: (error) => {
      toast.error('Failed to purge DLQ', {
        description: error instanceof Error ? error.message : 'Unknown error',
      });
    },
  });

  const handleRetryAll = () => {
    // The backend retries at most DLQ_RETRY_MAX_LIMIT jobs per request
    setRetryCount(Math.min(deadletterCount, DLQ_RETRY_MAX_LIMIT));
    setShowRetryDialog(true);
  };

  const handlePurge = () => {
    setPurgeCount(Math.min(deadletterCount, DLQ_PURGE_MAX_LIMIT));
    setShowPurgeDialog(true);
  };

  if (isLoading) {
    return <Skeleton className="h-12 w-full" />;
  }

  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-3 px-5 py-2.5')}>
      <div className="flex items-center gap-2 text-sm">
        <Skull
          className={cn(
            'h-4 w-4 shrink-0',
            deadletterCount > 0 ? 'text-status-failed' : 'text-muted-foreground'
          )}
        />
        <span
          className={cn(
            'font-medium',
            deadletterCount > 0 ? 'text-status-failed-text' : 'text-muted-foreground'
          )}
        >
          <span className="tabular-nums">{formatNumber(deadletterCount)}</span> job
          {deadletterCount === 1 ? '' : 's'} in the dead-letter queue
        </span>
        <a
          href="/jobs/dlq"
          className="flex items-center text-xs text-muted-foreground hover:text-primary"
        >
          View <ChevronRight className="ml-0.5 h-3 w-3" />
        </a>
      </div>
      {deadletterCount > 0 && !queueScoped && (
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleRetryAll}
            disabled={retryMutation.isPending}
          >
            <RotateCcw className="mr-2 h-3.5 w-3.5" />
            Retry all
          </Button>
          <Button
            variant="danger"
            size="sm"
            onClick={handlePurge}
            disabled={purgeMutation.isPending}
          >
            <Trash2 className="mr-2 h-3.5 w-3.5" />
            Purge
          </Button>
        </div>
      )}

      <DangerConfirmDialog
        open={showRetryDialog}
        onOpenChange={setShowRetryDialog}
        onConfirm={() => retryMutation.mutate(retryCount)}
        title="Retry Dead-Letter Jobs"
        description={`This will move ${retryCount} job(s) back to their queues for another retry attempt.`}
        confirmLabel="Retry"
        isLoading={retryMutation.isPending}
        warnings={
          deadletterCount > DLQ_RETRY_MAX_LIMIT
            ? [
                `Only ${DLQ_RETRY_MAX_LIMIT} of ${deadletterCount} can be retried per request; repeat to retry the rest`,
              ]
            : undefined
        }
      />

      <DangerConfirmDialog
        open={showPurgeDialog}
        onOpenChange={setShowPurgeDialog}
        onConfirm={() => purgeMutation.mutate(purgeCount)}
        title="Purge Dead-Letter Queue"
        description="Permanently delete the jobs in the dead-letter queue?"
        confirmText="PURGE"
        confirmLabel="Purge"
        isLoading={purgeMutation.isPending}
        warnings={[
          'This action cannot be undone',
          `${purgeCount} job(s) will be permanently deleted`,
          ...(deadletterCount > DLQ_PURGE_MAX_LIMIT
            ? [`Only ${DLQ_PURGE_MAX_LIMIT} of ${deadletterCount} can be purged per request`]
            : []),
          'Job data and history will be lost forever',
        ]}
      />
    </div>
  );
}

// ============================================================================
// Queues panel — flat table, sorted by backlog, with pause/resume controls
// ============================================================================

/** A dash stands for a queue the overview did not count. */
function QueueCounts({
  pending,
  processing,
}: {
  pending: number | null;
  processing: number | null;
}) {
  return (
    <div className="flex shrink-0 gap-3 text-xs text-muted-foreground tabular-nums">
      <span className="sm:min-w-18 sm:text-right">
        <span className="font-medium text-status-pending-foreground">
          {pending === null ? '—' : formatNumber(pending)}
        </span>{' '}
        pending
      </span>
      <span className="sm:min-w-22 sm:text-right">
        <span className="font-medium text-status-processing-text">
          {processing === null ? '—' : formatNumber(processing)}
        </span>{' '}
        processing
      </span>
    </div>
  );
}

/** How much waits and runs in a queue, next to the fullest one. */
function BacklogBar({ queue, most }: { queue: HomeQueueRow; most: number }) {
  const width = (value: number | null) => `${most > 0 ? ((value ?? 0) / most) * 100 : 0}%`;
  return (
    <div
      className="hidden h-2 flex-1 overflow-hidden rounded-full bg-muted sm:flex"
      aria-hidden="true"
    >
      <div className="bg-status-processing" style={{ width: width(queue.processing) }} />
      <div className="bg-status-pending" style={{ width: width(queue.pending) }} />
    </div>
  );
}

export function QueuesPanel() {
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const { data, isLoading } = useDashboard();
  const { data: configuredQueues, isFetched: queuesFetched } = useQuery({
    queryKey: queryKeys.queues.list(),
    queryFn: ({ signal }) => queuesAPI.list({ signal }),
    refetchInterval: 30000,
  });

  const pauseMutation = useMutation({
    mutationFn: ({ name, reason }: { name: string; reason?: string }) =>
      queuesAPI.pause(name, reason),
    onSuccess: (_, { name }) => {
      toast.success('Queue paused', { description: name });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.overview() });
      queryClient.invalidateQueries({ queryKey: queryKeys.queues.all });
    },
    onError: (error) => {
      toast.error('Failed to pause queue', {
        description: error instanceof Error ? error.message : 'Unknown error',
      });
    },
  });

  const resumeMutation = useMutation({
    mutationFn: (name: string) => queuesAPI.resume(name),
    onSuccess: (_, name) => {
      toast.success('Queue resumed', { description: name });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.overview() });
      queryClient.invalidateQueries({ queryKey: queryKeys.queues.all });
    },
    onError: (error) => {
      toast.error('Failed to resume queue', {
        description: error instanceof Error ? error.message : 'Unknown error',
      });
    },
  });

  // Overview queues come from job rows. A configured queue with none left
  // is only on GET /queues; keep it, including when it is paused.
  const queues = mergeHomeQueues(data?.queues, configuredQueues?.queues);
  const topQueues = visibleHomeQueues(queues);
  const uncounted = uncountedBacklog(data?.jobs, data?.queues);
  // The jobs in queues without a count take their place in the order like a queue would.
  const uncountedAt = uncounted
    ? topQueues.findIndex((queue) => queueBacklog(queue) < queueBacklog(uncounted))
    : -1;
  const uncountedRow = uncounted && (
    <div className="flex items-center justify-between gap-3 px-5 py-2.5" key="uncounted-queues">
      <div className="min-w-0">
        <a href="/queues" className="font-medium hover:text-primary hover:underline">
          Other queues
        </a>
        <p className="text-xs text-muted-foreground">
          Together; the overview counts {OVERVIEW_QUEUE_LIMIT} queues one by one
        </p>
      </div>
      <QueueCounts pending={uncounted.pending} processing={uncounted.processing} />
    </div>
  );
  const most = Math.max(0, ...topQueues.map(queueBacklog));
  const queuesPending = isLoading || (!queuesFetched && topQueues.length === 0);

  return (
    <Panel title="Queues by backlog" href="/queues">
      {/* Outside the empty state, which goes away when the first queue arrives. */}
      <CreateQueueDialog trigger={null} open={createOpen} onOpenChange={setCreateOpen} />
      {queuesPending ? (
        <div className="stack-y-2 p-4">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : topQueues.length === 0 ? (
        <EmptyState
          title="No queues configured"
          icon={Layers}
          compact
          action={
            <Button variant="outline" size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              Create first queue
            </Button>
          }
        />
      ) : (
        <div className="divide-y divide-border">
          {topQueues.map((queue, index) => (
            <React.Fragment key={queue.name}>
              {index === uncountedAt && uncountedRow}
              <div className="grid grid-cols-[1fr_auto] items-center gap-x-4 px-5 py-2 sm:flex">
                <div className="flex min-w-0 items-center gap-2 sm:w-44 sm:shrink-0">
                  <a
                    href={`/queues/${queue.name}`}
                    className="truncate text-sm font-medium hover:text-primary hover:underline"
                  >
                    {queue.name}
                  </a>
                  {queue.paused && (
                    <Badge variant="outline" className="shrink-0 text-status-warning-foreground">
                      Paused
                    </Badge>
                  )}
                </div>
                <BacklogBar queue={queue} most={most} />
                <div className="col-start-1 row-start-2 sm:row-start-auto">
                  <QueueCounts pending={queue.pending} processing={queue.processing} />
                </div>
                <div className="col-start-2 row-span-2 row-start-1 flex shrink-0 items-center">
                  <div className="flex gap-1">
                    <TooltipProvider>
                      {queue.paused ? (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              onClick={() => resumeMutation.mutate(queue.name)}
                              aria-label={`Resume queue ${queue.name}`}
                              disabled={resumeMutation.isPending}
                            >
                              <Play className="h-4 w-4 text-status-completed" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>Resume queue</TooltipContent>
                        </Tooltip>
                      ) : (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              onClick={() => pauseMutation.mutate({ name: queue.name })}
                              aria-label={`Pause queue ${queue.name}`}
                              disabled={pauseMutation.isPending}
                            >
                              <Pause className="h-4 w-4 text-muted-foreground" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>Pause queue</TooltipContent>
                        </Tooltip>
                      )}
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-8 w-8" asChild>
                            <a
                              href={`/jobs?queue=${queue.name}`}
                              aria-label={`View jobs of ${queue.name}`}
                            >
                              <ExternalLink className="h-4 w-4 text-muted-foreground" />
                            </a>
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>View jobs</TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </div>
                </div>
              </div>
            </React.Fragment>
          ))}
          {uncountedAt === -1 && uncountedRow}
        </div>
      )}
    </Panel>
  );
}

// ============================================================================
// Recent failures panel
// ============================================================================

function failedWhen(job: Job): string {
  return job.failed_at
    ? `failed ${formatRelativeTime(job.failed_at)}`
    : `created ${formatRelativeTime(job.created_at)}`;
}

function RecentFailuresPanel() {
  const {
    data: failedJobs,
    isLoading,
    error,
    refetch,
    isFetching,
  } = useQuery({
    // `failed` is never set on a job: a job that runs out of retries is dead-lettered.
    queryKey: queryKeys.jobs.list({ status: 'deadletter', per_page: 5 }),
    queryFn: ({ signal }) =>
      jobsAPI.list(
        {
          status: 'deadletter',
          per_page: 5,
          // The newest failures, not the newest jobs: a job can fail for good days after its creation.
          sort_by: 'updated_at',
          sort_order: 'desc',
        },
        { signal }
      ),
    refetchInterval: 30000,
  });

  const queryClient = useQueryClient();

  const retryMutation = useMutation({
    mutationFn: (jobId: string) => jobsAPI.retry(jobId),
    onSuccess: (job) => {
      toast.success('Job retried', { description: `Job ${job.id.slice(0, 8)}... requeued` });
      queryClient.invalidateQueries({ queryKey: queryKeys.jobs.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.overview() });
    },
    onError: (error) => {
      toast.error('Failed to retry job', {
        description: error instanceof Error ? error.message : 'Unknown error',
      });
    },
  });

  const jobs = failedJobs?.data || [];

  return (
    <Panel title="Recent failures" href="/jobs?status=deadletter">
      {isLoading ? (
        <div className="stack-y-2 p-4">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : !failedJobs ? (
        <InlineError
          compact
          title="Could not load recent failures"
          error={error}
          onRetry={() => refetch()}
          isRetrying={isFetching}
        />
      ) : jobs.length === 0 ? (
        <EmptyState title="No recent failures" icon={CheckCircle2} compact />
      ) : (
        <div className="divide-y divide-border">
          {jobs.map((job: Job) => (
            <div key={job.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
              <div className="min-w-0 flex-1">
                {/* What went wrong comes first; which job it was follows. */}
                <a
                  href={`/jobs/${job.id}`}
                  className="block truncate text-sm font-medium hover:underline"
                >
                  {job.error?.message || 'Failed without a message'}
                </a>
                <p className="truncate text-xs text-muted-foreground">
                  {[job.queue, job.job_type].filter(Boolean).join(' · ')} ·{' '}
                  <span className="font-mono">{job.id.slice(0, 8)}</span>
                  <span className="sm:hidden"> · {failedWhen(job)}</span>
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="hidden text-xs whitespace-nowrap text-muted-foreground sm:inline">
                  {failedWhen(job)}
                </span>
                {job.status === 'deadletter' && (
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          onClick={() => retryMutation.mutate(job.id)}
                          aria-label={`Retry job ${job.id.slice(0, 8)}`}
                          disabled={retryMutation.isPending}
                        >
                          <RefreshCw className="h-4 w-4" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Retry job</TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

// ============================================================================
// Loading skeleton for the whole page
// ============================================================================

function DashboardSkeleton() {
  return (
    <div className="stack-y-6">
      <div className="flex items-center justify-between">
        <div className="stack-y-2">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-4 w-64" />
        </div>
        <Skeleton className="h-8 w-24" />
      </div>
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-12 w-full" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

/** The second number of an activity figure: the same count for the last hour. */
function WithLastHour({ value, failed = false }: { value: number | undefined; failed?: boolean }) {
  if (value === undefined) return <>last 24 h</>;
  return (
    <>
      last 24 h ·{' '}
      <span className={cn('tabular-nums', failed && value > 0 && 'text-status-failed-text')}>
        {formatNumber(value)}
      </span>{' '}
      in the last hour
    </>
  );
}

// ============================================================================
// Main
// ============================================================================

export function DashboardHomeEnhanced() {
  const {
    data,
    isLoading: isPendingLoad,
    isFetching,
    error,
    refetch,
    dataUpdatedAt,
    errorUpdateCount,
  } = useDashboard();
  const { loadError, refreshError, isLoading } = useQueryOutcome({
    data,
    error,
    isLoading: isPendingLoad,
    errorUpdateCount,
  });
  useTick(15000);
  const workersQuery = useQuery({
    queryKey: queryKeys.workers.list(),
    queryFn: ({ signal }) => workersAPI.list({ signal }),
    refetchInterval: 30000,
  });
  const queuesQuery = useQuery({
    queryKey: queryKeys.queues.list(),
    queryFn: ({ signal }) => queuesAPI.list({ signal }),
    refetchInterval: 30000,
  });
  const scheduledFromOverview = scheduledCountFromOverview(data?.jobs);
  const statsQuery = useQuery({
    queryKey: queryKeys.jobs.stats(),
    queryFn: ({ signal }) => jobsAPI.getStatistics(undefined, { signal }),
    // The overview already counted scheduled jobs. Don't replace that with stats.
    enabled: Boolean(data) && scheduledFromOverview === undefined,
    refetchInterval: 30000,
  });

  if (loadError) {
    return (
      <div className="flex h-[400px] items-center justify-center">
        <Card className="max-w-md">
          <CardContent className="p-6 text-center">
            <AlertCircle className="mx-auto mb-4 h-12 w-12 text-destructive" />
            <h3 className="mb-2 text-lg font-semibold">Failed to load dashboard</h3>
            <p className="mb-4 text-sm text-muted-foreground">{loadError.message}</p>
            <Button onClick={() => refetch()}>Retry</Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (isLoading) {
    return <DashboardSkeleton />;
  }

  const jobs = data?.jobs;
  const recentActivity = data?.recent_activity;
  const system = data?.system;
  const scheduledCount =
    scheduledFromOverview ??
    (statsQuery.isSuccess ? scheduledCountFromStats(statsQuery.data) : undefined);
  const queues = mergeHomeQueues(data?.queues, queuesQuery.data?.queues);
  const workers = homeWorkerHealth(data?.workers, workersQuery.data, overviewTime(system));
  const workersReady = workersQuery.isFetched;
  const queuesReady = queuesQuery.isFetched;
  const pausedCount = queues.filter((q) => q.paused).length;
  // Hold the all-clear band until scheduled, queue config and the worker list
  // have answered. Otherwise a 0.1.127 overview flashes "all systems normal"
  // in the gap before those fallbacks return.
  const supplementsPending =
    !workersReady || !queuesReady || (scheduledFromOverview === undefined && !statsQuery.isFetched);
  const signals = computeSignals(data, queues, workers);
  const unchecked = [
    ...(workersQuery.isFetched && !workersQuery.data ? ['the workers'] : []),
    ...(queuesQuery.isFetched && !queuesQuery.data ? ['the queues'] : []),
  ];

  const freshnessLabel = dataUpdatedAt ? formatRelativeTime(new Date(dataUpdatedAt)) : 'never';

  return (
    <div className="stack-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Operations</h1>
          <p className="text-sm text-muted-foreground">
            Snapshot updated <span className="tabular-nums">{freshnessLabel}</span>
            {isFetching && ' · refreshing…'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={cn('h-4 w-4', isFetching && 'animate-spin')} />
            Refresh
          </Button>
          <CreateApiKeyDialog
            trigger={
              <Button variant="outline">
                <Key className="h-4 w-4" />
                Create API Key
              </Button>
            }
          />
          <CreateJobDialog
            trigger={
              <Button>
                <Plus className="h-4 w-4" />
                Create Job
              </Button>
            }
          />
        </div>
      </div>

      <RefreshFailed error={refreshError} />

      {/* Incident detection — highest priority, first thing an operator sees */}
      <IncidentBand signals={signals} isLoading={supplementsPending} unchecked={unchecked} />

      {jobs && queuesReady && (
        <LiveLine
          queues={liveLanes(queues, jobs)}
          processing={jobs.processing}
          completed24h={jobs.completed_24h}
          deadletter={jobs.deadletter}
          workers={workersReady ? workers.online : undefined}
        />
      )}

      {/* What is true now, then what happened: each number names its window. */}
      <Figures title="Current state" className="grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
        <Figure
          label="Pending"
          value={jobs ? formatNumber(jobs.pending) : '—'}
          href="/jobs?status=pending"
        />
        <Figure
          label="Scheduled"
          value={scheduledCount !== undefined ? formatNumber(scheduledCount) : '—'}
          href="/jobs?status=scheduled"
        />
        <Figure
          label="Processing"
          value={jobs ? formatNumber(jobs.processing) : '—'}
          href="/jobs?status=processing"
        />
        <Figure
          label="Workers healthy"
          value={
            workersReady
              ? `${formatNumber(workers.healthy)} / ${formatNumber(workers.online)}`
              : '—'
          }
          caption={
            !workersReady || workers.offline === 0
              ? undefined
              : workers.offline === null
                ? 'offline ones included'
                : `${formatNumber(workers.offline)} offline`
          }
          tone={workersReady && workers.unhealthy > 0 ? 'warning' : 'default'}
          href="/workers"
        />
        <Figure
          label="Queues paused"
          value={
            // A list that was cut off is not the number of queues.
            queuesQuery.data
              ? `${pausedCount} / ${queues.length}${queuesQuery.data.complete ? '' : '+'}`
              : '—'
          }
          tone={pausedCount > 0 ? 'warning' : 'default'}
          href="/queues"
        />
        <Figure
          label="Dead-letter"
          value={jobs ? formatNumber(jobs.deadletter) : '—'}
          tone={jobs && jobs.deadletter > 0 ? 'failed' : 'default'}
          href="/jobs/dlq"
        />
      </Figures>

      <Figures title="Activity" className="grid-cols-2 lg:grid-cols-5">
        <Figure
          label="Created"
          value={recentActivity ? formatNumber(recentActivity.jobs_created_1h) : '—'}
          caption="last hour"
          href="/jobs"
        />
        <Figure
          label="Completed"
          value={jobs ? formatNumber(jobs.completed_24h) : '—'}
          caption={<WithLastHour value={recentActivity?.jobs_completed_1h} />}
          href="/jobs?status=completed"
        />
        <Figure
          label="Failed"
          value={jobs ? formatNumber(jobs.failed_24h) : '—'}
          caption={<WithLastHour value={recentActivity?.jobs_failed_1h} failed />}
          tone={jobs && jobs.failed_24h > 0 ? 'failed' : 'default'}
          href="/jobs?status=deadletter"
        />
        <Figure
          label="Avg wait"
          value={jobs?.avg_wait_time_ms != null ? formatDuration(jobs.avg_wait_time_ms) : '—'}
          caption="before a worker takes it"
        />
        <Figure
          label="Avg processing"
          value={
            jobs?.avg_processing_time_ms != null ? formatDuration(jobs.avg_processing_time_ms) : '—'
          }
          caption="in the worker"
          className="col-span-2 lg:col-span-1"
        />
      </Figures>

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-3">
        <div className="stack-y-6 min-w-0 xl:col-span-2">
          <QueuesPanel />
          <RecentFailuresPanel />
          {/* Sampled in this browser while the page is open */}
          <TrendsSection dashboardData={data} />
        </div>
        <div className="stack-y-6 min-w-0">
          <Card>
            <CardHeader>
              <CardTitle>Status distribution</CardTitle>
              <CardDescription>Jobs by current status; completed in the last 24h</CardDescription>
            </CardHeader>
            <CardContent>
              <StatusDistributionChart
                data={
                  jobs && {
                    // No part for failed_24h: those jobs are in the dead-letter count already.
                    pending: jobs.pending,
                    scheduled: scheduledCount,
                    processing: jobs.processing,
                    completed: jobs.completed_24h,
                    deadletter: jobs.deadletter,
                  }
                }
              />
            </CardContent>
          </Card>
          <UsageWidget />
        </div>
      </div>

      {/* Diagnostics — compact, not hero */}
      {system && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-xs text-muted-foreground">
          <Database className="h-3.5 w-3.5" />
          <span>
            v<span className="font-mono">{system.version}</span>
          </span>
          <span>
            uptime{' '}
            <span className="tabular-nums">
              {Math.floor(system.uptime_seconds / 3600)}h{' '}
              {Math.floor((system.uptime_seconds % 3600) / 60)}m
            </span>
          </span>
          <span className="font-mono">{system.environment}</span>
          <span
            className={cn(
              isUp(system.database_status)
                ? 'text-status-completed-foreground'
                : 'text-status-warning-foreground'
            )}
          >
            db: {system.database_status}
          </span>
          <span
            className={cn(
              isUp(system.cache_status)
                ? 'text-status-completed-foreground'
                : 'text-status-warning-foreground'
            )}
          >
            cache: {system.cache_status}
          </span>
        </div>
      )}
    </div>
  );
}
