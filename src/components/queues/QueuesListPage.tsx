import { useState } from 'react';
import { ProtectedPage } from '@/components/providers/ProtectedPage';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Fact } from '@/components/ui/panel';
import { PageHeader } from '@/components/ui/page-header';
import { QueueStatusBadge } from '@/components/ui/status-badge';
import { DangerConfirmDialog } from '@/components/ui/danger-confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { InlineError } from '@/components/ui/inline-error';
import { DataTableLoading } from '@/components/ui/data-table';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { RefreshFailed } from '@/components/ui/refresh-failed';
import { useQueryOutcome } from '@/lib/hooks/useQueryOutcome';
import { useDashboard } from '@/lib/hooks/useDashboard';
import { mergeHomeQueues, queueBacklog } from '@/lib/dashboard/operations';
import { SpoolGlyph, spoolLevel } from '@/components/thread/SpoolGlyph';
import { queuesAPI } from '@/lib/api/queues';
import { queryKeys } from '@/lib/query-client';
import { formatNumber, formatRelativeTime, formatTimeout } from '@/lib/utils/format';
import { RefreshCw, Pause, Play, Plus, Trash2, Settings, Layers } from 'lucide-react';
import { toast } from 'sonner';
import { queueDeleteWarnings, queueDeletedToast } from './queue-delete-text';
import { CreateQueueDialog } from './CreateQueueDialog';
import type { Queue } from '@/lib/types';

