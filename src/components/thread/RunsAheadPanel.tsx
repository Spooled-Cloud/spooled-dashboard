import { useEffect, useState } from 'react';
import { Panel } from '@/components/ui/panel';
import { runsAhead } from '@/lib/schedules/runs-ahead';
import { formatRelativeTime } from '@/lib/utils/format';
import { cn } from '@/lib/utils/cn';
import type { Schedule } from '@/lib/types';

const HOUR = 3_600_000;
const HOURS = 24;
const clock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });

/** The next 24 hours as a thread for each schedule, with a bead for every run. */
export function RunsAheadPanel({ schedules }: { schedules: Schedule[] }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const active = schedules.filter((schedule) => schedule.enabled && schedule.next_run);
  if (active.length === 0) return null;

  const at = (time: number) => ((time - now) / (HOURS * HOUR)) * 100;
  const firstHour = Math.ceil(now / HOUR) * HOUR;
  const ticks = Array.from({ length: HOURS }, (_, i) => new Date(firstHour + i * HOUR)).filter(
    (tick) => tick.getHours() % 6 === 0
  );

  return (
    <Panel title="The next 24 hours">
      <div className="px-5 pt-3 pb-4">
        {active.map((schedule) => {
          const { runs, isDense } = runsAhead(schedule, new Date(now), new Date(now + 24 * HOUR));
          return (
            <div key={schedule.id} className="flex items-center gap-x-4 py-1.5 max-sm:flex-wrap">
              <a
                href={`/schedules/${schedule.id}`}
                className="w-44 shrink-0 truncate text-sm hover:text-primary hover:underline max-sm:w-auto"
              >
                {schedule.name}
              </a>
              <div className="relative h-5 min-w-0 flex-1 max-sm:order-3 max-sm:basis-full">
                <span
                  className={cn(
                    'absolute inset-x-0 top-1/2 -translate-y-1/2 rounded-full bg-thread',
                    isDense ? 'h-1.5 opacity-80' : 'h-px opacity-50'
                  )}
                />
                {ticks.map((tick) => (
                  <span
                    key={tick.getTime()}
                    className="absolute inset-y-0 w-px bg-border"
                    style={{ left: `${at(tick.getTime())}%` }}
                  />
                ))}
                {!isDense &&
                  runs.map((run, i) => (
                    <span
                      key={run.getTime()}
                      title={clock.format(run)}
                      className={cn(
                        'absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full',
                        i === 0 ? 'bg-primary' : 'bg-thread',
                        i === 0 ? 'h-3 w-3' : runs.length > 48 ? 'h-1.5 w-1.5' : 'h-2 w-2'
                      )}
                      style={{ left: `${Math.max(0.6, at(run.getTime()))}%` }}
                    />
                  ))}
              </div>
              <span className="w-32 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                {runs.length > 0 ? formatRelativeTime(runs[0]) : 'none in this window'}
              </span>
            </div>
          );
        })}
        <div className="flex gap-x-4 max-sm:hidden" aria-hidden="true">
          <span className="w-44 shrink-0" />
          <div className="relative h-4 flex-1 text-xs text-muted-foreground tabular-nums">
            <span className="absolute left-0">now</span>
            {ticks
              .filter((tick) => at(tick.getTime()) > 6 && at(tick.getTime()) < 97)
              .map((tick) => (
                <span
                  key={tick.getTime()}
                  className="absolute -translate-x-1/2"
                  style={{ left: `${at(tick.getTime())}%` }}
                >
                  {clock.format(tick)}
                </span>
              ))}
          </div>
          <span className="w-32 shrink-0" />
        </div>
      </div>
    </Panel>
  );
}
