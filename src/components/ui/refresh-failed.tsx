import { AlertTriangle } from 'lucide-react';
import { cn } from '@/lib/utils/cn';

interface RefreshFailedProps {
  /** The error of the last refresh; nothing is rendered without one. */
  error: unknown;
  className?: string;
}

/** Says that the data on screen is the last that could be loaded. */
export function RefreshFailed({ error, className }: RefreshFailedProps) {
  if (!error) return null;
  const reason = error instanceof Error && error.message ? `: ${error.message}` : '';
  return (
    <p
      role="status"
      className={cn('flex items-center gap-2 text-sm text-amber-700', className)}
      data-testid="refresh-failed"
    >
      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>Could not refresh{reason}. Showing the last data that was loaded.</span>
    </p>
  );
}
