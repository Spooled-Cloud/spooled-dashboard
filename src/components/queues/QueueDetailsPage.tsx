import { useState, useRef } from 'react';
import { ProtectedPage } from '@/components/providers/ProtectedPage';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Figure, Figures } from '@/components/ui/figures';
import { PageHeader } from '@/components/ui/page-header';
import { QueueStatusBadge } from '@/components/ui/status-badge';
import { DangerConfirmDialog } from '@/components/ui/danger-confirm-dialog';
import { InlineError } from '@/components/ui/inline-error';
import { SSEIndicator } from '@/components/ui/sse-indicator';
import { Skeleton } from '@/components/ui/skeleton';
import { Progress } from '@/components/ui/progress';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { RefreshFailed } from '@/components/ui/refresh-failed';
import { useQueryOutcome } from '@/lib/hooks/useQueryOutcome';
import { isNotFoundAnswer } from '@/lib/query-errors';
import { jobsAPI } from '@/lib/api/jobs';
import { queuesAPI, type UpdateQueueRequest } from '@/lib/api/queues';
import { timeoutMsToSeconds } from '@/lib/api/timeout';
import { workersAPI, workerAddsCapacity } from '@/lib/api/workers';
import { useQueueSSE } from '@/lib/hooks/use-sse';
import { queryKeys } from '@/lib/query-client';
import { formatNumber, formatRelativeTime, formatTimeout } from '@/lib/utils/format';
import {
  RefreshCw,
  Pause,
  Play,
  Trash2,
  Save,
  Clock,
  Activity,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import type { Queue, Worker, QueueStats } from '@/lib/types';
import { toast } from 'sonner';
import { queueDeleteWarnings, queueDeletedToast } from './queue-delete-text';

interface QueueDetailsContentProps {
  queueName: string;
}

interface HealthStripProps {
  stats: QueueStats | undefined;
  /** Delayed jobs and retries waiting for their backoff; undefined while unknown. */
  scheduled: number | undefined;
  isLoading: boolean;
}

function HealthStrip({ stats, scheduled, isLoading }: HealthStripProps) {
  if (isLoading) {
    return (
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
          <Skeleton key={i} className="h-20 w-full" />
        ))}
      </div>
    );
  }

  if (!stats) return null;

  const deadletter = stats.deadletter ?? 0;

  return (
    <Figures className="grid-cols-2 md:grid-cols-4 xl:grid-cols-8">
      <Figure
        label="Pending"
        value={stats.pending.toLocaleString()}
        tone={stats.pending > 0 ? 'warning' : 'default'}
      />
      <Figure label="Scheduled" value={scheduled?.toLocaleString() ?? '—'} />
      <Figure label="Processing" value={stats.processing.toLocaleString()} />
      <Figure label="Completed (24h)" value={stats.completed.toLocaleString()} />
      <Figure
        label="Failed (24h)"
        value={stats.failed.toLocaleString()}
        tone={stats.failed > 0 ? 'failed' : 'default'}
      />
      {/* Undefined when the backend does not report it (< 0.1.121): a dash, never a 0. */}
      <Figure
        label="Dead Letter"
        value={stats.deadletter?.toLocaleString() ?? '—'}
        tone={deadletter > 0 ? 'failed' : 'default'}
      />
      <Figure label="Active Workers" value={stats.active_workers.toLocaleString()} />
      {/* 1000 / avg processing time: the rate of ONE worker slot, not queue throughput. */}
      <Figure
        label="Per-slot rate"
        value={
          stats.completed > 0 && stats.jobs_per_second > 0
            ? `${stats.jobs_per_second.toFixed(1)}/s`
            : '—'
        }
      />
    </Figures>
  );
}

interface CapacityViewProps {
  queueName: string;
  stats: QueueStats | undefined;
  paused: boolean;
}

