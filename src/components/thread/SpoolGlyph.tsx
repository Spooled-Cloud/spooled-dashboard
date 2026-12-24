import { cn } from '@/lib/utils/cn';

/** Share of the fullest spool, for `level`. The root keeps a few jobs visible beside thousands. */
export function spoolLevel(jobs: number | null | undefined, most: number): number {
  if (!jobs || jobs <= 0 || most <= 0) return 0;
  return Math.max(0.12, Math.sqrt(Math.min(jobs, most) / most));
}

/** A spool seen from the side: the more jobs a queue holds, the more thread is on it. */
export function SpoolGlyph({
  level,
  paused = false,
  className,
}: {
  /** 0 is a bare core, 1 a full spool. */
  level: number;
  paused?: boolean;
  className?: string;
}) {
  const half = 3 + 7 * Math.min(1, Math.max(0, level));
  return (
    <svg
      viewBox="0 0 28 28"
      className={cn('h-7 w-7 shrink-0', className)}
      fill="none"
      aria-hidden="true"
    >
      <rect x="12.5" y="5" width="3" height="18" className="fill-foreground/25" />
      {level > 0 &&
        [0, 1, 2, 3, 4].map((row) => (
          <rect
            key={row}
            x={14 - half}
            y={7.1 + row * 2.85}
            width={half * 2}
            height="2.2"
            rx="1.1"
            className={cn(
              'transition-all duration-500 motion-reduce:transition-none',
              paused ? 'fill-status-warning' : 'fill-thread'
            )}
          />
        ))}
      <rect x="3" y="3" width="22" height="3" rx="1.5" className="fill-foreground/75" />
      <rect x="3" y="22" width="22" height="3" rx="1.5" className="fill-foreground/75" />
    </svg>
  );
}

/** The drawing of an empty list: a bare spool, its thread still loose beside it. */
export function LooseThread({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 132 56"
      className={cn('h-14 w-32', className)}
      fill="none"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path
        d="M4 46 C24 46 20 24 36 24 C52 24 40 44 28 38 C16 31 44 14 62 22 C74 27 72 34 84 34"
        className="loose-thread stroke-thread"
        strokeWidth="1.8"
      />
      <circle cx="4" cy="46" r="3" className="fill-thread" />
      <rect x="100" y="12" width="6" height="32" className="fill-foreground/15" />
      <rect x="84" y="7" width="38" height="5" rx="2.5" className="fill-foreground/55" />
      <rect x="84" y="44" width="38" height="5" rx="2.5" className="fill-foreground/55" />
    </svg>
  );
}
