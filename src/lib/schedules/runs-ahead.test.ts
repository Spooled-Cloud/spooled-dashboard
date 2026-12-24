import { describe, expect, it } from 'vitest';
import { MAX_BEADS, runsAhead } from './runs-ahead';

const from = new Date('2026-12-24T10:07:30Z');
const until = new Date('2026-12-25T10:07:30Z');
const schedule = (cron_expression: string, next_run: string, timezone = 'UTC') => ({
  cron_expression,
  timezone,
  next_run,
  enabled: true,
});
const iso = (runs: Date[]) => runs.map((run) => run.toISOString().slice(0, 16));

describe('runsAhead', () => {
  it('lists every run of the window, in the time zone of the schedule', () => {
    const { runs, isDense } = runsAhead(
      schedule('0 2,14 * * *', '2026-12-24T13:00:00Z', 'Europe/Berlin'),
      from,
      until
    );
    expect(iso(runs)).toEqual(['2026-12-24T13:00', '2026-12-25T01:00']);
    expect(isDense).toBe(false);
  });

  it('reads six fields with the seconds first, as the server does', () => {
    const { runs } = runsAhead(schedule('0 30 11 * * *', '2026-12-24T11:30:00Z'), from, until);
    expect(iso(runs)).toEqual(['2026-12-24T11:30']);
  });

  it('shows only the run the server announced when it reads the expression differently', () => {
    const { runs } = runsAhead(schedule('0 * * * *', '2026-12-24T10:20:00Z'), from, until);
    expect(iso(runs)).toEqual(['2026-12-24T10:20']);
  });

  it('shows only the announced run for an expression or a time zone it does not know', () => {
    for (const plan of [
      schedule('every monday', '2026-12-24T12:00:00Z'),
      schedule('0 * * * *', '2026-12-24T11:00:00Z', 'Mars/Olympus'),
    ]) {
      expect(runsAhead(plan, from, until).runs).toHaveLength(1);
    }
  });

  it('calls a schedule that runs every minute dense and lists no more than it draws', () => {
    const { runs, isDense } = runsAhead(schedule('* * * * *', '2026-12-24T10:08:00Z'), from, until);
    expect(isDense).toBe(true);
    expect(runs).toHaveLength(MAX_BEADS);
  });

  it('draws the runs to come while the server is late with one', () => {
    const { runs } = runsAhead(schedule('0 */6 * * *', '2026-12-24T06:00:00Z'), from, until);
    expect(iso(runs)).toEqual([
      '2026-12-24T12:00',
      '2026-12-24T18:00',
      '2026-12-25T00:00',
      '2026-12-25T06:00',
    ]);
  });

  it('has nothing to show for a paused schedule or a run after the window', () => {
    const paused = { ...schedule('0 * * * *', '2026-12-24T11:00:00Z'), enabled: false };
    expect(runsAhead(paused, from, until).runs).toEqual([]);
    expect(runsAhead(schedule('0 8 * * 1', '2026-12-28T08:00:00Z'), from, until).runs).toEqual([]);
  });
});
