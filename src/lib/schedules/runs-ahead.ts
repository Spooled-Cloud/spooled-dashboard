import { Cron } from 'croner';
import type { Schedule } from '@/lib/types';

/** More runs than this in the window are drawn as a line, not as beads. */
export const MAX_BEADS = 120;

export interface RunsAhead {
  runs: Date[];
  /** The window holds more runs than `runs` lists. */
  isDense: boolean;
}

type Planned = Pick<Schedule, 'cron_expression' | 'timezone' | 'next_run' | 'enabled'>;

/**
 * The runs of a schedule between `from` and `until`. The server decides when a job starts, so its
 * own `next_run` is always the first; the ones after it are worked out here, and only when this
 * reading of the expression also arrives at `next_run`.
 */
export function runsAhead(schedule: Planned, from: Date, until: Date): RunsAhead {
  const next = schedule.next_run ? new Date(schedule.next_run) : null;
  if (!schedule.enabled || !next || Number.isNaN(next.getTime()) || next > until) {
    return { runs: [], isDense: false };
  }
  const onlyNext = { runs: next >= from ? [next] : [], isDense: false };
  try {
    const cron = new Cron(schedule.cron_expression, { timezone: schedule.timezone, paused: true });
    const second = Math.floor(next.getTime() / 1000);
    const first = cron.nextRun(new Date((second - 1) * 1000));
    if (!first || Math.floor(first.getTime() / 1000) !== second) return onlyNext;
    // A run that is due stays the first until the server has moved on.
    const later = cron.nextRuns(MAX_BEADS + 1, next > from ? next : from);
    const runs = [...onlyNext.runs, ...later.filter((run) => run <= until)];
    return { runs: runs.slice(0, MAX_BEADS), isDense: runs.length > MAX_BEADS };
  } catch {
    return onlyNext; // an expression or a time zone this browser does not know
  }
}
