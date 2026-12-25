import { useEffect, useState } from 'react';
import { ProtectedPage } from '@/components/providers/ProtectedPage';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Note } from '@/components/ui/panel';
import { PageHeader } from '@/components/ui/page-header';
import { JobStatusBadge } from '@/components/ui/status-badge';
import { DangerConfirmDialog } from '@/components/ui/danger-confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { InlineError } from '@/components/ui/inline-error';
import {
  DataTable,
  DataTableHeader,
  DataTableHead,
  DataTableRow,
  DataTableCell,
  DataTableLoading,
  DataTablePagination,
  CopyButton,
} from '@/components/ui/data-table';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { RefreshFailed } from '@/components/ui/refresh-failed';
import { useQueryOutcome } from '@/lib/hooks/useQueryOutcome';
import { jobsAPI, retryJobsEach, DLQ_PAGE_SIZE, DLQ_PURGE_MAX_LIMIT } from '@/lib/api/jobs';
import { describeDlqRetry } from '@/lib/dashboard/dlq-retry';
import { useAuthStore } from '@/stores/auth';
import { isQueueScopedKey } from '@/lib/utils/key-scope';
import { formatRelativeTime, formatJobId } from '@/lib/utils/format';
import { RefreshCw, Trash2, RotateCcw, CheckCircle } from 'lucide-react';
import type { Job } from '@/lib/types';
import { useDebouncedValue } from './useDebouncedValue';

import { toast } from 'sonner';

const SCOPED_PURGE_NEEDS_QUEUE = 'Filter by one of your queues to purge';

