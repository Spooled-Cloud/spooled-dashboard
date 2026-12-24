/**
 * The home page's picture of what happens now, drawn from the same numbers as the figures below it
 * and moved by the realtime events: a job rests on the thread of its queue, winds onto the spool
 * while a worker runs it, and leaves to "completed" or to the dead-letter queue.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { formatNumber } from '@/lib/utils/format';
import { cn } from '@/lib/utils/cn';
import { useWebSocketEvents } from '@/lib/websocket';
import { RollingText } from '@/components/ui/rolling-text';
import { BEAD_GAP, liveLineGeometry, onSpool, type Geometry } from './live-line-geometry';

export interface LiveLineQueue {
  /** `null` for the row that stands for all queues without a row of their own. */
  name: string | null;
  label: string;
  pending: number;
  processing: number;
  paused: boolean;
}

interface LiveLineProps {
  queues: LiveLineQueue[];
  processing: number;
  completed24h: number;
  deadletter: number;
  /** Connected workers; `undefined` while that is not known. */
  workers?: number;
}

/** Jobs in flight at once. A busy account sends more events than an eye can follow. */
const MAX_IN_FLIGHT = 48;
const MAX_ON_SPOOL = 18;

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

type Route = 'arrives' | 'starts' | 'returns' | 'completes' | 'dies';

const LOOK: Record<Route, { ms: number; className: string }> = {
  arrives: { ms: 900, className: 'fill-thread' },
  starts: { ms: 1500, className: 'fill-thread' },
  returns: { ms: 1300, className: 'fill-status-pending' },
  completes: { ms: 1300, className: 'fill-white' },
  dies: { ms: 1500, className: 'fill-status-failed' },
};

function routePath(route: Route, geometry: Geometry, lane: number, waiting: number): string {
  const { x0, x1, y, toSpool } = geometry.lanes[lane];
  switch (route) {
    case 'arrives': {
      const rest = Math.max(x0, x1 - Math.min(waiting, 40) * BEAD_GAP);
      return `M${x0} ${y} L${Math.max(rest, x0 + 1)} ${y}`;
    }
    case 'starts':
    case 'returns':
      return toSpool;
    case 'completes':
      return geometry.done.path;
    case 'dies':
      return geometry.dead.path;
  }
}

const plural = (count: number, one: string) =>
  `${formatNumber(count)} ${one}${count === 1 ? '' : 's'}`;