function CapacityView({ queueName, stats, paused }: CapacityViewProps) {
  const {
    data: workerList,
    isLoading,
    error,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: queryKeys.workers.list(),
    queryFn: ({ signal }) => workersAPI.list({ signal }),
    refetchInterval: 10000,
  });

  if (isLoading) {
    return <Skeleton className="h-32" />;
  }

  // Without the list there is no capacity to compute; 0 slots and "No Workers" would be made up.
  if (!workerList) {
    return (
      <Card>
        <InlineError
          compact
          title="Could not load the workers"
          error={error}
          onRetry={() => refetch()}
          isRetrying={isFetching}
        />
      </Card>
    );
  }

  // Filter workers that handle this queue
  const queueWorkers = workerList.workers.filter(
    (w: Worker) => w.queues.includes(queueName) || w.queues.includes('*')
  );

  // Only workers that can take jobs add slots; offline rows linger for days after a restart.
  const liveWorkers = queueWorkers.filter(workerAddsCapacity);
  const totalCapacity = liveWorkers.reduce((acc: number, w: Worker) => acc + w.concurrency, 0);
  // GET /workers summaries carry only each worker's primary queue, so multi-queue
  // workers are missing from queueWorkers; the stats endpoint counts them correctly.
  const reportedWorkers = stats?.active_workers ?? 0;
  const activeWorkers = Math.max(
    queueWorkers.filter((w: Worker) => w.status === 'active').length,
    reportedWorkers
  );
  const hasUnlistedWorkers = reportedWorkers > queueWorkers.length;
  const currentlyProcessing = stats?.processing || 0;
  const pending = stats?.pending || 0;

  const utilizationPercent =
    totalCapacity > 0 ? Math.min(100, (currentlyProcessing / totalCapacity) * 100) : 0;

  // With more workers than the list holds, some of this queue's may be missing.
  const listCutOff = !workerList.complete;
  // Slots of workers that are not in `queueWorkers` are missing here, so it is a lower bound.
  const capacityIsPartial = hasUnlistedWorkers || listCutOff;

  const avgProcessingMs = stats?.avg_processing_time_ms ?? 0;
  const backlogMinutes =
    avgProcessingMs > 0 && totalCapacity > 0
      ? (pending * (avgProcessingMs / 1000 / 60)) / totalCapacity
      : null;
  const noEstimateReason = paused
    ? 'The queue is paused'
    : totalCapacity === 0
      ? capacityIsPartial
        ? 'The capacity of its workers is not known'
        : 'No worker takes jobs from this queue'
      : backlogMinutes === null
        ? 'No job was completed in the last 24 hours'
        : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Capacity</CardTitle>
      </CardHeader>
      <CardContent className="stack-y-4">
        <div className="stack-y-2">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Worker Utilization</span>
            <span className="font-medium">{utilizationPercent.toFixed(0)}%</span>
          </div>
          <Progress value={utilizationPercent} className="h-2" />
          <p className="text-xs text-muted-foreground">
            {currentlyProcessing} of {totalCapacity} slots in use
          </p>
        </div>

        <div className="grid grid-cols-2 gap-4 pt-2">
          <div>
            <p className="text-xs font-medium text-muted-foreground">Workers</p>
            <p className="text-lg font-semibold">
              {activeWorkers}{' '}
              <span className="text-sm font-normal text-muted-foreground">
                / {Math.max(queueWorkers.length, reportedWorkers)}
              </span>
            </p>
          </div>
          <div>
            <p className="text-xs font-medium text-muted-foreground">Total Capacity</p>
            <p className="text-lg font-semibold">
              {totalCapacity}
              {listCutOff && '+'}
            </p>
          </div>
        </div>

        {pending > 0 && (
          <div className="rounded-lg border border-status-warning/40 bg-amber-50 p-3">
            <div className="flex items-center gap-2 text-status-warning-foreground">
              <Clock className="h-4 w-4" />
              <span className="text-sm font-medium">Backlog Estimate</span>
            </div>
            <p className="mt-1 text-lg font-semibold text-status-warning-foreground">
              {backlogMinutes === null || noEstimateReason !== null
                ? '—'
                : `${capacityIsPartial ? 'up to ' : ''}~${backlogMinutes.toFixed(1)} min`}
            </p>
            <p className="text-xs text-muted-foreground">
              {pending.toLocaleString()} pending jobs
              {noEstimateReason && `. No estimate: ${noEstimateReason.toLowerCase()}.`}
            </p>
          </div>
        )}

        {listCutOff ? (
          <p className="text-xs text-muted-foreground">
            Capacity only counts the {formatNumber(workerList.workers.length)} workers of the
            organization with the latest heartbeat.
          </p>
        ) : (
          hasUnlistedWorkers && (
            <p className="text-xs text-muted-foreground">
              Capacity only counts workers registered with this as their primary queue.
            </p>
          )
        )}

        {liveWorkers.length === 0 && reportedWorkers === 0 && (
          <div className="rounded-lg border border-status-warning/40 bg-amber-50 p-3 text-center">
            <AlertTriangle className="mx-auto h-5 w-5 text-status-warning-foreground" />
            <p className="mt-1 text-sm font-medium text-status-warning-foreground">No Workers</p>
            <p className="text-xs text-muted-foreground">
              No workers are configured to process this queue
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function QueueDetailsContent({ queueName }: QueueDetailsContentProps) {
  const queryClient = useQueryClient();
  const [isEditing, setIsEditing] = useState(false);
  const [editedQueue, setEditedQueue] = useState<Partial<Queue>>({});
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [deleteJobs, setDeleteJobs] = useState(false);

  const {
    data: queue,
    isLoading: isPendingLoad,
    error,
    refetch,
    isFetching,
    errorUpdateCount,
  } = useQuery({
    queryKey: queryKeys.queues.detail(queueName),
    queryFn: ({ signal }) => queuesAPI.get(queueName, { signal }),
  });

  const { loadError, refreshError, isLoading } = useQueryOutcome({
    data: queue,
    error,
    isLoading: isPendingLoad,
    errorUpdateCount,
  });

  // SSE for real-time queue stats updates
  const lastCounts = useRef('');
  const {
    isConnected: sseConnected,
    isConnecting: sseConnecting,
    error: sseError,
    reconnect: sseReconnect,
  } = useQueueSSE(queueName, {
    enabled: queue !== undefined,
    onEvent: (event) => {
      if (event.type !== 'queue_stats_updated') return;
      // A frame comes every five seconds, also when nothing has changed.
      const { pending, processing, completed, failed } = event.data as Record<string, number>;
      const counts = [pending, processing, completed, failed].join();
      if (counts === lastCounts.current) return;
      lastCounts.current = counts;
      queryClient.invalidateQueries({ queryKey: queryKeys.queues.stats(queueName) });
    },
  });

  const {
    data: stats,
    isLoading: statsLoading,
    error: statsError,
    refetch: refetchStats,
    isFetching: statsFetching,
  } = useQuery({
    queryKey: queryKeys.queues.stats(queueName),
    queryFn: ({ signal }) => queuesAPI.getStats(queueName, { signal }),
    // With SSE connected, poll less frequently as backup
    refetchInterval: (query) =>
      isNotFoundAnswer(query.state.error) ? false : sseConnected ? 30000 : 5000,
  });

  // The queue's own statistics leave out jobs that wait for their time or for a retry.
  const { data: scheduled } = useQuery({
    queryKey: queryKeys.jobTotals.count({ queue: queueName, status: 'scheduled' }),
    queryFn: ({ signal }) =>
      jobsAPI.getListTotal({ queue: queueName, status: 'scheduled' }, { signal }),
    refetchInterval: 30000,
  });

  const updateMutation = useMutation({
    mutationFn: (data: UpdateQueueRequest) => queuesAPI.update(queueName, data),
    onSuccess: () => {
      toast.success('Queue updated');
      queryClient.invalidateQueries({ queryKey: queryKeys.queues.detail(queueName) });
      setIsEditing(false);
    },
    onError: (error) => {
      toast.error('Failed to update queue', {
        description: error instanceof Error ? error.message : 'An error occurred',
      });
    },
  });

  const pauseMutation = useMutation({
    mutationFn: () => queuesAPI.pause(queueName),
    onSuccess: () => {
      toast.success('Queue paused', { description: 'Job processing has been stopped' });
      queryClient.invalidateQueries({ queryKey: queryKeys.queues.detail(queueName) });
    },
    onError: (error) => {
      toast.error('Failed to pause queue', {
        description: error instanceof Error ? error.message : 'An error occurred',
      });
    },
  });

  const resumeMutation = useMutation({
    mutationFn: () => queuesAPI.resume(queueName),
    onSuccess: () => {
      toast.success('Queue resumed', { description: 'Job processing has been restarted' });
      queryClient.invalidateQueries({ queryKey: queryKeys.queues.detail(queueName) });
    },
    onError: (error) => {
      toast.error('Failed to resume queue', {
        description: error instanceof Error ? error.message : 'An error occurred',
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => queuesAPI.delete(queueName, deleteJobs),
    onSuccess: () => {
      const message = queueDeletedToast(queueName, deleteJobs);
      toast.success(message.title, { description: message.description });
      window.location.href = '/queues';
    },
    onError: (error) => {
      toast.error('Failed to delete queue', {
        description:
          error instanceof Error
            ? error.message
            : 'The queue may still have pending, scheduled or processing jobs',
      });
    },
  });

  const handleSave = () => {
    // An emptied number field: saving without it kept the old value and still said "updated".
    if (Number.isNaN(editedQueue.max_retries) || Number.isNaN(editedQueue.job_timeout_ms)) {
      toast.error('Queue not updated', {
        description: `Enter a number for ${Number.isNaN(editedQueue.max_retries) ? 'Max Retries' : 'Job Timeout'}.`,
      });
      return;
    }

    const updates: UpdateQueueRequest = {};
    if (editedQueue.description !== undefined) updates.description = editedQueue.description;
    // Concurrency / retry delay / backoff are not enforced by the backend, so they are
    // neither shown nor written from here.
    if (editedQueue.max_retries !== undefined) updates.max_retries = editedQueue.max_retries;
    if (editedQueue.job_timeout_ms !== undefined) {
      // 1500 ms used to be stored as 1 second and the field reloaded as 1000.
      try {
        timeoutMsToSeconds(editedQueue.job_timeout_ms);
      } catch (err) {
        toast.error('Invalid job timeout', {
          description: err instanceof Error ? err.message : 'Invalid timeout',
        });
        return;
      }
      updates.job_timeout_ms = editedQueue.job_timeout_ms;
    }

    updateMutation.mutate(updates);
  };

  const handleTogglePause = () => {
    if (queue?.paused) {
      resumeMutation.mutate();
    } else {
      pauseMutation.mutate();
    }
  };

  if (isLoading) {
    return (
      <div className="stack-y-6">
        <Skeleton className="h-20 w-full" />
        <div className="grid grid-cols-6 gap-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Skeleton className="h-96 lg:col-span-2" />
          <Skeleton className="h-96" />
        </div>
      </div>
    );
  }

  if (loadError || !queue) {
    return (
      <InlineError
        title="Failed to load queue"
        error={loadError || 'Queue not found'}
        onRetry={() => refetch()}
      />
    );
  }

  return (
    <div className="stack-y-6">
      <PageHeader
        title={queue.name}
        description={queue.description}
        backHref="/queues"
        backLabel="Back to Queues"
        actions={
          <>
            <SSEIndicator
              isConnected={sseConnected}
              isConnecting={sseConnecting}
              error={sseError}
              onReconnect={sseReconnect}
            />
            <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
              <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            {!isEditing && (
              <Button
                variant={queue.paused ? 'default' : 'outline'}
                size="sm"
                onClick={handleTogglePause}
                disabled={pauseMutation.isPending || resumeMutation.isPending}
              >
                {pauseMutation.isPending || resumeMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : queue.paused ? (
                  <Play className="h-4 w-4" />
                ) : (
                  <Pause className="h-4 w-4" />
                )}
                {queue.paused ? 'Resume' : 'Pause'}
              </Button>
            )}
          </>
        }
      >
        <QueueStatusBadge paused={queue.paused} size="sm" />
      </PageHeader>

      <RefreshFailed error={refreshError ?? (stats ? statsError : null)} />

      {/* Health Strip */}
      {!stats && statsError ? (
        <Card>
          <InlineError
            compact
            title="Could not load the queue statistics"
            error={statsError}
            onRetry={() => refetchStats()}
            isRetrying={statsFetching}
          />
        </Card>
      ) : (
        <HealthStrip stats={stats} scheduled={scheduled} isLoading={statsLoading} />
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="stack-y-6 lg:col-span-2">
          {/* Configuration */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Configuration</CardTitle>
                <CardDescription>Queue processing settings</CardDescription>
              </div>
              {!isEditing ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setIsEditing(true);
                    setEditedQueue(queue);
                  }}
                >
                  Edit
                </Button>
              ) : (
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setIsEditing(false);
                      setEditedQueue({});
                    }}
                  >
                    Cancel
                  </Button>
                  <Button size="sm" onClick={handleSave} disabled={updateMutation.isPending}>
                    {updateMutation.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    Save
                  </Button>
                </div>
              )}
            </CardHeader>
            <CardContent className="stack-y-4">
              <div className="grid grid-cols-2 gap-4">
                {[
                  {
                    key: 'max_retries',
                    label: 'Max Retries',
                    type: 'number',
                    min: undefined,
                    step: undefined,
                  },
                  {
                    key: 'job_timeout_ms',
                    label: isEditing ? 'Job Timeout (ms)' : 'Job Timeout',
                    type: 'number',
                    min: 1000,
                    step: 1000,
                  },
                ].map((field) => (
                  <div key={field.key}>
                    <label className="text-xs font-medium text-muted-foreground">
                      {field.label}
                    </label>
                    {isEditing ? (
                      <Input
                        type={field.type}
                        min={field.min}
                        step={field.step}
                        value={(editedQueue as Record<string, number | string>)[field.key] ?? ''}
                        onChange={(e) =>
                          setEditedQueue({
                            ...editedQueue,
                            [field.key]: parseInt(e.target.value),
                          })
                        }
                        className="mt-1 h-8"
                      />
                    ) : (
                      <p className="mt-1 text-lg font-semibold">
                        {field.key === 'job_timeout_ms'
                          ? queue.job_timeout_ms !== undefined &&
                            formatTimeout(queue.job_timeout_ms)
                          : queue.max_retries?.toLocaleString()}
                      </p>
                    )}
                  </div>
                ))}
              </div>

              {isEditing && (
                <div>
                  <label className="text-sm font-medium">Description</label>
                  <Input
                    value={editedQueue.description || ''}
                    onChange={(e) =>
                      setEditedQueue({ ...editedQueue, description: e.target.value })
                    }
                    placeholder="Optional description"
                    className="mt-1"
                  />
                </div>
              )}

              <div className="flex items-center justify-between border-t pt-4 text-xs text-muted-foreground">
                {queue.created_at ? (
                  <>
                    <span>Created {formatRelativeTime(queue.created_at)}</span>
                    <span>Updated {formatRelativeTime(queue.updated_at)}</span>
                  </>
                ) : (
                  <span>No settings saved for this queue yet; the server defaults apply</span>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Quick Actions */}
          <Card>
            <CardHeader>
              <CardTitle>Quick Actions</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Button variant="outline" asChild>
                <a href={`/jobs?queue=${queueName}`}>
                  <Activity className="h-4 w-4" />
                  View Jobs
                </a>
              </Button>
              <Button variant="outline" asChild>
                <a href="/jobs/dlq">
                  <AlertTriangle className="h-4 w-4" />
                  Dead Letter Queue
                </a>
              </Button>
            </CardContent>
          </Card>
        </div>

        <div className="stack-y-6">
          {/* Capacity View */}
          <CapacityView queueName={queueName} stats={stats} paused={queue.paused} />

          {/* Danger Zone */}
          <Card>
            <CardHeader>
              <CardTitle className="text-status-failed-text">Danger Zone</CardTitle>
            </CardHeader>
            <CardContent className="stack-y-4">
              <p className="text-sm text-muted-foreground">
                Deleting a queue is permanent and cannot be undone.
              </p>
              <Button
                variant="danger"
                className="w-full"
                onClick={() => {
                  setDeleteJobs(false);
                  setShowDeleteDialog(true);
                }}
                disabled={deleteMutation.isPending}
              >
                <Trash2 className="h-4 w-4" />
                Delete Queue
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Delete Confirmation */}
      <DangerConfirmDialog
        open={showDeleteDialog}
        onOpenChange={setShowDeleteDialog}
        onConfirm={() => deleteMutation.mutate()}
        title={`Delete Queue "${queueName}"`}
        description={
          <>
            <p className="mb-3">
              Are you sure you want to delete this queue? This action cannot be undone.
            </p>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={deleteJobs}
                onChange={(e) => setDeleteJobs(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300"
              />
              <span>Also delete all jobs in this queue</span>
            </label>
          </>
        }
        confirmText={queueName}
        confirmLabel="Delete Queue"
        isLoading={deleteMutation.isPending}
        warnings={queueDeleteWarnings(deleteJobs)}
      />
    </div>
  );
}

export function QueueDetailsPage({ queueName }: { queueName: string }) {
  return (
    <ProtectedPage>
      <QueueDetailsContent queueName={queueName} />
    </ProtectedPage>
  );
}
