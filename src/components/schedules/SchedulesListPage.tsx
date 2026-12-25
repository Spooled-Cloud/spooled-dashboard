import { ProtectedPage } from '@/components/providers/ProtectedPage';
import { FeatureGate } from '@/components/providers/FeatureGate';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Fact } from '@/components/ui/panel';
import { PageHeader } from '@/components/ui/page-header';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { RefreshFailed } from '@/components/ui/refresh-failed';
import { useQueryOutcome } from '@/lib/hooks/useQueryOutcome';
import { schedulesAPI } from '@/lib/api/schedules';
import { EmptyState } from '@/components/ui/empty-state';
import { RunsAheadPanel } from '@/components/thread/RunsAheadPanel';
import { queryKeys } from '@/lib/query-client';
import { formatRelativeTime } from '@/lib/utils/format';
import { RefreshCw, Play, Pause, Trash2, CheckCircle, XCircle, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { CreateScheduleDialog } from './CreateScheduleDialog';
import type { Schedule } from '@/lib/types';

function ScheduleStatusBadge({
  enabled,
  lastStatus,
}: {
  enabled: boolean;
  lastStatus?: Schedule['last_run_status'];
}) {
  if (!enabled) {
    return (
      <Badge variant="outline" className="text-status-paused-foreground">
        <Pause className="mr-1 h-3 w-3" />
        Paused
      </Badge>
    );
  }
  if (lastStatus === 'failed') {
    return (
      <Badge variant="outline" className="text-status-failed-text">
        <XCircle className="mr-1 h-3 w-3" />
        Last Run Failed
      </Badge>
    );
  }
  if (lastStatus === 'running') {
    return (
      <Badge variant="outline" className="text-status-processing-text">
        <Loader2 className="mr-1 h-3 w-3" />
        Running
      </Badge>
    );
  }
  if (lastStatus === 'success') {
    return (
      <Badge variant="outline" className="text-status-completed-foreground">
        <CheckCircle className="mr-1 h-3 w-3" />
        Active
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="text-status-scheduled-foreground">
      Active
    </Badge>
  );
}

function SchedulesListContent() {
  const queryClient = useQueryClient();

  const {
    data: schedules,
    isLoading: isPendingLoad,
    error,
    refetch,
    errorUpdateCount,
  } = useQuery({
    queryKey: queryKeys.schedules.list(),
    queryFn: ({ signal }) => schedulesAPI.list({ signal }),
    refetchInterval: 30000,
  });
  const { loadError, refreshError, isLoading } = useQueryOutcome({
    data: schedules,
    error,
    isLoading: isPendingLoad,
    errorUpdateCount,
  });

  const resumeMutation = useMutation({
    mutationFn: (id: string) => schedulesAPI.resume(id),
    onSuccess: () => {
      toast.success('Schedule resumed', { description: 'Schedule is now active' });
      queryClient.invalidateQueries({ queryKey: queryKeys.schedules.all });
    },
    onError: (error) => {
      toast.error('Failed to resume schedule', {
        description: error instanceof Error ? error.message : 'An error occurred',
      });
    },
  });

  const pauseMutation = useMutation({
    mutationFn: (id: string) => schedulesAPI.pause(id),
    onSuccess: () => {
      toast.success('Schedule paused', { description: 'Schedule will not trigger until resumed' });
      queryClient.invalidateQueries({ queryKey: queryKeys.schedules.all });
    },
    onError: (error) => {
      toast.error('Failed to pause schedule', {
        description: error instanceof Error ? error.message : 'An error occurred',
      });
    },
  });

  const triggerMutation = useMutation({
    mutationFn: (id: string) => schedulesAPI.trigger(id),
    onSuccess: (data) => {
      toast.success('Schedule triggered!', {
        description: `Job ID: ${data.job_id}`,
      });
      queryClient.invalidateQueries({ queryKey: queryKeys.schedules.all });
    },
    onError: (error) => {
      toast.error('Failed to trigger schedule', {
        description: error instanceof Error ? error.message : 'An error occurred',
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => schedulesAPI.delete(id),
    onSuccess: () => {
      toast.success('Schedule deleted');
      queryClient.invalidateQueries({ queryKey: queryKeys.schedules.all });
    },
    onError: (error) => {
      toast.error('Failed to delete schedule', {
        description: error instanceof Error ? error.message : 'An error occurred',
      });
    },
  });

  const handleTogglePaused = (schedule: Schedule) => {
    if (schedule.enabled) {
      pauseMutation.mutate(schedule.id);
    } else {
      resumeMutation.mutate(schedule.id);
    }
  };

  const handleTrigger = (schedule: Schedule) => {
    if (
      confirm(
        `Manually trigger schedule "${schedule.name}"? This will create a new job immediately.`
      )
    ) {
      triggerMutation.mutate(schedule.id);
    }
  };

  const handleDelete = (schedule: Schedule) => {
    if (confirm(`Delete schedule "${schedule.name}"? This action cannot be undone.`)) {
      deleteMutation.mutate(schedule.id);
    }
  };

  return (
    <div className="stack-y-6">
      <PageHeader
        title="Schedules"
        description="Manage cron-based job schedules"
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              <RefreshCw className="h-4 w-4" />
              Refresh
            </Button>
            <CreateScheduleDialog
              onSuccess={() => {
                refetch();
              }}
            />
          </>
        }
      />

      <RefreshFailed error={refreshError} />

      {schedules && <RunsAheadPanel schedules={schedules} />}

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="stack-y-3 p-4">
              {[1, 2, 3, 4, 5].map((i) => (
                <Skeleton key={i} className="h-24 w-full" />
              ))}
            </div>
          ) : loadError ? (
            <div className="p-8 text-center">
              <p className="text-destructive">Failed to load schedules</p>
              <p className="mt-1 text-sm text-muted-foreground">{loadError.message}</p>
            </div>
          ) : !schedules || schedules.length === 0 ? (
            <EmptyState
              title="No schedules found"
              description="Create your first schedule to automate job creation"
            />
          ) : (
            <div className="divide-y">
              {schedules.map((schedule) => (
                <div key={schedule.id} className="px-5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                    <div className="min-w-0 flex-1 basis-72">
                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={`/schedules/${schedule.id}`}
                          className="font-semibold break-all hover:text-primary"
                        >
                          {schedule.name}
                        </a>
                        <ScheduleStatusBadge
                          enabled={schedule.enabled}
                          lastStatus={schedule.last_run_status}
                        />
                      </div>

                      {schedule.description && (
                        <p className="text-sm text-muted-foreground">{schedule.description}</p>
                      )}

                      <div className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
                        <Fact label="Cron">
                          <span className="font-mono">{schedule.cron_expression}</span>
                        </Fact>
                        <Fact label="Queue">
                          <Badge variant="outline" className="text-xs">
                            {schedule.queue}
                          </Badge>
                        </Fact>
                        {schedule.job_type && <Fact label="Job Type">{schedule.job_type}</Fact>}
                        <Fact label="Timezone">{schedule.timezone}</Fact>
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                        {schedule.last_run && (
                          <span>Last run {formatRelativeTime(schedule.last_run)}</span>
                        )}
                        {schedule.enabled && schedule.next_run && (
                          <span>Next run {formatRelativeTime(schedule.next_run)}</span>
                        )}
                        <span>Created {formatRelativeTime(schedule.created_at)}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleTrigger(schedule)}
                        disabled={triggerMutation.isPending}
                      >
                        <Play className="h-4 w-4" />
                        Run Now
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleTogglePaused(schedule)}
                        disabled={resumeMutation.isPending || pauseMutation.isPending}
                      >
                        {schedule.enabled ? (
                          <>
                            <Pause className="h-4 w-4" />
                            Pause
                          </>
                        ) : (
                          <>
                            <Play className="h-4 w-4" />
                            Resume
                          </>
                        )}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="text-muted-foreground hover:text-status-failed-text"
                        onClick={() => handleDelete(schedule)}
                        aria-label={`Delete schedule ${schedule.name}`}
                        disabled={deleteMutation.isPending}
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
    </div>
  );
}

export function SchedulesListPage() {
  return (
    <ProtectedPage>
      <FeatureGate feature="schedules">
        <SchedulesListContent />
      </FeatureGate>
    </ProtectedPage>
  );
}
