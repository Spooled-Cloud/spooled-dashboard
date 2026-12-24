import * as React from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils/cn';

/** A card that holds rows from edge to edge: a title line, then the list. */
export function Panel({
  title,
  href,
  linkLabel = 'View all',
  children,
  className,
}: {
  title: string;
  href?: string;
  linkLabel?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('overflow-hidden rounded-lg border bg-card shadow-xs', className)}>
      <div className="flex items-center justify-between gap-3 border-b px-5 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {href && (
          <a
            href={href}
            className="flex items-center gap-0.5 text-xs text-muted-foreground hover:text-primary"
          >
            {linkLabel} <ChevronRight className="h-3 w-3" />
          </a>
        )}
      </div>
      {children}
    </section>
  );
}

/** A label and its value on one line, for the rows of a list. */
export function Fact({
  label,
  children,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { label: string }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5" {...props}>
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium tabular-nums">{children}</span>
    </span>
  );
}

/** Explains something. It has no border, because there is nothing to do in it. */
export function Note({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <p
      className={cn('rounded-lg bg-accent/70 px-4 py-3 text-sm text-accent-foreground', className)}
    >
      {children}
    </p>
  );
}