function DeadLetterQueueContent() {
  const queryClient = useQueryClient();
  const [checkedJobs, setCheckedJobs] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [queueInput, setQueueInput] = useState('');
  const queueFilter = useDebouncedValue(queueInput.trim());
  // What the user confirmed when the purge dialog opened: the queue filter, the number of
  // jobs the request will purge and the total behind it. The dialog text and the request
  // both use this snapshot, never the live filter or counts, which keep changing behind
  // the dialog (debounced filter, background refetches).
  const [purgeTarget, setPurgeTarget] = useState<{
    queue: string | undefined;
    count: number;
    total: number;
  }>({ queue: undefined, count: 0, total: 0 });

  // Dialog states
  const [showRetryDialog, setShowRetryDialog] = useState(false);
  const [showPurgeDialog, setShowPurgeDialog] = useState(false);
  const [singleRetryJobId, setSingleRetryJobId] = useState<string | null>(null);

  // A queue-scoped key gets 403 from the bulk DLQ routes unless it names one of its queues:
  // `job_ids` and an all-queue purge could reach other queues.
  const queueScoped = isQueueScopedKey(useAuthStore((s) => s.user?.queues));

  // A new filter starts at its first page.
  useEffect(() => {
    setPage(1);
  }, [queueFilter]);

  const {
    data: listed,
    isLoading: isPendingLoad,
    error,
    isFetching,
    errorUpdateCount,
  } = useQuery({
    queryKey: ['dlq', 'list', queueFilter, page],
    queryFn: ({ signal }) =>
      jobsAPI.listDeadLetter({ queue_name: queueFilter || undefined, page }, { signal }),
    refetchInterval: 30000,
  });
  const jobs = listed?.jobs;
  const { loadError, refreshError, isLoading } = useQueryOutcome({
    data: listed,
    error,
    isLoading: isPendingLoad,
    errorUpdateCount,
  });

  // Rows leave the list while it is open (retried or purged elsewhere). Only what is on screen
  // counts as selected, so the number on the button is the number of jobs in the request.
  const selectedJobs = new Set(
    (jobs ?? []).filter((job) => checkedJobs.has(job.id)).map((job) => job.id)
  );

  // The list has one page of rows; the real number of dead-lettered jobs comes from stats.
  const { data: dlqStats, isFetching: isFetchingCount } = useQuery({
    queryKey: ['dlq', 'count', queueFilter],
    queryFn: ({ signal }) => jobsAPI.getStatistics(queueFilter || undefined, { signal }),
    refetchInterval: 30000,
  });
  // Stats can lag behind the list (or fail); never report fewer jobs than are on screen.
  const seen = (page - 1) * DLQ_PAGE_SIZE + (jobs?.length ?? 0);
  const totalDeadLettered = Math.max(dlqStats?.deadletter ?? 0, seen);
  const totalPages = Math.max(page, Math.ceil(totalDeadLettered / DLQ_PAGE_SIZE));

  // A later page can become empty: go back to one that has rows.
  const pastTheEnd = page > 1 && jobs?.length === 0;
  useEffect(() => {
    if (pastTheEnd) setPage((current) => Math.max(1, current - 1));
  }, [pastTheEnd, page]);

  const changePage = (next: number) => {
    setCheckedJobs(new Set());
    setPage(next);
  };

  // One refresh for the whole dlq family: the list and the count behind the purge dialog.
  const refreshAll = () => queryClient.invalidateQueries({ queryKey: ['dlq'] });
  const isRefreshing = isFetching || isFetchingCount;

  const retryMutation = useMutation({
    mutationFn: async (jobIds: string[]) => {
      // One job, or a scoped key: POST /jobs/{id}/retry, which checks that job's queue and says
      // why it refuses a job. The bulk route only leaves the job out.
      if (!queueScoped && jobIds.length > 1) {
        const data = await jobsAPI.retryDeadLetter({ job_ids: jobIds });
        return { retried: data.retried_jobs, message: describeDlqRetry(jobIds.length, data) };
      }
      const { retried, failed } = await retryJobsEach(jobIds);
      if (retried.length === 0 && failed.length > 0) {
        throw new Error(failed[0].message);
      }
      const message = describeDlqRetry(jobIds.length, {
        retried_count: retried.length,
        retried_jobs: retried,
      });
      return {
        retried,
        message: failed.length > 0 ? { ...message, description: failed[0].message } : message,
      };
    },
    onSuccess: ({ retried, message }) => {
      const show = message.complete ? toast.success : toast.warning;
      show(message.title, { description: message.description });
      queryClient.invalidateQueries({ queryKey: ['dlq'] });
      // The jobs that stayed behind stay selected.
      setCheckedJobs((checked) => new Set([...checked].filter((id) => !retried.includes(id))));
      setShowRetryDialog(false);
      setSingleRetryJobId(null);
    },
    onError: (error) => {
      toast.error('Failed to retry jobs', {
        description: error instanceof Error ? error.message : 'An error occurred',
      });
    },
  });

  const purgeMutation = useMutation({
    mutationFn: ({ queue, count }: { queue: string | undefined; count: number }) => {
      // The backend rejects a limit below 1: never send a request that cannot succeed.
      if (!Number.isInteger(count) || count < 1) {
        return Promise.reject(new Error('There are no dead-lettered jobs to purge'));
      }
      if (queueScoped && !queue) {
        return Promise.reject(new Error(SCOPED_PURGE_NEEDS_QUEUE));
      }
      return jobsAPI.purgeDeadLetter({ queue_name: queue, limit: count, confirm: true });
    },
    onSuccess: (data) => {
      toast.success('Dead-letter queue purged', {
        description: `${data.purged_count} job(s) permanently deleted`,
      });
      queryClient.invalidateQueries({ queryKey: ['dlq'] });
      setCheckedJobs(new Set());
      setShowPurgeDialog(false);
    },
    onError: (error) => {
      toast.error('Failed to purge queue', {
        description: error instanceof Error ? error.message : 'An error occurred',
      });
    },
  });

  const handleSelectAll = () => {
    if (jobs && jobs.length > 0 && selectedJobs.size === jobs.length) {
      setCheckedJobs(new Set());
    } else if (jobs) {
      setCheckedJobs(new Set(jobs.map((j) => j.id)));
    }
  };

  const handleToggleSelect = (jobId: string) => {
    const newSelected = new Set(selectedJobs);
    if (newSelected.has(jobId)) {
      newSelected.delete(jobId);
    } else {
      newSelected.add(jobId);
    }
    setCheckedJobs(newSelected);
  };

  const handleRetrySelected = () => {
    if (selectedJobs.size === 0) return;
    setShowRetryDialog(true);
  };

  const handleConfirmRetry = () => {
    if (singleRetryJobId) {
      retryMutation.mutate([singleRetryJobId]);
    } else {
      retryMutation.mutate(Array.from(selectedJobs));
    }
  };

  const handleSingleRetry = (jobId: string) => {
    setSingleRetryJobId(jobId);
    setShowRetryDialog(true);
  };

  return (
    <div className="stack-y-6">
      <PageHeader
        title="Dead-Letter Queue"
        backHref="/jobs"
        backLabel="Back to Jobs"
        actions={
          <Button variant="outline" size="sm" onClick={() => refreshAll()} disabled={isRefreshing}>
            <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        }
      />

      <Note>
        Jobs in the dead-letter queue have exceeded their maximum retry attempts. Review and decide
        whether to retry or permanently delete them.
      </Note>

      <RefreshFailed error={refreshError} />

      <Card>
        <CardHeader className="border-b px-4 py-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <h2 className="text-sm font-semibold">
                {totalDeadLettered} jobs in dead-letter queue
              </h2>
              <Input
                placeholder="Filter by queue..."
                aria-label="Filter by queue"
                value={queueInput}
                onChange={(e) => {
                  setQueueInput(e.target.value);
                  // Selected rows may no longer be in the filtered list.
                  setCheckedJobs(new Set());
                }}
                className="sm:w-48"
              />
            </div>
            {!isLoading && !pastTheEnd && !loadError && jobs && jobs.length > 0 && (
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={selectedJobs.size === jobs.length && jobs.length > 0}
                    onChange={handleSelectAll}
                    aria-label="Select all jobs on this page"
                    className="h-4 w-4 rounded border-gray-300"
                  />
                  <span className="text-sm text-muted-foreground">
                    {selectedJobs.size > 0
                      ? `${selectedJobs.size} selected`
                      : totalDeadLettered > jobs.length
                        ? `Select these ${jobs.length}`
                        : 'Select all'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {queueScoped && !queueFilter && (
                    <span className="text-xs text-muted-foreground">
                      {SCOPED_PURGE_NEEDS_QUEUE}
                    </span>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleRetrySelected}
                    disabled={selectedJobs.size === 0 || retryMutation.isPending}
                  >
                    <RotateCcw className="h-4 w-4" />
                    Retry Selected ({selectedJobs.size})
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => {
                      setPurgeTarget({
                        queue: queueFilter || undefined,
                        count: Math.min(totalDeadLettered, DLQ_PURGE_MAX_LIMIT),
                        total: totalDeadLettered,
                      });
                      setShowPurgeDialog(true);
                    }}
                    disabled={
                      purgeMutation.isPending ||
                      totalDeadLettered < 1 ||
                      (queueScoped && !queueFilter)
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                    Purge All
                  </Button>
                </div>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading || pastTheEnd ? (
            <DataTableLoading rows={5} columns={5} />
          ) : loadError ? (
            <InlineError
              title="Failed to load dead-letter queue"
              error={loadError}
              onRetry={() => refreshAll()}
              isRetrying={isRefreshing}
            />
          ) : !jobs || jobs.length === 0 ? (
            <EmptyState
              title={
                queueFilter
                  ? `No dead-lettered jobs in "${queueFilter}"`
                  : 'Dead-letter queue is empty'
              }
              description={
                queueFilter
                  ? 'The filter is the exact name of a queue. Clear it to see all queues.'
                  : 'No failed jobs requiring attention'
              }
              icon={CheckCircle}
              compact
            />
          ) : (
            <>
              {/* Jobs Table */}
              <DataTable>
                <DataTableHeader>
                  <tr>
                    <DataTableHead className="w-10"></DataTableHead>
                    <DataTableHead>Job ID</DataTableHead>
                    <DataTableHead>Queue / Type</DataTableHead>
                    <DataTableHead>Status</DataTableHead>
                    <DataTableHead>Retries</DataTableHead>
                    <DataTableHead>Error</DataTableHead>
                    <DataTableHead align="right">Actions</DataTableHead>
                  </tr>
                </DataTableHeader>
                <tbody className="divide-y">
                  {jobs.map((job: Job) => (
                    <DataTableRow key={job.id}>
                      <DataTableCell>
                        <input
                          type="checkbox"
                          checked={selectedJobs.has(job.id)}
                          onChange={() => handleToggleSelect(job.id)}
                          aria-label={`Select job ${job.id}`}
                          className="h-4 w-4 rounded border-gray-300"
                        />
                      </DataTableCell>
                      <DataTableCell mono>
                        <div className="flex items-center gap-2">
                          <a
                            href={`/jobs/${job.id}`}
                            className="font-medium hover:text-primary hover:underline"
                          >
                            {formatJobId(job.id, 12)}
                          </a>
                          <CopyButton value={job.id} />
                        </div>
                      </DataTableCell>
                      <DataTableCell>
                        <div className="flex flex-col gap-1">
                          <Badge variant="outline" className="w-fit text-xs whitespace-nowrap">
                            {job.queue}
                          </Badge>
                          {job.job_type && (
                            <span className="text-sm text-muted-foreground">{job.job_type}</span>
                          )}
                        </div>
                      </DataTableCell>
                      <DataTableCell className="whitespace-nowrap">
                        <JobStatusBadge status={job.status} size="sm" />
                      </DataTableCell>
                      <DataTableCell>
                        <div className="flex flex-col">
                          <span className="text-sm">
                            {job.attempt}/{job.max_retries}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {formatRelativeTime(job.created_at)}
                          </span>
                        </div>
                      </DataTableCell>
                      <DataTableCell>
                        {job.error && (
                          <p className="max-w-xs truncate text-xs" title={job.error.message}>
                            {job.error.message}
                          </p>
                        )}
                      </DataTableCell>
                      <DataTableCell align="right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleSingleRetry(job.id)}
                            aria-label={`Retry job ${job.id}`}
                            disabled={retryMutation.isPending}
                            title="Retry job"
                          >
                            <RotateCcw className="h-4 w-4" />
                          </Button>
                          <Button variant="ghost" size="sm" asChild>
                            <a href={`/jobs/${job.id}`}>View</a>
                          </Button>
                        </div>
                      </DataTableCell>
                    </DataTableRow>
                  ))}
                </tbody>
              </DataTable>
              {(page > 1 || listed?.hasMore || totalDeadLettered > DLQ_PAGE_SIZE) && (
                <DataTablePagination
                  currentPage={page}
                  totalPages={totalPages}
                  totalItems={totalDeadLettered}
                  pageSize={DLQ_PAGE_SIZE}
                  onPageChange={changePage}
                  totalExact={dlqStats !== undefined}
                  hasMore={listed?.hasMore}
                  itemCount={jobs.length}
                />
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* Retry Confirmation Dialog */}
      <DangerConfirmDialog
        open={showRetryDialog}
        onOpenChange={(open) => {
          setShowRetryDialog(open);
          if (!open) setSingleRetryJobId(null);
        }}
        onConfirm={handleConfirmRetry}
        title="Retry Failed Jobs"
        description={
          singleRetryJobId
            ? 'This will move the job back to the pending queue for another retry attempt.'
            : `This will move ${selectedJobs.size} job(s) back to their respective queues for another retry attempt.`
        }
        confirmLabel="Retry"
        isLoading={retryMutation.isPending}
      />

      {/* Purge Confirmation Dialog */}
      <DangerConfirmDialog
        open={showPurgeDialog}
        onOpenChange={setShowPurgeDialog}
        onConfirm={() => purgeMutation.mutate(purgeTarget)}
        title="Purge Dead-Letter Queue"
        description={
          purgeTarget.queue
            ? `Permanently delete ALL jobs in the dead-letter queue for "${purgeTarget.queue}"?`
            : 'Permanently delete ALL jobs in the dead-letter queue?'
        }
        confirmText="PURGE"
        confirmLabel="Purge All"
        isLoading={purgeMutation.isPending}
        warnings={[
          'This action cannot be undone',
          `${purgeTarget.count} job(s) will be permanently deleted`,
          ...(purgeTarget.total > DLQ_PURGE_MAX_LIMIT
            ? [`Only ${DLQ_PURGE_MAX_LIMIT} of ${purgeTarget.total} can be purged per request`]
            : []),
          'Job data and history will be lost forever',
        ]}
      />
    </div>
  );
}

export function DeadLetterQueuePage() {
  return (
    <ProtectedPage>
      <DeadLetterQueueContent />
    </ProtectedPage>
  );
}
