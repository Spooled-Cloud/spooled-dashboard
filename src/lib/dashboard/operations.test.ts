import { describe, expect, it } from 'vitest';
import {
  homeWorkerHealth,
  mergeHomeQueues,
  overviewTime,
  scheduledCountFromOverview,
  scheduledCountFromStats,
  uncountedBacklog,
  visibleHomeQueues,
  type ListedWorkerHealth,
} from './operations';

const NOW = Date.parse('2026-10-16T12:00:00Z');

function at(msAgo: number): string {
  return new Date(NOW - msAgo).toISOString();
}

function listed(status: string, msAgo: number): ListedWorkerHealth {
  return { status, last_heartbeat: at(msAgo) };
}

describe('scheduled counts', () => {
  it('reads a finite overview field, including zero, and ignores anything else', () => {
    expect(scheduledCountFromOverview({ scheduled: 0 })).toBe(0);
    expect(scheduledCountFromOverview({ scheduled: 12 })).toBe(12);
    expect(scheduledCountFromOverview({})).toBeUndefined();
    expect(scheduledCountFromOverview({ scheduled: '4' })).toBeUndefined();
    expect(scheduledCountFromOverview(undefined)).toBeUndefined();
  });

  it('reads scheduled from job stats the same way', () => {
    expect(scheduledCountFromStats({ scheduled: 7 })).toBe(7);
    expect(scheduledCountFromStats({})).toBeUndefined();
  });
});

describe('mergeHomeQueues', () => {
  it('adds a configured queue the overview omitted and keeps overview counts', () => {
    const merged = mergeHomeQueues(
      [{ name: 'emails', pending: 3, processing: 1, paused: false }],
      [
        { name: 'emails', paused: true },
        { name: 'billing', paused: true },
      ]
    );
    expect(merged).toEqual([
      { name: 'emails', pending: 3, processing: 1, paused: false },
      { name: 'billing', pending: 0, processing: 0, paused: true },
    ]);
  });

  const twenty = Array.from({ length: 20 }, (_, i) => ({
    name: `a${i}`,
    pending: 1,
    processing: 0,
    paused: false,
  }));

  it('leaves the backlog of a queue open when the overview had no room for it', () => {
    const merged = mergeHomeQueues(twenty, [{ name: 'webhooks', paused: false }]);
    expect(merged.at(-1)).toEqual({
      name: 'webhooks',
      pending: null,
      processing: null,
      paused: false,
    });
    expect(visibleHomeQueues(merged).map((queue) => queue.name)).not.toContain('webhooks');
  });

  it('knows how many jobs are in the queues the overview did not count', () => {
    expect(uncountedBacklog({ pending: 40_020, processing: 3 }, twenty)).toEqual({
      pending: 40_000,
      processing: 3,
    });
    expect(uncountedBacklog({ pending: 20, processing: 0 }, twenty)).toBeNull();
    expect(uncountedBacklog({ pending: 50, processing: 0 }, twenty.slice(1))).toBeNull();
  });

  it('keeps a paused empty queue visible past the backlog slice', () => {
    const busy = Array.from({ length: 6 }, (_, i) => ({
      name: `q${i}`,
      pending: 10 - i,
      processing: 0,
      paused: false,
    }));
    const visible = visibleHomeQueues([
      ...busy,
      { name: 'billing', pending: 0, processing: 0, paused: true },
    ]);
    expect(visible.map((queue) => queue.name)).toContain('billing');
    expect(visible).toHaveLength(7);
  });
});

describe('homeWorkerHealth', () => {
  const overview = (total: number, healthy: number) => ({ total, healthy });
  const LIMIT = 100;

  it('keeps workers that were shut down apart from the ones in trouble', () => {
    const health = homeWorkerHealth(
      overview(24, 4),
      [
        ...Array.from({ length: 4 }, () => listed('active', 5_000)),
        ...Array.from({ length: 20 }, () => listed('offline', 60 * 60_000)),
      ],
      NOW,
      LIMIT
    );
    expect(health).toEqual({ healthy: 4, online: 4, unhealthy: 0, offline: 20 });
  });

  it('counts a degraded worker, and one that is silent but not marked offline yet', () => {
    const health = homeWorkerHealth(
      overview(3, 1),
      [listed('active', 5_000), listed('degraded', 5_000), listed('idle', 3 * 60_000)],
      NOW,
      LIMIT
    );
    expect(health).toEqual({ healthy: 1, online: 3, unhealthy: 2, offline: 0 });
  });

  it('does not count a worker that finishes its jobs before it stops', () => {
    const health = homeWorkerHealth(
      overview(2, 1),
      [listed('active', 5_000), listed('draining', 5_000)],
      NOW,
      LIMIT
    );
    expect(health).toEqual({ healthy: 1, online: 2, unhealthy: 0, offline: 0 });
  });

  it('takes the totals of the overview when the list is cut off', () => {
    const health = homeWorkerHealth(
      overview(150, 120),
      Array.from({ length: LIMIT }, () => listed('active', 5_000)),
      NOW,
      LIMIT
    );
    expect(health).toEqual({ healthy: 120, online: 120, unhealthy: 0, offline: 30 });
  });

  it('says that offline is unknown without the list', () => {
    expect(homeWorkerHealth(overview(5, 4), undefined, NOW, LIMIT)).toEqual({
      healthy: 4,
      online: 5,
      unhealthy: 0,
      offline: null,
    });
  });

  it('measures silence with the clock of the server', () => {
    expect(overviewTime({ started_at: at(90_000), uptime_seconds: 90 })).toBe(NOW);
    expect(Math.abs(overviewTime(undefined) - Date.now())).toBeLessThan(1000);
  });
});
