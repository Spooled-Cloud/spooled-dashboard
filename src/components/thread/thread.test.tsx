import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@/test/utils';
import { liveLanes } from '@/lib/dashboard/operations';
import { RollingText } from '@/components/ui/rolling-text';
import { LiveLine } from './LiveLine';
import { RunsAheadPanel } from './RunsAheadPanel';
import { SlotPips } from './SlotPips';
import { spoolLevel } from './SpoolGlyph';

type Listener = (event: { type: string; payload: Record<string, unknown> }) => void;
const listeners = new Set<Listener>();
vi.mock('@/lib/websocket', () => ({
  useWebSocketEvents: (listener: Listener) => {
    listeners.clear();
    listeners.add(listener);
  },
}));

const queue = (name: string, pending = 0, processing = 0, paused = false) => ({
  name,
  pending,
  processing,
  paused,
});

describe('liveLanes', () => {
  it('keeps the busiest queues in the order of their names and adds up the rest', () => {
    const queues = ['f', 'e', 'd', 'c', 'b', 'a'].map((name, i) => queue(name, i * 10, 1));
    const lanes = liveLanes(queues, { pending: 157, processing: 8 });
    expect(lanes.map((lane) => lane.label)).toEqual(['a', 'b', 'c', 'd', 'e', '1 other queue']);
    expect(lanes[5]).toMatchObject({ name: null, pending: 7, processing: 3 });
  });

  it('has no lane for other queues when there are none', () => {
    expect(liveLanes([queue('a', 2)], { pending: 2, processing: 0 })).toHaveLength(1);
  });
});

describe('LiveLine', () => {
  const lanes = liveLanes([queue('emails', 3), queue('a/b', 1, 0, true)], undefined);
  const animate = vi.fn(() => ({}) as Animation);

  beforeEach(() => {
    animate.mockClear();
    Object.defineProperty(SVGElement.prototype, 'animate', { value: animate, configurable: true });
  });
  afterEach(() => {
    Reflect.deleteProperty(SVGElement.prototype, 'animate');
    vi.restoreAllMocks();
  });

  const send = (type: string, payload: Record<string, unknown>) =>
    act(() => listeners.forEach((listener) => listener({ type, payload })));

  it('says in words and links what the drawing shows', () => {
    render(
      <LiveLine queues={lanes} processing={2} completed24h={1234} deadletter={5} workers={1} />
    );
    expect(screen.getByRole('heading', { name: 'Jobs right now' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'emails' })).toHaveAttribute('href', '/queues/emails');
    expect(screen.getByRole('link', { name: 'a/b' })).toHaveAttribute('href', '/queues/a%2Fb');
    expect(screen.getByText('paused')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '2 running · 1 worker' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '1,234 completed in 24 h' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '5 in dead letter' })).toHaveAttribute(
      'href',
      '/jobs/dlq'
    );
  });

  it('says when jobs wait and no worker is there to take them', () => {
    render(<LiveLine queues={lanes} processing={0} completed24h={0} deadletter={0} workers={0} />);
    expect(screen.getByText(/no worker connected/)).toBeInTheDocument();
  });

  it('sends a dot on its way for each thing that happens to a job', () => {
    render(<LiveLine queues={lanes} processing={0} completed24h={0} deadletter={0} />);
    send('job.created', { queue_name: 'emails' });
    send('job.status', { queue_name: 'emails', new_status: 'processing' });
    send('job.status', { queue_name: 'emails', new_status: 'scheduled' });
    send('job.status', { queue_name: 'emails', new_status: 'deadletter' });
    send('job.completed', { queue_name: 'emails' });
    expect(animate).toHaveBeenCalledTimes(5);
    // A queue that is not drawn has nowhere to come from, but its result still counts.
    send('job.created', { queue_name: 'unknown' });
    expect(animate).toHaveBeenCalledTimes(5);
    send('job.completed', { queue_name: 'unknown' });
    expect(animate).toHaveBeenCalledTimes(6);
  });

  it('never has more than 48 dots on their way', () => {
    render(<LiveLine queues={lanes} processing={0} completed24h={0} deadletter={0} />);
    for (let i = 0; i < 60; i++) send('job.created', { queue_name: 'emails' });
    expect(animate).toHaveBeenCalledTimes(48);
  });

  it('moves nothing for someone who asked for less motion', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) => ({ matches: query.includes('reduce') }) as MediaQueryList
    );
    render(<LiveLine queues={lanes} processing={0} completed24h={0} deadletter={0} />);
    send('job.created', { queue_name: 'emails' });
    expect(animate).not.toHaveBeenCalled();
  });
});

describe('the small pieces', () => {
  it('keeps a few jobs visible beside a long queue, and an empty spool empty', () => {
    expect(spoolLevel(0, 5000)).toBe(0);
    expect(spoolLevel(undefined, 5000)).toBe(0);
    expect(spoolLevel(1, 5000)).toBe(0.12);
    expect(spoolLevel(5000, 5000)).toBe(1);
  });

  it('lights one slot for each running job, and at least one of many', () => {
    const lit = (busy: number, slots: number) => {
      const { container, unmount } = render(<SlotPips busy={busy} slots={slots} />);
      const counts = [
        container.querySelectorAll('.slot-lit').length,
        container.querySelectorAll('.rounded-full').length,
      ];
      unmount();
      return counts;
    };
    expect(lit(2, 5)).toEqual([2, 5]);
    expect(lit(0, 5)).toEqual([0, 5]);
    expect(lit(1, 200)).toEqual([1, 16]);
    expect(lit(200, 200)).toEqual([16, 16]);
    expect(lit(3, 0)).toEqual([0, 0]);
  });

  it('is plain text again once a number has rolled', () => {
    vi.useFakeTimers();
    try {
      const { container, rerender } = render(<RollingText>99</RollingText>);
      rerender(<RollingText>100</RollingText>);
      expect(screen.getByText('100')).toBeInTheDocument();
      expect(container.querySelectorAll('.roll-in').length).toBeGreaterThan(0);
      act(() => vi.advanceTimersByTime(500));
      expect(container.querySelectorAll('.roll-in')).toHaveLength(0);
      expect(container).toHaveTextContent(/^100$/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows no panel of coming runs when every schedule is paused', () => {
    const { container } = render(<RunsAheadPanel schedules={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