function QueuesListContent() {
  const [createOpen, setCreateOpen] = useState(false);
  const queryClient = useQueryClient();
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [queueToDelete, setQueueToDelete] = useState<string | null>(null);
  const [deleteJobs, setDeleteJobs] = useState(false);

  const {
    data: list,
    isLoading: isPendingLoad,
    error,
    refetch,
    isFetching,
    errorUpdateCount,
  } = useQuery({
    queryKey: queryKeys.queues.list(),
    queryFn: ({ signal }) => queuesAPI.list({ signal }),
    refetchInterval: 10000,
  });
  const queues = list?.queues;
  const { loadError, refreshError, isLoading } = useQueryOutcome({
    data: queues,
    error,
    isLoading: isPendingLoad,
    errorUpdateCount,
  });

  // How much waits in each queue is on the overview, not in the list of queues.
  const { data: overview } = useDashboard();
  const rows = mergeHomeQueues(overview?.queues, undefined);
  const mostBacklog = Math.max(0, ...rows.map(queueBacklog));
  const backlog = (name: string) => {
    const row = rows.find((queue) => queue.name === name);
    return row && queueBacklog(row) >= 0 ? queueBacklog(row) : undefined;
  };

  const pauseMutation = useMutation({
    mutationFn: (name: string) => queuesAPI.pause(name),
    onSuccess: (_, name) => {
      toast.success('Queue paused', { description: `Queue "${name}" is now paused` });
      queryClient.invalidateQueries({ queryKey: queryKeys.queues.list() });
    },
    onError: (error, name) => {
      toast.error('Failed to pause queue', {
        description: error instanceof Error ? error.message : `Could not pause "${name}"`,
      });
    },
  });

  const resumeMutation = useMutation({
    mutationFn: (name: string) => queuesAPI.resume(name),
    onSuccess: (_, name) => {
      toast.success('Queue resumed', { description: `Queue "${name}" is now processing jobs` });
      queryClient.invalidateQueries({ queryKey: queryKeys.queues.list() });
    },
    onError: (error, name) => {
      toast.error('Failed to resume queue', {
        description: error instanceof Error ? error.message : `Could not resume "${name}"`,
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: ({ name, deleteJobs: del }: { name: string; deleteJobs: boolean }) =>
      queuesAPI.delete(name, del),
    onSuccess: (_, { name, deleteJobs: deletedJobs }) => {
      const message = queueDeletedToast(name, deletedJobs);
      toast.success(message.title, { description: message.description });
      queryClient.invalidateQueries({ queryKey: queryKeys.queues.list() });
      setDeleteDialogOpen(false);
      setQueueToDelete(null);
    },
    onError: (error) => {
      toast.error('Failed to delete queue', {
        description: error instanceof Error ? error.message : 'Could not delete queue',
      });
    },
  });

  const handleTogglePause = (queue: Queue) => {
    if (queue.paused) {
      resumeMutation.mutate(queue.name);
    } else {
      pauseMutation.mutate(queue.name);
    }
  };

  const handleOpenDeleteDialog = (name: string) => {
    setQueueToDelete(name);
    setDeleteJobs(false);
    setDeleteDialogOpen(true);
  };

  const handleConfirmDelete = () => {
    if (queueToDelete) {
      deleteMutation.mutate({ name: queueToDelete, deleteJobs });
    }
  };

  return (
    <div className="stack-y-6">
      <PageHeader
        title="Queues"
        description="Manage job queues and their configurations"
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
              <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            {/* The empty state below opens this one: a dialog of its own went away with it. */}
            <CreateQueueDialog
              open={createOpen}
              onOpenChange={setCreateOpen}
              onSuccess={(queueName) => {
                refetch();
                window.location.href = `/queues/${queueName}`;
              }}
            />
          </>
        }
      />

      <RefreshFailed error={refreshError} />

      {list && !list.complete && (
        <p role="status" className="text-sm text-status-warning-foreground">
          Only the first {formatNumber(list.queues.length)} queues, by name, are shown. Find the
          jobs of the others with the queue filter on the{' '}
          <a href="/jobs" className="underline">
            Jobs
          </a>{' '}
          page.
        </p>
      )}

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <DataTableLoading rows={5} columns={4} />
          ) : loadError ? (
            <InlineError
              title="Failed to load queues"
              error={loadError}
              onRetry={() => refetch()}
              isRetrying={isFetching}
            />
          ) : !queues || queues.length === 0 ? (
            <EmptyState
              title="No queues found"
              description="Create your first queue to start processing jobs"
              icon={Layers}
              action={
                <Button size="sm" onClick={() => setCreateOpen(true)}>
                  <Plus className="h-4 w-4" />
                  Create Queue
                </Button>
              }
            />
          ) : (
            <div className="divide-y">
              {queues.map((queue) => (
                <div key={queue.name} className="px-5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                    <SpoolGlyph
                      level={spoolLevel(backlog(queue.name), mostBacklog)}
                      paused={queue.paused}
                      className="-mr-2 h-9 w-9"
                    />
                    <div className="min-w-0 flex-1 basis-56">
                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={`/queues/${queue.name}`}
                          className="font-semibold break-all hover:text-primary hover:underline"
                        >
                          {queue.name}
                        </a>
                        <QueueStatusBadge paused={queue.paused} size="sm" />
                      </div>
                      {queue.description && (
                        <p className="text-sm text-muted-foreground">{queue.description}</p>
                      )}
                      {(queue.created_at || queue.updated_at) && (
                        <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                          {queue.created_at && (
                            <span>Created {formatRelativeTime(queue.created_at)}</span>
                          )}
                          {queue.updated_at && (
                            <span>Updated {formatRelativeTime(queue.updated_at)}</span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm lg:grid lg:w-96 lg:grid-cols-[1fr_1fr_1.2fr]">
                      {backlog(queue.name) !== undefined && (
                        <Fact label="Backlog">{formatNumber(backlog(queue.name) ?? 0)}</Fact>
                      )}
                      <Fact label="Max Retries">{queue.max_retries}</Fact>
                      <Fact label="Job Timeout">{formatTimeout(queue.job_timeout_ms)}</Fact>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleTogglePause(queue)}
                        disabled={pauseMutation.isPending || resumeMutation.isPending}
                      >
                        {queue.paused ? (
                          <>
                            <Play className="h-4 w-4" />
                            Resume
                          </>
                        ) : (
                          <>
                            <Pause className="h-4 w-4" />
                            Pause
                          </>
                        )}
                      </Button>
                      <Button variant="outline" size="sm" asChild>
                        <a href={`/queues/${queue.name}`}>
                          <Settings className="h-4 w-4" />
                          Manage
                        </a>
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleOpenDeleteDialog(queue.name)}
                        aria-label={`Delete queue ${queue.name}`}
                        disabled={deleteMutation.isPending}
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

      {/* Delete Confirmation Dialog */}
      <DangerConfirmDialog
        open={deleteDialogOpen}
        onOpenChange={(open) => {
          setDeleteDialogOpen(open);
          if (!open) setQueueToDelete(null);
        }}
        onConfirm={handleConfirmDelete}
        title={`Delete Queue "${queueToDelete}"`}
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
        confirmText={queueToDelete || ''}
        confirmLabel="Delete Queue"
        isLoading={deleteMutation.isPending}
        warnings={queueDeleteWarnings(deleteJobs)}
      />
    </div>
  );
}

export function QueuesListPage() {
  return (
    <ProtectedPage>
      <QueuesListContent />
    </ProtectedPage>
  );
}
