import { useState } from 'react';
import { ProtectedPage } from '@/components/providers/ProtectedPage';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { JobStatusBadge } from '@/components/ui/status-badge';
import { DangerConfirmDialog } from '@/components/ui/danger-confirm-dialog';
import { InlineError } from '@/components/ui/inline-error';
import { CopyButton } from '@/components/ui/data-table';
import { SSEIndicator } from '@/components/ui/sse-indicator';
import { Skeleton } from '@/components/ui/skeleton';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { RefreshFailed } from '@/components/ui/refresh-failed';
import { useQueryOutcome } from '@/lib/hooks/useQueryOutcome';
import { isNotFoundAnswer } from '@/lib/query-errors';
import { jobsAPI } from '@/lib/api/jobs';
import { APIError } from '@/lib/api/client';
import { useJobSSE } from '@/lib/hooks/use-sse';
import { queryKeys } from '@/lib/query-client';
import { formatRelativeTime, formatDateTime, formatJobId, formatTimeout } from '@/lib/utils/format';
import { motion, AnimatePresence } from 'framer-motion';
import {
  RefreshCw,
  XCircle,
  CheckCircle,
  Clock,
  AlertCircle,
  Copy,
  CheckCheck,
  ArrowUp,
  Loader2,
  Play,
  Pause,
  Circle,
} from 'lucide-react';
import type { Job } from '@/lib/types';
import type { LucideIcon } from 'lucide-react';
import { buildJobTimeline } from './job-timeline';
import { JobThread } from './JobThread';
import type { TimelineIcon, TimelineVariant } from './job-timeline';
import { toast } from 'sonner';
import { copyText } from '@/lib/utils/clipboard';
import { PRIORITY_ERROR, PRIORITY_MAX, PRIORITY_MIN, parsePriority } from './job-form-utils';

interface JobDetailsContentProps {
  jobId: string;
}

export function JsonDisplay({ data, title }: { data: unknown; title: string }) {
  const [copied, setCopied] = useState(false);

  // Backend payload/result is serde_json::Value. `!data` hid false/0/"" and
  // Object.keys hid [] (and treated a JSON string as character indexes).
  const missing =
    data === undefined ||
    data === null ||
    (typeof data === 'object' && !Array.isArray(data) && Object.keys(data as object).length === 0);
  if (missing) {
    return <div className="text-sm text-muted-foreground">No {title.toLowerCase()} available</div>;
  }

  const jsonString = JSON.stringify(data, null, 2);
  const sizeKB = new TextEncoder().encode(jsonString).length / 1024;
  const isLarge = sizeKB > 50;

  const handleCopy = async () => {
    if (await copyText(jsonString)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } else {
      setCopied(false);
      toast.error('Could not copy to the clipboard', {
        description: 'Select the text and copy it manually.',
      });
    }
  };

  return (
    <div className="relative">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h4 className="text-sm font-medium">{title}</h4>
          <span className="text-xs text-muted-foreground">({sizeKB.toFixed(1)} KB)</span>
          {isLarge && (
            <Badge
              variant="outline"
              className="border-status-warning text-xs text-status-warning-foreground"
            >
              Large payload
            </Badge>
          )}
        </div>
        <Button variant="ghost" size="sm" onClick={handleCopy}>
          {copied ? (
            <>
              <CheckCheck className="h-3 w-3" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              Copy
            </>
          )}
        </Button>
      </div>
      <pre className={`overflow-x-auto rounded-lg border p-4 text-xs ${isLarge ? 'max-h-96' : ''}`}>
        <code className="font-mono">{jsonString}</code>
      </pre>
    </div>
  );
}

const TIMELINE_ICONS: Record<TimelineIcon, LucideIcon> = {
  created: Clock,
  scheduled: Pause,
  started: Play,
  completed: CheckCircle,
  cancelled: XCircle,
  failed: AlertCircle,
  retry: RefreshCw,
  event: Circle,
};

const TIMELINE_COLORS: Record<TimelineVariant, string> = {
  default: 'text-primary',
  success: 'bg-emerald-500/10 text-emerald-600',
  danger: 'bg-red-500/10 text-red-600',
  warning: 'bg-amber-500/10 text-amber-600',
};

/** The backend's default page of `GET /jobs/{id}/history` (it allows up to 500). */
const HISTORY_PAGE_LIMIT = 100;

