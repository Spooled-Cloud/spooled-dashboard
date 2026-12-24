/**
 * Trends Section Component
 *
 * Displays time series charts with user controls for time range,
 * pause/resume, and data management.
 */

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useDashboardTimeseries, type TimeRange } from '@/lib/hooks/useDashboardTimeseries';
import { BacklogTrendChart, WorkerTrendChart, FailureTrendChart } from './charts/TrendCharts';
import { Pause, Play, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import type { DashboardData } from '@/lib/types';

/** Format duration in a human-readable way */
function formatDuration(ms: number): string {
  if (ms < 60000) return `${Math.round(ms / 1000)}s`;
  if (ms < 3600000) return `${Math.round(ms / 60000)}m`;
  const hours = Math.floor(ms / 3600000);
  const minutes = Math.round((ms % 3600000) / 60000);
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
}

interface TrendsSectionProps {
  dashboardData: DashboardData | undefined;
}

const TIME_RANGE_LABELS: Record<TimeRange, string> = {
  '15m': '15 minutes',
  '1h': '1 hour',
  '6h': '6 hours',
};

export function TrendsSection({ dashboardData }: TrendsSectionProps) {
  const {
    backlogTrend,
    workerTrend,
    failureTrend,
    timeRange,
    setTimeRange,
    isPaused,
    pause,
    resume,
    clearHistory,
    sampleInterval,
    pointCount,
    collectedDurationMs,
    expectedDurationMs,
  } = useDashboardTimeseries(dashboardData);

  const drawable = pointCount >= 2;
  const covered = Math.min(collectedDurationMs, expectedDurationMs);

  return (
    <Card>
      <CardHeader className="stack-y-0 flex flex-row flex-wrap items-start justify-between gap-3 pb-4">
        <div>
          <CardTitle>Trends</CardTitle>
          <CardDescription>
            {drawable
              ? `The last ${formatDuration(covered)}, sampled every ${sampleInterval / 1000} s while this page is open${isPaused ? ' · paused' : ''}`
              : `Charts of the backlog, the workers and the failures appear here while this page stays open. A sample is taken every ${sampleInterval / 1000} s.`}
          </CardDescription>
        </div>
        {drawable && (
          <div className="flex items-center gap-2">
            <Select value={timeRange} onValueChange={(v) => setTimeRange(v as TimeRange)}>
              <SelectTrigger className="w-32 lg:h-9" aria-label="Time range">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(TIME_RANGE_LABELS).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              size="icon"
              onClick={isPaused ? resume : pause}
              title={isPaused ? 'Resume sampling' : 'Pause sampling'}
              aria-label={isPaused ? 'Resume sampling' : 'Pause sampling'}
            >
              {isPaused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
            </Button>
            <Button
              variant="outline"
              size="icon"
              onClick={clearHistory}
              title="Clear history"
              aria-label="Clear history"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        )}
      </CardHeader>
      {drawable && (
        <CardContent className="grid gap-6 lg:grid-cols-3">
          <Trend title="Backlog" subtitle="Pending and processing jobs">
            <BacklogTrendChart data={backlogTrend} height={180} />
          </Trend>
          <Trend title="Workers" subtitle="Healthy workers">
            <WorkerTrendChart data={workerTrend} height={180} />
          </Trend>
          <Trend title="Failures" subtitle="Failed in 24h, and dead-lettered now">
            <FailureTrendChart data={failureTrend} height={180} />
          </Trend>
        </CardContent>
      )}
    </Card>
  );
}

function Trend({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <h3 className="text-sm font-medium">{title}</h3>
      <p className="mb-3 text-xs text-muted-foreground">{subtitle}</p>
      {children}
    </div>
  );
}
