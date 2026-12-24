import * as React from 'react';
import { cn } from '@/lib/utils/cn';
import { SpoolDrawing } from './SpoolDrawing';

interface AuthFrameProps {
  title: string;
  subtitle?: React.ReactNode;
  /** Beside the drawing on a wide screen. */
  tagline?: string;
  children: React.ReactNode;
  /** Room for more than a short form. */
  wide?: boolean;
}

/** The frame of every page somebody sees before they are signed in. */
export function AuthFrame({
  title,
  subtitle,
  tagline = 'Follow every job, from enqueue to done.',
  children,
  wide = false,
}: AuthFrameProps) {
  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-background lg:flex-row">
      <div className="relative h-36 shrink-0 bg-sidebar lg:h-auto lg:w-[44%]">
        <div className="lg:hidden">
          <SpoolDrawing variant="band" />
        </div>
        <div className="hidden lg:block">
          <SpoolDrawing variant="side" />
        </div>
        <div className="relative hidden h-full flex-col justify-between p-10 lg:flex">
          <a href="https://spooled.cloud" className="self-start">
            <img src="/logo-horizontal-light.svg" alt="Spooled Cloud" className="-ml-2.5 h-12" />
          </a>
          <p className="max-w-sm text-2xl leading-snug font-medium text-balance text-white">
            {tagline}
          </p>
        </div>
      </div>

      <main
        id="main-content"
        tabIndex={-1}
        className="relative flex flex-1 flex-col items-center px-6 py-10 outline-hidden lg:justify-center lg:py-24"
      >
        <div className={cn('w-full', wide ? 'max-w-lg' : 'max-w-sm')}>
          <img src="/logo-horizontal.svg" alt="Spooled Cloud" className="mb-8 h-12 lg:hidden" />
          <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-2 text-sm text-muted-foreground">{subtitle}</p>}
          <div className="mt-8">{children}</div>
        </div>
      </main>
    </div>
  );
}
