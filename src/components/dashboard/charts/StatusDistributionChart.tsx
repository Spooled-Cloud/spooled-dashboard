import type { JobStatus } from '@/lib/types';
import { cn } from '@/lib/utils/cn';

interface StatusDistributionChartProps {
  data?: Partial<Record<JobStatus, number>>;
}

/** In the order a job goes through them, so that the bar reads from done to lost. */
const STATUSES: { status: JobStatus; label: string; fill: string }[] = [
  { status: 'completed', label: 'Completed', fill: 'bg-status-completed' },
  { status: 'processing', label: 'Processing', fill: 'bg-status-processing' },
  { status: 'pending', label: 'Pending', fill: 'bg-status-pending' },
  { status: 'scheduled', label: 'Scheduled', fill: 'bg-status-scheduled/50' },
  { status: 'cancelled', label: 'Cancelled', fill: 'bg-status-canceled' },
  { status: 'failed', label: 'Failed', fill: 'bg-status-degraded' },
  { status: 'deadletter', label: 'Dead letter', fill: 'bg-status-failed' },
];

/** 0.4 % is not 0 %. */
function share(value: number, total: number): string {
  const percent = (value / total) * 100;
  return percent < 1 ? '< 1 %' : `${Math.round(percent)} %`;
}

export function StatusDistributionChart({ data }: StatusDistributionChartProps) {
  const rows = STATUSES.map((entry) => ({ ...entry, value: data?.[entry.status] ?? 0 })).filter(
    (row) => row.value > 0
  );
  const total = rows.reduce((sum, row) => sum + row.value, 0);

  if (total === 0) {
    return (
      <div className="py-6 text-center text-muted-foreground">
        <p className="text-sm">No status data available</p>
        <p className="text-xs">Job status distribution will appear here</p>
      </div>
    );
  }

  return (
    <div>
      <div className="flex h-3 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
        {rows.map((row) => (
          <div
            key={row.status}
            className={cn('h-full min-w-1', row.fill)}
            style={{ flexGrow: row.value, flexBasis: 0 }}
          />
        ))}
      </div>
      <dl className="mt-4">
        {rows.map((row) => (
          <div key={row.status} className="flex items-center gap-2 py-1 text-sm">
            <span className={cn('h-2 w-2 rounded-full', row.fill)} aria-hidden="true" />
            <dt className="flex-1 text-muted-foreground">{row.label}</dt>
            <dd className="font-medium tabular-nums">{row.value.toLocaleString()}</dd>
            <dd className="w-12 text-right text-xs text-muted-foreground tabular-nums">
              {share(row.value, total)}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
