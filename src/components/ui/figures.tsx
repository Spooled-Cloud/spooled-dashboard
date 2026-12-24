import * as React from 'react';
import { cn } from '@/lib/utils/cn';
import { RollingText } from './rolling-text';
import { Skeleton } from './skeleton';

const TONES = {
  default: 'text-foreground',
  failed: 'text-status-failed-text',
  warning: 'text-status-warning-foreground',
  completed: 'text-status-completed-foreground',
} as const;

export type FigureTone = keyof typeof TONES;

/** Large numbers side by side in one card, ruled by hairlines. Set the columns with `className`. */
export function Figures({
  title,
  className,
  children,
}: {
  title?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-lg border bg-card shadow-xs">
      {title && <h2 className="px-5 pt-4 text-sm font-semibold">{title}</h2>}
      {/* The rule of each cell sits on its left and top edge; the outer ones are cut off. */}
      <div className="overflow-hidden">
        <div className={cn('-mt-px -ml-px grid', className)}>{children}</div>
      </div>
    </section>
  );
}

interface FigureProps {
  label: string;
  value: React.ReactNode;
  /** Time window, share or second number, under the value. */
  caption?: React.ReactNode;
  href?: string;
  /** A colour says something: red for lost work, amber for something to look at. */
  tone?: FigureTone;
  isLoading?: boolean;
  className?: string;
}

export function Figure({
  label,
  value,
  caption,
  href,
  tone = 'default',
  isLoading,
  className,
}: FigureProps) {
  const box = cn('block border-t border-l px-5 py-4', className);
  const content = (
    <>
      <span className="block text-xs text-muted-foreground">{label}</span>
      {isLoading ? (
        <Skeleton className="mt-2 h-6 w-14" />
      ) : (
        <span className={cn('mt-1 block text-2xl font-semibold tabular-nums', TONES[tone])}>
          {typeof value === 'string' ? <RollingText>{value}</RollingText> : value}
        </span>
      )}
      {caption && <span className="mt-0.5 block text-xs text-muted-foreground">{caption}</span>}
    </>
  );
  return href ? (
    <a
      href={href}
      className={cn(box, 'transition-colors hover:bg-accent/60 focus-visible:bg-accent')}
    >
      {content}
    </a>
  ) : (
    <div className={box}>{content}</div>
  );
}