export function LiveLine({ queues, processing, completed24h, deadletter, workers }: LiveLineProps) {
  const box = useRef<HTMLDivElement>(null);
  const flights = useRef<SVGGElement>(null);
  const [width, setWidth] = useState(1100);

  useBrowserLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => {
      if (element.clientWidth > 0) setWidth(element.clientWidth);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const geometry = useMemo(() => liveLineGeometry(width, queues.length), [width, queues.length]);
  const latest = useRef({ geometry, queues });
  latest.current = { geometry, queues };

  const fly = useCallback((route: Route, queueName: string) => {
    const layer = flights.current;
    if (!layer || document.hidden || layer.childElementCount >= MAX_IN_FLIGHT) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const { geometry, queues } = latest.current;
    const named = queues.findIndex((queue) => queue.name === queueName);
    const lane = named >= 0 ? named : queues.findIndex((queue) => queue.name === null);
    if (lane < 0 && (route === 'arrives' || route === 'starts' || route === 'returns')) return;

    const { ms, className } = LOOK[route];
    const bead = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    bead.setAttribute('r', '4.5');
    bead.setAttribute('class', className);
    const path = routePath(route, geometry, Math.max(lane, 0), queues[lane]?.pending ?? 0);
    bead.style.offsetPath = `path("${path}")`;
    layer.append(bead);
    const way = route === 'returns' ? ['100%', '0%'] : ['0%', '100%'];
    const flight = bead.animate?.(
      [
        { offsetDistance: way[0], opacity: 0.2 },
        { opacity: 1, offset: 0.12 },
        { opacity: 1, offset: 0.85 },
        { offsetDistance: way[1], opacity: 0 },
      ],
      { duration: ms, easing: 'cubic-bezier(0.45, 0.05, 0.35, 1)' }
    );
    if (flight) flight.onfinish = flight.oncancel = () => bead.remove();
    else bead.remove();
  }, []);

  useWebSocketEvents((event) => {
    const { queue_name: queue, new_status: status } = event.payload as {
      queue_name?: string;
      new_status?: string;
    };
    if (!queue) return;
    if (event.type === 'job.created') fly('arrives', queue);
    else if (event.type === 'job.completed') fly('completes', queue);
    else if (event.type === 'job.status') {
      if (status === 'processing') fly('starts', queue);
      else if (status === 'deadletter') fly('dies', queue);
      else if (status === 'scheduled') fly('returns', queue);
    }
  });

  const { spool, done, dead, lanes, height, isNarrow } = geometry;
  const waiting = queues.reduce((sum, queue) => sum + queue.pending, 0);
  const isStranded = workers === 0 && waiting > 0;
  const onIt = Math.min(processing, MAX_ON_SPOOL);

  return (
    <section
      ref={box}
      aria-labelledby="live-line-title"
      className="relative overflow-hidden rounded-lg bg-sidebar text-white shadow-xs"
      style={{ height }}
    >
      <h2 id="live-line-title" className="sr-only">
        Jobs right now
      </h2>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="absolute inset-0"
        fill="none"
        strokeLinecap="round"
        aria-hidden="true"
      >
        {lanes.map((lane, i) => (
          <path
            key={i}
            d={lane.thread}
            strokeWidth="1.6"
            strokeDasharray={queues[i]?.paused ? '2 7' : undefined}
            className={queues[i]?.paused ? 'stroke-status-warning/70' : 'stroke-thread/45'}
          />
        ))}
        <path d={done.path} strokeWidth="1.6" className="stroke-thread/45" />
        <path
          d={dead.path}
          strokeWidth="1.6"
          strokeDasharray="1 6"
          className={deadletter > 0 ? 'stroke-status-failed' : 'stroke-white/20'}
        />
        {/* The rim stands still, so the threads stay tied on while the winding turns. */}
        <circle
          cx={spool.x}
          cy={spool.y}
          r={spool.r}
          strokeWidth="1.6"
          className={isStranded ? 'stroke-white/25' : 'stroke-thread/60'}
        />
        <g
          className={cn('live-spool', processing > 0 && 'live-spool-turning')}
          style={{ transformOrigin: `${spool.x}px ${spool.y}px` }}
        >
          <path
            d={spool.winding}
            strokeWidth="2.2"
            strokeLinejoin="round"
            className={isStranded ? 'stroke-white/25' : 'stroke-thread/80'}
          />
          {Array.from({ length: onIt }, (_, i) => {
            const bead = onSpool(spool, (i + 0.5) / (onIt + 4));
            return <circle key={i} cx={bead.x} cy={bead.y} r="4.5" className="fill-white" />;
          })}
        </g>
        {lanes.map((lane, i) => {
          const queue = queues[i];
          if (!queue) return null;
          const room = Math.floor((lane.x1 - lane.x0) / BEAD_GAP);
          const shown = Math.min(queue.pending, room);
          // More jobs than there is room for: the line of dots fades out towards its start.
          const tail = queue.pending > room ? 4 : 0;
          return Array.from({ length: shown }, (_, place) => (
            <circle
              key={`${queue.label}-${place}`}
              cx={lane.x1 - place * BEAD_GAP}
              cy={lane.y}
              r="4"
              opacity={Math.min(1, (shown - place + (tail ? 0 : 1)) / (tail + 1))}
              className={queue.paused ? 'fill-status-warning' : 'fill-thread'}
            />
          ));
        })}
        <g ref={flights} className="live-flights" />
      </svg>

      {lanes.map((lane, i) => {
        const queue = queues[i];
        const top = isNarrow ? lane.y - 24 : lane.y - 11;
        return (
          <div
            key={queue?.label ?? 'none'}
            className="absolute left-5 flex items-baseline gap-2 text-sm"
            style={{ top, width: isNarrow ? lane.x1 - 20 : 204 }}
          >
            {queue ? (
              <>
                <a
                  href={
                    queue.name === null ? '/queues' : `/queues/${encodeURIComponent(queue.name)}`
                  }
                  className="min-w-0 truncate text-white/90 hover:text-white hover:underline"
                >
                  {queue.label}
                </a>
                {queue.paused && <span className="text-xs text-thread-warning">paused</span>}
                <span className="ml-auto font-semibold tabular-nums">
                  <RollingText>{formatNumber(queue.pending)}</RollingText>
                </span>
              </>
            ) : (
              <span className="text-white/75">Waiting for the first job</span>
            )}
          </div>
        );
      })}

      <a
        href="/workers"
        className="absolute -translate-x-1/2 text-center text-xs whitespace-nowrap text-white/75 hover:text-white"
        style={{ left: spool.x, top: spool.y + spool.r + 12 }}
      >
        <span className="font-semibold text-white tabular-nums">{formatNumber(processing)}</span>{' '}
        running
        {workers !== undefined && (
          <>
            {' · '}
            <span className={isStranded ? 'text-thread-warning' : undefined}>
              {workers === 0 ? 'no worker connected' : plural(workers, 'worker')}
            </span>
          </>
        )}
      </a>

      <LineEnd at={done} isLeft={false} href="/jobs?status=completed" label="completed in 24 h">
        {formatNumber(completed24h)}
      </LineEnd>
      <LineEnd
        at={dead}
        isLeft={isNarrow}
        href="/jobs/dlq"
        label="in dead letter"
        isLost={deadletter > 0}
      >
        {formatNumber(deadletter)}
      </LineEnd>

      <p className="absolute right-5 bottom-3 text-xs text-white/60 max-sm:hidden">
        Each dot is a job
      </p>
    </section>
  );
}

function LineEnd({
  at,
  isLeft,
  href,
  label,
  isLost = false,
  children,
}: {
  at: { x: number; y: number };
  isLeft: boolean;
  href: string;
  label: string;
  isLost?: boolean;
  children: string;
}) {
  return (
    <a
      href={href}
      className={cn(
        'group absolute -translate-y-full pb-1',
        !isLeft && '-translate-x-full text-right'
      )}
      style={{ left: at.x, top: at.y }}
    >
      <span
        className={cn(
          'block text-2xl leading-tight font-semibold tabular-nums',
          isLost ? 'text-thread-lost' : 'text-white'
        )}
      >
        <RollingText>{children}</RollingText>
      </span>{' '}
      <span className="block text-xs whitespace-nowrap text-white/75 group-hover:text-white">
        {label}
      </span>
    </a>
  );
}
