import { cn } from '@/lib/utils/cn';

const SHOWN = 16;

/** The slots of a worker, one bead each: lit while a job runs in it. The numbers stand beside it. */
export function SlotPips({
  busy,
  slots,
  className,
}: {
  busy: number;
  slots: number;
  className?: string;
}) {
  const shown = Math.min(Math.max(slots, 0), SHOWN);
  // With more slots than beads, each bead stands for the same share of them.
  const lit = busy <= 0 ? 0 : Math.min(shown, Math.max(1, Math.round((busy / slots) * shown)));
  return (
    <span className={cn('flex items-center gap-1', className)} aria-hidden="true">
      {Array.from({ length: shown }, (_, i) => (
        <span
          key={i}
          className={cn(
            'h-2 w-2 rounded-full transition-colors duration-300 motion-reduce:transition-none',
            i < lit ? 'slot-lit bg-thread' : 'bg-foreground/12'
          )}
        />
      ))}
    </span>
  );
}
