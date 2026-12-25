import { useEffect, useMemo, useState } from 'react';
import { Command } from 'cmdk';
import { Briefcase, Search } from 'lucide-react';
import { SpoolGlyph } from '@/components/thread/SpoolGlyph';
import { queuesAPI } from '@/lib/api/queues';
import { useRuntimeFeatures } from '@/lib/hooks/use-runtime-features';
import { enabledNavigation, settingsNavigation } from './navigation';

const JOB_VIEWS = [
  { label: 'Jobs that wait', href: '/jobs?status=pending', keywords: ['pending', 'backlog'] },
  { label: 'Jobs that run', href: '/jobs?status=processing', keywords: ['processing', 'active'] },
  { label: 'Jobs that failed', href: '/jobs/dlq', keywords: ['dead', 'dlq', 'errors'] },
];

const FULL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID_START = /^[0-9a-f][0-9a-f-]{5,}$/i;

/** Where a typed job number leads: the job itself, or the list of all that begin like it. */
export function jobTarget(typed: string): string | null {
  const text = typed.trim();
  if (FULL_ID.test(text)) return `/jobs/${text.toLowerCase()}`;
  return ID_START.test(text) ? `/jobs?search=${encodeURIComponent(text)}` : null;
}

/** Every typed word has to be in the entry; cmdk's own matching also finds scattered letters. */
export function matches(value: string, search: string, keywords: string[] = []): number {
  const text = [value, ...keywords].join(' ').toLowerCase();
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return words.every((word) => text.includes(word)) ? 1 : 0;
}

const ITEM =
  'flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground';
const GROUP =
  '**:[[cmdk-group-heading]]:px-3 **:[[cmdk-group-heading]]:pt-3 **:[[cmdk-group-heading]]:pb-1 **:[[cmdk-group-heading]]:text-xs **:[[cmdk-group-heading]]:text-muted-foreground';

/** Jump to any page, queue or job from the keyboard. */
export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [queues, setQueues] = useState<string[]>([]);
  const [shortcut, setShortcut] = useState('Ctrl K');
  const pages = enabledNavigation(useRuntimeFeatures());

  useEffect(() => {
    if (/mac|iphone|ipad/i.test(navigator.platform)) setShortcut('⌘K');
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'k' || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      setOpen((isOpen) => !isOpen);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    setTyped('');
    let isCurrent = true;
    queuesAPI
      .list()
      .then((list) => isCurrent && setQueues(list.queues.map((queue) => queue.name)))
      .catch(() => undefined); // the pages can still be reached
    return () => {
      isCurrent = false;
    };
  }, [open]);

  const job = useMemo(() => jobTarget(typed), [typed]);
  const go = (href: string) => {
    setOpen(false);
    window.location.assign(href);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Jump to a page, queue or job"
        className="flex h-9 shrink-0 items-center gap-2 rounded-md border border-input bg-background px-2.5 text-sm text-muted-foreground transition-colors hover:border-ring hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden md:w-56 lg:w-64"
      >
        <Search className="h-4 w-4 shrink-0" />
        <span className="hidden md:inline">Jump to…</span>
        <kbd className="ml-auto hidden rounded-sm border bg-card px-1.5 py-0.5 font-sans text-xs md:inline">
          {shortcut}
        </kbd>
      </button>

      <Command.Dialog
        open={open}
        onOpenChange={setOpen}
        label="Jump to a page, queue or job"
        loop
        filter={matches}
        overlayClassName="fixed inset-0 z-50 bg-sidebar/50 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0"
        contentClassName="fixed top-[14dvh] left-1/2 z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-xl border bg-card shadow-2xl data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
      >
        <div className="flex items-center gap-3 border-b px-4">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <Command.Input
            value={typed}
            onValueChange={setTyped}
            placeholder="A page, a queue, or a job ID"
            className="h-12 w-full bg-transparent text-base outline-hidden placeholder:text-muted-foreground"
          />
        </div>
        <Command.List className="max-h-[min(24rem,60dvh)] scrollbar-thin overflow-y-auto p-2">
          <Command.Empty className="px-3 py-8 text-center text-sm text-muted-foreground">
            Nothing is called that.
          </Command.Empty>
          {job && (
            <Command.Group heading="Job" className={GROUP} forceMount>
              <Command.Item
                value={`job ${typed}`}
                forceMount
                onSelect={() => go(job)}
                className={ITEM}
              >
                <Briefcase className="h-4 w-4 text-muted-foreground" />
                <span className="truncate">
                  {job.startsWith('/jobs/') ? 'Open job' : 'Jobs that begin with'}{' '}
                  <span className="font-mono">{typed.trim()}</span>
                </span>
              </Command.Item>
            </Command.Group>
          )}
          {queues.length > 0 && (
            <Command.Group heading="Queues" className={GROUP}>
              {queues.map((name) => (
                <Command.Item
                  key={name}
                  value={`queue ${name}`}
                  onSelect={() => go(`/queues/${encodeURIComponent(name)}`)}
                  className={ITEM}
                >
                  <SpoolGlyph level={0.6} className="h-4 w-4" />
                  <span className="truncate">{name}</span>
                </Command.Item>
              ))}
            </Command.Group>
          )}
          <Command.Group heading="Jobs" className={GROUP}>
            {JOB_VIEWS.map((view) => (
              <Command.Item
                key={view.href}
                value={view.label}
                keywords={view.keywords}
                onSelect={() => go(view.href)}
                className={ITEM}
              >
                <Briefcase className="h-4 w-4 text-muted-foreground" />
                {view.label}
              </Command.Item>
            ))}
          </Command.Group>
          <Command.Group heading="Pages" className={GROUP}>
            {[...pages, ...settingsNavigation].map((page) => (
              <Command.Item
                key={page.href}
                value={`page ${page.label}`}
                onSelect={() => go(page.href)}
                className={ITEM}
              >
                <page.Icon className="h-4 w-4 text-muted-foreground" />
                {page.label}
              </Command.Item>
            ))}
          </Command.Group>
        </Command.List>
      </Command.Dialog>
    </>
  );
}
