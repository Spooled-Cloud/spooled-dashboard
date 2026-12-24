import { describe, expect, it } from 'vitest';
import type { TimelineEntry } from './job-timeline';
import { buildJobThread, stretchWeight } from './job-thread';

const at = (second: number) => new Date(Date.UTC(2026, 11, 24, 10, 0, second)).toISOString();
const entry = (icon: TimelineEntry['icon'], second: number, active = true): TimelineEntry => ({
  key: `${icon}:${second}`,
  label: icon,
  time: at(second),
  icon,
  active,
});

describe('buildJobThread', () => {
  it('names and measures what lies between the events of a finished job', () => {
    const { knots, stretches } = buildJobThread(
      { status: 'completed' },
      [
        entry('created', 0),
        entry('started', 5),
        entry('retry', 7),
        entry('started', 17),
        entry('completed', 20),
      ],
      Date.parse(at(900))
    );
    expect(knots).toHaveLength(5);
    expect(stretches).toEqual([
      { kind: 'waiting', ms: 5000, isOpen: false },
      { kind: 'running', ms: 2000, isOpen: false },
      { kind: 'backoff', ms: 10000, isOpen: false },
      { kind: 'running', ms: 3000, isOpen: false },
    ]);
  });

  it('leaves the last stretch of an unfinished job open until now', () => {
    const { stretches } = buildJobThread(
      { status: 'processing' },
      [entry('created', 0), entry('started', 5)],
      Date.parse(at(30))
    );
    expect(stretches[1]).toEqual({ kind: 'running', ms: 25000, isOpen: true });
  });

  it('counts the pause before a coming retry from the failure to now', () => {
    const { knots, stretches } = buildJobThread(
      { status: 'scheduled' },
      [entry('created', 0), entry('started', 1), entry('retry', 2), entry('retry', 60, false)],
      Date.parse(at(12))
    );
    expect(knots).toHaveLength(4);
    expect(stretches).toHaveLength(3);
    expect(stretches[2]).toEqual({ kind: 'backoff', ms: 10000, isOpen: true });
  });

  it('gives a longer time more room, but far from in proportion', () => {
    expect(stretchWeight(60_000)).toBeGreaterThan(stretchWeight(1000));
    expect(stretchWeight(86_400_000) / stretchWeight(1000)).toBeLessThan(6);
  });
});
