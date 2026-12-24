import { useEffect, useState } from 'react';
import type { Job } from '@/lib/types';
import { cn } from '@/lib/utils/cn';
import { formatDuration } from '@/lib/utils/format';
import type { TimelineEntry } from './job-timeline';
import { buildJobThread, stretchWeight, type StretchKind } from './job-thread';

const STRETCH: Record<StretchKind, { word: string; line: string }> = {
  waiting: { word: 'waited', line: 'h-0 border-t-2 border-dotted border-foreground/30' },
  running: { word: 'ran', line: 'h-1 rounded-full bg-thread' },
  backoff: { word: 'retry pause', line: 'h-0 border-t-2 border-dashed border-status-warning' },
};

const OPEN_WORD: Record<StretchKind, string> = {
  waiting: 'waiting',
  running: 'running',
  backoff: 'retry pause',
};

const KNOT: Record<NonNullable<TimelineEntry['variant']>, string> = {
  default: 'bg-foreground/70',
  success: 'bg-status-completed',
  danger: 'bg-status-failed',
  warning: 'bg-status-warning',
};

/** The job's life on one line. The list under "Timeline" has the same events with all details. */
export function JobThread({ job, timeline }: { job: Job; timeline: TimelineEntry[] }) {
  const [now, setNow] = useState(() => Date.now());
  const { knots, stretches } = buildJobThread(job, timeline, now);
  const isOpen = stretches.some((stretch) => stretch.isOpen);

  useEffect(() => {
    if (!isOpen) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isOpen]);

  if (stretches.length === 0) return null;

  return (
    <div
      className="scrollbar-thin overflow-x-auto rounded-lg border bg-card px-6 pt-4 pb-5 shadow-xs"
      aria-hidden="true"
      data-testid="job-thread"
    >
      <div className="flex min-w-max sm:min-w-0">
        {knots.map((knot, i) => {
          const stretch = stretches[i];
          const look = stretch && STRETCH[stretch.kind];
          return (
            <div
              key={knot.key}
              className={cn('min-w-0', stretch ? 'min-w-28' : 'shrink-0')}
              style={stretch ? { flex: `${stretchWeight(stretch.ms)} 1 0%` } : undefined}
            >
              <p className="pr-3 text-xs font-medium whitespace-nowrap">{knot.label}</p>
              <div className="mt-2 flex h-3.5 items-center">
                <span
                  className={cn(
                    'h-3.5 w-3.5 shrink-0 rounded-full',
                    knot.active
                      ? KNOT[knot.variant ?? 'default']
                      : 'border-2 border-status-warning bg-card'
                  )}
                />
                {stretch && (
                  <span className="relative flex flex-1 items-center">
                    <span className={cn('w-full', look.line)} />
                    {stretch.isOpen && stretch.kind === 'running' && <span className="on-thread" />}
                  </span>
                )}
              </div>
              {stretch && (
                <p className="mt-1.5 pl-5 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                  {stretch.isOpen ? OPEN_WORD[stretch.kind] : look.word}{' '}
                  {formatDuration(
                    stretch.isOpen ? Math.floor(stretch.ms / 1000) * 1000 : stretch.ms
                  )}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
