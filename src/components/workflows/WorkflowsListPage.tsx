import { useEffect, useState } from 'react';
import { ProtectedPage } from '@/components/providers/ProtectedPage';
import { FeatureGate } from '@/components/providers/FeatureGate';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Note } from '@/components/ui/panel';
import { PageHeader } from '@/components/ui/page-header';
import { Badge } from '@/components/ui/badge';
import { DataTablePagination } from '@/components/ui/data-table';
import { Skeleton } from '@/components/ui/skeleton';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { RefreshFailed } from '@/components/ui/refresh-failed';
import { useQueryOutcome } from '@/lib/hooks/useQueryOutcome';
import {
  workflowsAPI,
  canCancelWorkflow,
  getWorkflowStatusInfo,
  workflowListPollInterval,
  WORKFLOWS_PAGE_SIZE,
} from '@/lib/api/workflows';
import { queryKeys } from '@/lib/query-client';
import { formatRelativeTime } from '@/lib/utils/format';
import {
  RefreshCw,
  GitBranch,
  XCircle,
  ChevronRight,
  Clock,
  CheckCircle,
  AlertCircle,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import { toast } from 'sonner';
import { CreateWorkflowDialog } from './CreateWorkflowDialog';
import type { WorkflowSummary } from '@/lib/types';

function WorkflowStatusBadge({ status }: { status: WorkflowSummary['status'] }) {
  const info = getWorkflowStatusInfo(status);

  const Icon =
    {
      pending: Clock,
      running: Loader2,
      completed: CheckCircle,
      failed: AlertCircle,
      cancelled: XCircle,
    }[status] || Clock;

  return (
    <Badge variant="outline" className={`${info.color} border-current`}>
      <Icon className={`mr-1 h-3 w-3 ${status === 'running' ? 'animate-spin' : ''}`} />
      {info.label}
    </Badge>
  );
}

function WorkflowProgress({ workflow }: { workflow: WorkflowSummary }) {
  const total = workflow.total_jobs ?? 0;
  const completed = workflow.completed_jobs ?? 0;
  const failed = workflow.failed_jobs ?? 0;
  const progressPercent = workflow.progress_percent ?? 0;

  if (total === 0) {
    return (
      <div className="w-full">
        <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
          <span>0 jobs</span>
          <span>0%</span>
        </div>
        <div className="flex h-2 w-full overflow-hidden rounded-full bg-gray-200" />
      </div>
    );
  }

  const successPercent = (completed / total) * 100;
  const failedPercent = (failed / total) * 100;
  const restPercent = Math.max(0, 100 - successPercent - failedPercent);
  // The list has no count of cancelled steps. The rest is under way only while the workflow
  // runs; in a cancelled one it was cancelled.
  const restColor =
    workflow.status === 'running'
      ? 'bg-blue-500'
      : workflow.status === 'cancelled'
        ? 'bg-orange-500'
        : 'bg-transparent';

  return (
    <div className="w-full">
      <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
        <span>
          {completed} of {total} jobs completed
        </span>
        <span>{Math.round(progressPercent)}%</span>
      </div>
      <div className="flex h-2 w-full overflow-hidden rounded-full bg-gray-200">
        <div
          className="h-full bg-green-500 transition-all"
          style={{ width: `${successPercent}%` }}
        />
        <div
          className={`h-full transition-all ${restColor}`}
          style={{ width: `${restPercent}%` }}
          data-testid={`workflow-rest-${workflow.id}`}
        />
        <div className="h-full bg-red-500 transition-all" style={{ width: `${failedPercent}%` }} />
      </div>
    </div>
  );
}

function WorkflowsListContent() {
  const queryClient = useQueryClient();

  const [page, setPage] = useState(1);

  const {
    data: listed,
    isLoading: isPendingLoad,
    error,
    refetch,
    errorUpdateCount,
  } = useQuery({
    queryKey: queryKeys.workflows.list({ page }),
    queryFn: ({ signal }) => workflowsAPI.listPage(page, { signal }),
    // A pending workflow stays pending until a job starts. Without this poll
    // the open list never leaves the status it first loaded.
    refetchInterval: (query) => workflowListPollInterval(query.state.data?.workflows),
  });
  const workflows = listed?.workflows;
  const { loadError, refreshError, isLoading } = useQueryOutcome({
    data: listed,
    error,
    isLoading: isPendingLoad,
    errorUpdateCount,
  });

  // Old workflows are removed after the retention time: a later page can become empty.
  const pastTheEnd = page > 1 && workflows?.length === 0;
  useEffect(() => {
    if (pastTheEnd) setPage((current) => Math.max(1, current - 1));
  }, [pastTheEnd, page]);

  const cancelMutation = useMutation({
    mutationFn: (id: string) => workflowsAPI.cancel(id),
    onSuccess: () => {
      toast.success('Workflow cancelled');
      queryClient.invalidateQueries({ queryKey: queryKeys.workflows.all });
    },
    onError: (error) => {
      toast.error('Failed to cancel workflow', {
        description: error instanceof Error ? error.message : 'An error occurred',
      });
    },
  });

  const retryMutation = useMutation({
    mutationFn: (id: string) => workflowsAPI.retry(id),
    onSuccess: () => {
      toast.success('Workflow retry started');
      queryClient.invalidateQueries({ queryKey: queryKeys.workflows.all });
    },
    onError: (error) => {
      toast.error('Failed to retry workflow', {
        description: error instanceof Error ? error.message : 'An error occurred',
      });
    },
  });

  const handleCancel = (workflow: WorkflowSummary) => {
    if (confirm(`Cancel workflow "${workflow.name}"? All pending jobs will be cancelled.`)) {
      cancelMutation.mutate(workflow.id);
    }
  };

  const handleRetry = (workflow: WorkflowSummary) => {
    if (confirm(`Retry failed jobs in workflow "${workflow.name}"?`)) {
      retryMutation.mutate(workflow.id);
    }
  };

  return (
    <div className="stack-y-6">
      <PageHeader
        title="Workflows"
        description="Manage job workflows with dependencies"
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              <RefreshCw className="h-4 w-4" />
              Refresh
            </Button>
            <CreateWorkflowDialog
              onSuccess={() => {
                refetch();
              }}
            />
          </>
        }
      />

      <Note>
        Workflows allow you to define job dependencies and execute jobs in the correct order.
      </Note>

      <RefreshFailed error={refreshError} />

      {/* Workflows List */}
      <Card>
        <CardContent className="p-0">
          {isLoading || pastTheEnd ? (
            <div className="stack-y-3 p-4">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-32 w-full" />
              ))}
            </div>
          ) : loadError ? (
            <div className="p-8 text-center">
              <p className="text-destructive">Failed to load workflows</p>
              <p className="mt-1 text-sm text-muted-foreground">{loadError.message}</p>
            </div>
          ) : !workflows || workflows.length === 0 ? (
            <div className="p-8 text-center text-muted-foreground">
              <GitBranch className="mx-auto mb-3 h-12 w-12 opacity-50" />
              <p className="mb-1 text-lg font-medium">No workflows found</p>
              <p className="text-sm">Create your first workflow to orchestrate dependent jobs</p>
            </div>
          ) : (
            <div className="divide-y">
              {workflows.map((workflow) => (
                <div key={workflow.id} className="px-5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                    <div className="min-w-0 flex-1 basis-72">
                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={`/workflows/${workflow.id}`}
                          className="font-semibold break-all transition-colors hover:text-primary"
                        >
                          {workflow.name}
                        </a>
                        <WorkflowStatusBadge status={workflow.status} />
                      </div>

                      {workflow.description && (
                        <p className="text-sm text-muted-foreground">{workflow.description}</p>
                      )}

                      <div className="my-1.5 max-w-md">
                        <WorkflowProgress workflow={workflow} />
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                        <span>{workflow.total_jobs ?? 0} jobs</span>
                        <span>Created {formatRelativeTime(workflow.created_at)}</span>
                        {workflow.started_at && (
                          <span>Started {formatRelativeTime(workflow.started_at)}</span>
                        )}
                        {workflow.completed_at && (
                          <span>Completed {formatRelativeTime(workflow.completed_at)}</span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {canCancelWorkflow(workflow.status) && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleCancel(workflow)}
                          disabled={cancelMutation.isPending}
                        >
                          <XCircle className="h-4 w-4" />
                          Cancel
                        </Button>
                      )}
                      {workflow.status === 'failed' && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleRetry(workflow)}
                          disabled={retryMutation.isPending}
                        >
                          <RotateCcw className="h-4 w-4" />
                          Retry
                        </Button>
                      )}
                      <Button variant="ghost" size="sm" asChild>
                        <a href={`/workflows/${workflow.id}`} aria-label={`Open ${workflow.name}`}>
                          <ChevronRight className="h-4 w-4" />
                        </a>
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
              {(page > 1 || listed?.hasMore) && (
                <DataTablePagination
                  currentPage={page}
                  totalPages={page}
                  totalItems={workflows.length}
                  pageSize={WORKFLOWS_PAGE_SIZE}
                  onPageChange={setPage}
                  totalExact={false}
                  hasMore={listed?.hasMore}
                  itemCount={workflows.length}
                />
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export function WorkflowsListPage() {
  return (
    <ProtectedPage>
      <FeatureGate feature="workflows">
        <WorkflowsListContent />
      </FeatureGate>
    </ProtectedPage>
  );
}
