/**
 * Home-page figures the overview payload does not always carry.
 *
 * It counts at most 20 queues, does not say how many workers are offline, and backend 0.1.127
 * omits scheduled jobs. These helpers take the overview field when it is present, otherwise
 * the list endpoints, and leave a figure open that neither of them has: a missing count is
 * not a zero.
 */

export interface HomeQueueRow {
  name: string;
  /** `null` when the overview did not count this queue. */
  pending: number | null;
  processing: number | null;
  paused: boolean;
}

interface OverviewQueue {
  name: string;
  pending: number;
  processing: number;
  paused: boolean;
}

/** The overview lists at most this many queues: paused ones first, then by name or by backlog. */
export const OVERVIEW_QUEUE_LIMIT = 20;

export interface HomeWorkerHealth {
  healthy: number;
  /** Workers that are not offline; every worker while `offline` is unknown. */
  online: number;
  /** Over capacity, or without a heartbeat for two minutes and not marked offline yet. */
  unhealthy: number;
  /** Stopped or gone: the API does not say which. `null` when the list could not be read. */
  offline: number | null;
}

export interface ListedWorkerHealth {
  status: string;
  last_heartbeat?: string;
}

/** Same cutoff the backend uses before it stores `offline`. */
export const WORKER_OFFLINE_AFTER_MS = 120_000;

function nonNeg(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
}

function ageMs(lastHeartbeat: string | undefined, now: number): number | null {
  if (!lastHeartbeat) return null;
  const at = Date.parse(lastHeartbeat);
  if (!Number.isFinite(at)) return null;
  return now - at;
}

/**
 * `scheduled` on the overview jobs object, when the backend sends it.
 * `undefined` means the field is absent (0.1.127) and the caller should
 * read `GET /jobs/stats` instead of treating the backlog as zero.
 */
export function scheduledCountFromOverview(
  jobs: { scheduled?: unknown } | undefined
): number | undefined {
  if (!jobs || typeof jobs.scheduled !== 'number' || !Number.isFinite(jobs.scheduled)) {
    return undefined;
  }
  return Math.max(0, jobs.scheduled);
}

/** `scheduled` from `GET /jobs/stats`, or `undefined` when that payload omits it too. */
export function scheduledCountFromStats(
  stats: { scheduled?: unknown } | undefined
): number | undefined {
  if (!stats || typeof stats.scheduled !== 'number' || !Number.isFinite(stats.scheduled)) {
    return undefined;
  }
  return Math.max(0, stats.scheduled);
}

/**
 * The overview's queues plus the ones only `GET /queues` has (`configured`). A name the
 * overview has keeps its pause flag and counts, because that row joined queue_config itself.
 * A name it lacks has no jobs as long as the overview is not full; with 20 rows it may simply
 * not have been counted, and its backlog is unknown.
 */
export function mergeHomeQueues(
  overview: OverviewQueue[] | undefined,
  configured: Array<{ name: string; paused: boolean }> | undefined
): HomeQueueRow[] {
  const byName = new Map<string, HomeQueueRow>();
  const uncounted = (overview?.length ?? 0) >= OVERVIEW_QUEUE_LIMIT ? null : 0;
  for (const queue of overview ?? []) {
    if (!queue?.name) continue;
    byName.set(queue.name, {
      name: queue.name,
      pending: nonNeg(queue.pending),
      processing: nonNeg(queue.processing),
      paused: Boolean(queue.paused),
    });
  }
  for (const queue of configured ?? []) {
    if (!queue?.name || byName.has(queue.name)) continue;
    byName.set(queue.name, {
      name: queue.name,
      pending: uncounted,
      processing: uncounted,
      paused: Boolean(queue.paused),
    });
  }
  return [...byName.values()];
}

/**
 * Jobs in queues the overview did not count: the organization's totals minus the queues it
 * lists. `null` when it lists every queue.
 */
export function uncountedBacklog(
  jobs: { pending: number; processing: number } | undefined,
  overview: OverviewQueue[] | undefined
): { pending: number; processing: number } | null {
  if (!jobs || !overview || overview.length < OVERVIEW_QUEUE_LIMIT) return null;
  const rest = (key: 'pending' | 'processing') =>
    Math.max(0, nonNeg(jobs[key]) - overview.reduce((sum, queue) => sum + nonNeg(queue[key]), 0));
  const backlog = { pending: rest('pending'), processing: rest('processing') };
  return backlog.pending + backlog.processing > 0 ? backlog : null;
}

/** Pending plus processing; a queue without counts sorts behind the counted ones. */
export function queueBacklog(queue: Pick<HomeQueueRow, 'pending' | 'processing'>): number {
  if (queue.pending === null || queue.processing === null) return -1;
  return queue.pending + queue.processing;
}