function absoluteTime(value: string): string | undefined {
  try {
    return formatDateTime(value);
  } catch {
    return undefined;
  }
}

/**
 * The job's recorded events (`GET /jobs/{id}/history`): what happened, when, on which worker,
 * with a line about the details. The history is a nice-to-have: a backend that predates the
 * route (404), an empty history or any other failure falls back, without an error, to the
 * timeline derived from the job's own fields.
 */
function useJobTimeline(job: Job) {
  const isTerminal = ['completed', 'cancelled', 'deadletter'].includes(job.status);

  const { data, isError, error } = useQuery({
    // Status and attempt in the key: a new state is a new history to read, and the previous
    // rows stay on screen meanwhile. It sits under `jobs`, so realtime events refresh it too.
    queryKey: queryKeys.jobs.history(job.id, `${job.status}:${job.attempt}`),
    queryFn: async ({ signal }) => {
      try {
        return await jobsAPI.getHistory(job.id, { limit: HISTORY_PAGE_LIMIT }, { signal });
      } catch (err) {
        if (err instanceof APIError && err.isNotFound()) return null;
        throw err;
      }
    },
    placeholderData: (previous) => previous,
    retry: false,
    staleTime: 15_000,
    refetchInterval: isTerminal ? false : 10_000,
  });

  const events = buildJobTimeline(job, data?.events);
  const truncated = Boolean(data && (data.hasMore ?? data.events.length >= HISTORY_PAGE_LIMIT));
  const historyFailed = isError && !(error instanceof APIError && error.isNotFound());
  return { events, truncated, historyFailed };
}

/** More events than this are a list, not a line. */
const MAX_KNOTS = 24;

function JobLifeline({ job }: { job: Job }) {
  const { events } = useJobTimeline(job);
  return events.length <= MAX_KNOTS ? <JobThread job={job} timeline={events} /> : null;
}

function JobTimeline({ job }: { job: Job }) {
  const { events, truncated, historyFailed } = useJobTimeline(job);

  return (
    <div className="stack-y-3" data-testid="job-timeline">
      {events.map((event, idx) => {
        const Icon = TIMELINE_ICONS[event.icon];
        return (
          <motion.div
            key={event.key}
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: Math.min(idx, 10) * 0.05 }}
            className="flex gap-3"
          >
            <div className="flex flex-col items-center">
              <div
                className={`rounded-full p-1.5 ${
                  event.active
                    ? TIMELINE_COLORS[event.variant || 'default']
                    : 'bg-muted text-muted-foreground'
                }`}
              >
                <Icon className="h-3 w-3" />
              </div>
              {idx < events.length - 1 && <div className="mt-1 min-h-6 w-px flex-1 bg-border" />}
            </div>
            <div className="min-w-0 flex-1 pb-2">
              <p className="text-sm font-medium">{event.label}</p>
              <p className="text-xs text-muted-foreground" title={absoluteTime(event.time)}>
                {formatRelativeTime(event.time)}
                {event.workerId && (
                  <>
                    {' · worker '}
                    <a
                      href={`/workers/${encodeURIComponent(event.workerId)}`}
                      className="font-mono hover:text-primary hover:underline"
                      title={event.workerId}
                    >
                      {formatJobId(event.workerId, 12)}
                    </a>
                  </>
                )}
              </p>
              {event.summary && (
                <p className="mt-0.5 text-xs break-words text-muted-foreground">{event.summary}</p>
              )}
            </div>
          </motion.div>
        );
      })}
      {truncated && (
        <p className="text-xs text-muted-foreground">
          Showing the first {HISTORY_PAGE_LIMIT} recorded events.
        </p>
      )}
      {historyFailed && (
        <p className="text-xs text-muted-foreground">
          Recorded events could not be loaded; showing what the job itself reports.
        </p>
      )}
    </div>
  );
}

