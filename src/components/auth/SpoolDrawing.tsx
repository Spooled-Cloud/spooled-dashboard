/**
 * The picture of the sign-in pages: a thread with jobs on it winds onto a spool, as in the logo.
 * Drawn by code in the page's own colours. The thread leaves the drawing on the right and runs on
 * over the page. It stands still for a visitor who asked for less motion (global.css).
 */

const JOBS = 16;
/** One job on the thread waits for its next try. */
const RETRYING = 5;

interface Spool {
  viewBox: string;
  cx: number;
  cy: number;
  radius: number;
  turns: number;
  /** Where the thread ends up after it has left the spool: height, and how far right it bends. */
  exitY: number;
  bend: number;
  dot: number;
  stroke: number;
}

const SIDE: Spool = {
  viewBox: '0 0 600 900',
  cx: 285,
  cy: 480,
  radius: 186,
  turns: 7.75,
  exitY: 128,
  bend: 330,
  dot: 5.5,
  stroke: 2.4,
};

const BAND: Spool = {
  viewBox: '0 0 390 150',
  cx: 96,
  cy: 84,
  radius: 52,
  turns: 4.75,
  exitY: 54,
  bend: 130,
  dot: 3.2,
  stroke: 1.6,
};

/** From the far right along the thread and round the spool to its middle: the way of a job. */
function threadPath({ cx, cy, radius, turns, exitY, bend }: Spool): string {
  const top = cy - radius;
  const far = cx + 3200;
  const points: string[] = [];
  const steps = Math.round(turns * 96);
  for (let i = 1; i <= steps; i++) {
    const left = 1 - i / steps;
    const angle = -Math.PI / 2 - (i / steps) * turns * 2 * Math.PI;
    const r = radius * (0.07 + 0.93 * left);
    points.push(
      `${(cx + r * Math.cos(angle)).toFixed(1)} ${(cy + r * Math.sin(angle)).toFixed(1)}`
    );
  }
  return (
    `M${far} ${exitY} L${cx + bend} ${exitY} ` +
    `C${cx + bend * 0.5} ${exitY} ${cx + bend * 0.42} ${top} ${cx} ${top} L${points.join(' ')}`
  );
}

const PATHS = { side: threadPath(SIDE), band: threadPath(BAND) };

export function SpoolDrawing({ variant }: { variant: 'side' | 'band' }) {
  const spool = variant === 'side' ? SIDE : BAND;
  const d = PATHS[variant];
  return (
    <svg
      viewBox={spool.viewBox}
      preserveAspectRatio={variant === 'side' ? 'xMidYMid slice' : 'xMinYMid slice'}
      className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
      fill="none"
      aria-hidden="true"
      style={{ '--thread-path': `path("${d}")` } as React.CSSProperties}
    >
      <path
        d={d}
        className="stroke-thread"
        strokeWidth={spool.stroke}
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={0.6}
      />
      <circle cx={spool.cx} cy={spool.cy} r={spool.radius * 0.045} className="fill-thread" />
      {Array.from({ length: JOBS }, (_, i) => (
        <circle
          key={i}
          r={spool.dot}
          className={i === RETRYING ? 'thread-job fill-status-pending' : 'thread-job fill-thread'}
          style={{ '--i': i, '--rest': `${30 + i * 4.2}%` } as React.CSSProperties}
        />
      ))}
    </svg>
  );
}