/** Busiest queues, plus any paused queue the backlog slice would hide. */
export function visibleHomeQueues(queues: HomeQueueRow[], limit = 6): HomeQueueRow[] {
  const sorted = [...queues].sort((a, b) => {
    const backlog = queueBacklog(b) - queueBacklog(a);
    if (backlog !== 0) return backlog;
    return a.name.localeCompare(b.name);
  });
  const top = sorted.slice(0, limit);
  const shown = new Set(top.map((queue) => queue.name));
  const pausedRest = sorted.filter((queue) => queue.paused && !shown.has(queue.name));
  return [...top, ...pausedRest];
}

/**
 * The clock of the server when it built the overview, so that a browser clock that is minutes
 * off does not make every worker look silent.
 */
export function overviewTime(
  system: { started_at?: string; uptime_seconds?: number } | undefined
): number {
  const startedAt = Date.parse(system?.started_at ?? '');
  const uptime = system?.uptime_seconds;
  if (!Number.isFinite(startedAt) || typeof uptime !== 'number') return Date.now();
  return startedAt + uptime * 1000;
}

/**
 * Home "workers healthy" figures.
 *
 * The overview's `unhealthy` is total minus healthy, so it also counts every worker that was
 * shut down on purpose in the last seven days: a normal release looked like an incident for a
 * week. The worker list tells offline workers apart. A server that cannot page it sends the
 * most recent heartbeats only (`complete` false); then the totals of the overview are better.
 */
export function homeWorkerHealth(
  overview: { total: number; healthy: number; offline?: number } | undefined,
  list: { workers: ListedWorkerHealth[]; complete: boolean } | undefined,
  now: number
): HomeWorkerHealth {
  const reportedHealthy = nonNeg(overview?.healthy);
  const reportedTotal = nonNeg(overview?.total);
  const listed = list?.workers;
  // A server that counts its offline workers itself is believed, whatever the list holds.
  const reportedOffline =
    typeof overview?.offline === 'number' && Number.isFinite(overview.offline)
      ? Math.max(0, overview.offline)
      : undefined;
  if (!listed) {
    if (reportedOffline !== undefined) {
      return {
        healthy: reportedHealthy,
        online: Math.max(0, reportedTotal - reportedOffline),
        unhealthy: 0,
        offline: reportedOffline,
      };
    }
    return { healthy: reportedHealthy, online: reportedTotal, unhealthy: 0, offline: null };
  }

  const silent = (worker: ListedWorkerHealth) =>
    (ageMs(worker.last_heartbeat, now) ?? 0) >= WORKER_OFFLINE_AFTER_MS;
  const onlineRows = listed.filter((worker) => worker.status !== 'offline');
  const unhealthy = onlineRows.filter(
    (worker) => worker.status === 'degraded' || silent(worker)
  ).length;
  const healthyRows = onlineRows.filter(
    (worker) => (worker.status === 'active' || worker.status === 'idle') && !silent(worker)
  ).length;

  if (list?.complete) {
    return {
      healthy: healthyRows,
      online: onlineRows.length,
      unhealthy,
      offline: reportedOffline ?? listed.length - onlineRows.length,
    };
  }
  const healthy = Math.max(reportedHealthy, healthyRows);
  if (reportedOffline !== undefined) {
    const online = Math.max(healthy, reportedTotal - reportedOffline);
    return { healthy, online, unhealthy, offline: reportedOffline };
  }
  const online = healthy + (onlineRows.length - healthyRows);
  return { healthy, online, unhealthy, offline: Math.max(0, reportedTotal - online) };
}

/** Threads in the live drawing of the home page, the one for "other queues" not counted. */
export const LIVE_LANES = 5;

export interface LiveLane {
  /** `null` for the lane that stands for all queues without one of their own. */
  name: string | null;
  label: string;
  pending: number;
  processing: number;
  paused: boolean;
}

/**
 * The queues with the most work, by name so that a lane keeps its place while numbers change,
 * and one lane for the rest.
 */
export function liveLanes(
  queues: HomeQueueRow[],
  jobs: { pending: number; processing: number } | undefined
): LiveLane[] {
  const top = visibleHomeQueues(queues, LIVE_LANES)
    .slice(0, LIVE_LANES)
    .sort((a, b) => a.name.localeCompare(b.name));
  const lanes: LiveLane[] = top.map((queue) => ({
    name: queue.name,
    label: queue.name,
    pending: nonNeg(queue.pending ?? 0),
    processing: nonNeg(queue.processing ?? 0),
    paused: queue.paused,
  }));
  const others = queues.length - top.length;
  if (others > 0) {
    const rest = (key: 'pending' | 'processing') =>
      Math.max(0, nonNeg(jobs?.[key] ?? 0) - lanes.reduce((sum, lane) => sum + lane[key], 0));
    lanes.push({
      name: null,
      label: others === 1 ? '1 other queue' : `${others} other queues`,
      pending: rest('pending'),
      processing: rest('processing'),
      paused: false,
    });
  }
  return lanes;
}