function JobDependenciesPanel({ jobId }: { jobId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ['job-dependencies', jobId],
    queryFn: ({ signal }) => jobsAPI.getDependencies(jobId, { signal }),
    retry: false,
    staleTime: 30000,
  });

  if (isLoading) {
    return <Skeleton className="h-24" />;
  }

  if (!data) {
    return null; // Hide if no dependencies
  }

  const dependencies = data.dependencies ?? [];
  const dependents = data.dependents ?? [];

  if (dependencies.length === 0 && dependents.length === 0) {
    return null;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Dependencies</CardTitle>
      </CardHeader>
      <CardContent className="stack-y-4">
        {dependencies.length > 0 && (
          <div>
            <p className="mb-2 text-sm text-muted-foreground">Depends on ({dependencies.length})</p>
            <div className="flex flex-wrap gap-1">
              {dependencies.map((dep) => (
                <a
                  key={dep.job_id}
                  href={`/jobs/${dep.job_id}`}
                  className="inline-flex items-center gap-1 rounded bg-muted px-2 py-1 font-mono text-xs"
                >
                  {formatJobId(dep.job_id, 8)}
                  <JobStatusBadge status={dep.status as Job['status']} size="sm" />
                </a>
              ))}
            </div>
          </div>
        )}
        {dependents.length > 0 && (
          <div>
            <p className="mb-2 text-sm text-muted-foreground">Dependents ({dependents.length})</p>
            <div className="flex flex-wrap gap-1">
              {dependents.map((dep) => (
                <a
                  key={dep.job_id}
                  href={`/jobs/${dep.job_id}`}
                  className="inline-flex items-center gap-1 rounded bg-muted px-2 py-1 font-mono text-xs"
                >
                  {formatJobId(dep.job_id, 8)}
                  <JobStatusBadge status={dep.status as Job['status']} size="sm" />
                </a>
              ))}
            </div>
          </div>
        )}
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">All dependencies met:</span>
          {data.dependencies_met ? (
            <Badge variant="outline" className="text-status-completed-foreground">
              <CheckCircle className="mr-1 h-3 w-3" />
              Yes
            </Badge>
          ) : (
            <Badge
              variant="outline"
              className="border-status-warning text-status-warning-foreground"
            >
              <Clock className="mr-1 h-3 w-3" />
              Waiting
            </Badge>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function JobDetailsContent({ jobId }: JobDetailsContentProps) {
  const queryClient = useQueryClient();
  // What is typed; null shows the job's own priority.
  const [newPriority, setNewPriority] = useState<string | null>(null);
  const [showCancelDialog, setShowCancelDialog] = useState(false);

  const {
    data: job,
    isLoading: isPendingLoad,
    error,
    refetch,
    isFetching,
    errorUpdateCount,
  } = useQuery({
    queryKey: queryKeys.jobs.detail(jobId),
    queryFn: ({ signal }) => jobsAPI.get(jobId, { signal }),
    refetchInterval: (query) => {
      if (isNotFoundAnswer(query.state.error)) return false;
      const jobData = query.state.data as Job | undefined;
      if (!jobData) return 5000;
      if (['completed', 'cancelled', 'deadletter'].includes(jobData.status)) {
        return false;
      }
      // With SSE connected, poll less frequently as backup
      return sseConnected ? 30000 : jobData.status === 'processing' ? 3000 : 10000;
    },
  });

  const { loadError, refreshError, isLoading } = useQueryOutcome({
    data: job,
    error,
    isLoading: isPendingLoad,
    errorUpdateCount,
  });

  // SSE for real-time updates (only for non-terminal states)
  const isTerminalState = job && ['completed', 'cancelled', 'deadletter'].includes(job.status);
  const {
    isConnected: sseConnected,
    isConnecting: sseConnecting,
    error: sseError,
    reconnect: sseReconnect,
  } = useJobSSE(jobId, {
    enabled: job !== undefined && !isTerminalState,
    onEvent: (event) => {
      // Refetch job data when we receive an update
      if (
        event.type === 'job_status_changed' ||
        event.type === 'job_completed' ||
        event.type === 'job_failed'
      ) {
        queryClient.invalidateQueries({ queryKey: queryKeys.jobs.detail(jobId) });
      }
    },
  });

  const retryMutation = useMutation({
    mutationFn: () => jobsAPI.retry(jobId),
    onSuccess: () => {
      toast.success('Job queued for retry', {
        description: 'Job has been reset and will be processed again',
      });
      queryClient.invalidateQueries({ queryKey: queryKeys.jobs.detail(jobId) });
    },
    onError: (error) => {
      toast.error('Failed to retry job', {
        description: error instanceof Error ? error.message : 'An error occurred',
      });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => jobsAPI.cancel(jobId),
    onSuccess: () => {
      toast.success('Job cancelled');
      queryClient.invalidateQueries({ queryKey: queryKeys.jobs.detail(jobId) });
      setShowCancelDialog(false);
    },
    onError: (error) => {
      toast.error('Failed to cancel job', {
        description: error instanceof Error ? error.message : 'An error occurred',
      });
    },
  });

  const boostPriorityMutation = useMutation({
    mutationFn: (priority: number) => jobsAPI.boostPriority(jobId, priority),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.jobs.detail(jobId) });
      toast.success('Priority updated', {
        description: `Changed from ${data.old_priority} to ${data.new_priority}`,
      });
      setNewPriority(null);
    },
    onError: (error) => {
      toast.error('Failed to update priority', {
        description: error instanceof Error ? error.message : 'An error occurred',
      });
    },
  });

  const canRetry = job?.status === 'deadletter';
  const canCancel = job?.status === 'pending' || job?.status === 'scheduled';
  const wantedPriority = newPriority === null ? null : parsePriority(newPriority);
  const canBoostPriority = job?.status === 'pending' || job?.status === 'scheduled';

  if (isLoading) {
    return (
      <div className="stack-y-6">
        <Skeleton className="h-20 w-full" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="stack-y-6 lg:col-span-2">
            <Skeleton className="h-64 w-full" />
            <Skeleton className="h-48 w-full" />
          </div>
          <div className="stack-y-6">
            <Skeleton className="h-48 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        </div>
      </div>
    );
  }

  if (loadError || !job) {
    return (
      <InlineError
        title="Failed to load job"
        error={loadError || 'Job not found'}
        onRetry={() => refetch()}
      />
    );
  }

  return (
    <div className="stack-y-6">
      <PageHeader
        title="Job Details"
        backHref="/jobs"
        backLabel="Back to Jobs"
        actions={
          <>
            {!isTerminalState && (
              <SSEIndicator
                isConnected={sseConnected}
                isConnecting={sseConnecting}
                error={sseError}
                onReconnect={sseReconnect}
              />
            )}
            <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
              <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            {canRetry && (
              <Button
                size="sm"
                onClick={() => retryMutation.mutate()}
                disabled={retryMutation.isPending}
              >
                {retryMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )}
                Retry
              </Button>
            )}
            {canCancel && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowCancelDialog(true)}
                disabled={cancelMutation.isPending}
              >
                <XCircle className="h-4 w-4" />
                Cancel
              </Button>
            )}
          </>
        }
      >
        <div className="mt-1 flex items-center gap-2">
          <span className="font-mono text-sm text-muted-foreground">{formatJobId(job.id)}</span>
          <CopyButton value={job.id} />
        </div>
      </PageHeader>

      <RefreshFailed error={refreshError} />

      <JobLifeline job={job} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="stack-y-6 lg:col-span-2">
          {/* Overview Card */}
          <Card>
            <CardHeader>
              <CardTitle>Overview</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Status</p>
                  <div className="mt-1">
                    <JobStatusBadge status={job.status} />
                  </div>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Queue</p>
                  <Badge variant="outline" className="mt-1">
                    {job.queue}
                  </Badge>
                </div>
                {job.job_type && (
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Job Type</p>
                    <p className="mt-1 text-sm font-medium">{job.job_type}</p>
                  </div>
                )}
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Priority</p>
                  <p className="mt-1 text-lg font-semibold">{job.priority}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Retries</p>
                  <p className="mt-1 text-lg font-semibold">
                    {job.attempt}{' '}
                    <span className="text-sm font-normal text-muted-foreground">
                      / {job.max_retries}
                    </span>
                  </p>
                </div>
                {!!job.timeout_ms && (
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Timeout</p>
                    <p className="mt-1 text-sm font-medium">{formatTimeout(job.timeout_ms)}</p>
                  </div>
                )}
                {job.workflow_id && (
                  <div className="col-span-2">
                    <p className="text-xs font-medium text-muted-foreground">Workflow ID</p>
                    <a
                      href={`/workflows/${job.workflow_id}`}
                      className="mt-1 inline-flex items-center gap-1 font-mono text-sm font-medium hover:text-primary"
                    >
                      {formatJobId(job.workflow_id, 16)}
                      <CopyButton value={job.workflow_id} />
                    </a>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Error Details */}
          <AnimatePresence>
            {job.error && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
              >
                <Card>
                  <CardHeader>
                    <CardTitle className="text-status-failed-text">Error Details</CardTitle>
                  </CardHeader>
                  <CardContent className="stack-y-3">
                    <div>
                      <p className="text-xs font-medium text-muted-foreground">Type</p>
                      <p className="mt-1 font-mono text-sm font-medium">{job.error.type}</p>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-muted-foreground">Message</p>
                      <p className="mt-1 text-sm font-medium">{job.error.message}</p>
                    </div>
                    {job.error.stack && (
                      <div>
                        <p className="mb-2 text-xs font-medium text-muted-foreground">
                          Stack Trace
                        </p>
                        <pre className="overflow-x-auto rounded-lg border p-3 text-xs">
                          <code className="font-mono">{job.error.stack}</code>
                        </pre>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Payload */}
          <Card>
            <CardHeader>
              <CardTitle>Payload</CardTitle>
            </CardHeader>
            <CardContent>
              <JsonDisplay data={job.payload} title="Payload" />
            </CardContent>
          </Card>

          {/* Result */}
          {job.result != null && (
            <Card>
              <CardHeader>
                <CardTitle>Result</CardTitle>
              </CardHeader>
              <CardContent>
                <JsonDisplay data={job.result} title="Result" />
              </CardContent>
            </Card>
          )}

          {/* Metadata */}
          {job.metadata && Object.keys(job.metadata).length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Metadata / Tags</CardTitle>
              </CardHeader>
              <CardContent>
                <JsonDisplay data={job.metadata as Record<string, unknown>} title="Metadata" />
              </CardContent>
            </Card>
          )}
        </div>

        <div className="stack-y-6">
          {/* Timeline */}
          <Card>
            <CardHeader>
              <CardTitle>Timeline</CardTitle>
            </CardHeader>
            <CardContent>
              <JobTimeline job={job} />
            </CardContent>
          </Card>

          {/* Dependencies */}
          <JobDependenciesPanel jobId={jobId} />

          {/* Actions */}
          <Card>
            <CardHeader>
              <CardTitle>Actions</CardTitle>
            </CardHeader>
            <CardContent className="stack-y-3">
              {canBoostPriority && (
                <div className="stack-y-2 border-b pb-3">
                  <p className="text-sm font-medium">Boost Priority</p>
                  <div className="flex gap-2">
                    <Input
                      type="number"
                      aria-label="New priority"
                      min={PRIORITY_MIN}
                      max={PRIORITY_MAX}
                      value={newPriority ?? job.priority}
                      onChange={(e) => setNewPriority(e.target.value)}
                      className="w-20"
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        if (wantedPriority !== null) boostPriorityMutation.mutate(wantedPriority);
                      }}
                      disabled={
                        boostPriorityMutation.isPending ||
                        wantedPriority === null ||
                        wantedPriority === job.priority
                      }
                    >
                      {boostPriorityMutation.isPending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <ArrowUp className="h-4 w-4" />
                      )}
                      Update
                    </Button>
                  </div>
                  {newPriority !== null && wantedPriority === null && (
                    <p className="text-xs text-muted-foreground">{PRIORITY_ERROR}</p>
                  )}
                </div>
              )}
              {canRetry && (
                <Button
                  variant="outline"
                  className="w-full justify-start"
                  onClick={() => retryMutation.mutate()}
                  disabled={retryMutation.isPending}
                >
                  <RefreshCw className="h-4 w-4" />
                  Retry Job
                </Button>
              )}
              {canCancel && (
                <Button
                  variant="outline"
                  className="w-full justify-start"
                  onClick={() => setShowCancelDialog(true)}
                  disabled={cancelMutation.isPending}
                >
                  <XCircle className="h-4 w-4" />
                  Cancel Job
                </Button>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Cancel Confirmation */}
      <DangerConfirmDialog
        open={showCancelDialog}
        onOpenChange={setShowCancelDialog}
        onConfirm={() => cancelMutation.mutate()}
        title="Cancel Job"
        description="Are you sure you want to cancel this job? This action cannot be undone."
        confirmLabel="Cancel Job"
        isLoading={cancelMutation.isPending}
        warnings={['Job will be marked as cancelled', 'Any pending retries will be stopped']}
      />
    </div>
  );
}

export function JobDetailsPage({ jobId }: { jobId: string }) {
  return (
    <ProtectedPage>
      <JobDetailsContent jobId={jobId} />
    </ProtectedPage>
  );
}
