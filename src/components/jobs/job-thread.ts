import type { Job } from '@/lib/types';
import type { TimelineEntry } from './job-timeline';

export type StretchKind = 'waiting' | 'running' | 'backoff';

export interface Stretch {
  kind: StretchKind;
  ms: number;
  /** Its end is now: the job is still in it. */
  isOpen: boolean;
}

export interface JobThreadModel {
  knots: TimelineEntry[];
  /** What lies between a knot and the next one, and after the last knot of an unfinished job. */
  stretches: Stretch[];
}

const FINISHED = new Set(['completed', 'failed', 'cancelled', 'deadletter']);

function kindAfter(entry: TimelineEntry): StretchKind {
  if (entry.icon === 'started') return 'running';
  return entry.icon === 'retry' ? 'backoff' : 'waiting';
}

/** The life of a job as one thread: the events are knots, the time between them has a length. */
export function buildJobThread(
  job: Pick<Job, 'status'>,
  timeline: TimelineEntry[],
  now: number
): JobThreadModel {
  const knots = timeline.filter((entry) => !Number.isNaN(Date.parse(entry.time)));
  const isFinished = FINISHED.has(job.status);
  const stretches = knots.slice(0, isFinished ? -1 : undefined).map((knot, i): Stretch => {
    const next = knots[i + 1];
    const end = next?.active ? Date.parse(next.time) : now;
    return {
      kind: kindAfter(knot),
      ms: Math.max(0, end - Date.parse(knot.time)),
      isOpen: !next?.active,
    };
  });
  // A retry still to come is where an open stretch leads, not the start of another one.
  if (!isFinished && knots.length > 0 && !knots[knots.length - 1].active) stretches.pop();
  return { knots, stretches };
}

/** Seconds and days on one line: a longer time is longer, but not a thousand times as long. */
export function stretchWeight(ms: number): number {
  return 1 + Math.log2(1 + ms / 1000) / 3;
}
