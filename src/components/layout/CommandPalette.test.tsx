import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@/test/utils';
import { queuesAPI } from '@/lib/api/queues';
import { CommandPalette, jobTarget, matches } from './CommandPalette';

vi.mock('@/lib/hooks/use-runtime-features', () => ({
  useRuntimeFeatures: () => ({ enableWorkflows: true, enableSchedules: false }),
}));

const ID = '3339119e-0b0a-4c1d-9b5e-5a1f0c2d3e4f';

describe('CommandPalette', () => {
  beforeEach(() => {
    vi.spyOn(queuesAPI, 'list').mockResolvedValue({
      complete: true,
      queues: [{ name: 'invoice-pdf' }, { name: 'order-emails' }],
    } as Awaited<ReturnType<typeof queuesAPI.list>>);
  });

  it('opens from the keyboard, finds a queue and leaves out what is switched off', async () => {
    const user = userEvent.setup();
    render(<CommandPalette />);
    await user.keyboard('{Control>}k{/Control}');
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(await screen.findByRole('option', { name: 'invoice-pdf' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Workflows' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Schedules' })).not.toBeInTheDocument();

    await user.type(screen.getByRole('combobox'), 'inv');
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'invoice-pdf',
    ]);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('still leads to the pages when the queues cannot be read', async () => {
    vi.spyOn(queuesAPI, 'list').mockRejectedValue(new Error('down'));
    const user = userEvent.setup();
    render(<CommandPalette />);
    await user.click(screen.getByRole('button', { name: /jump to a page/i }));
    expect(await screen.findByRole('option', { name: 'Billing' })).toBeInTheDocument();
  });

  it('takes a whole job number to the job and the start of one to the list', () => {
    expect(jobTarget(` ${ID.toUpperCase()} `)).toBe(`/jobs/${ID}`);
    expect(jobTarget('3339119e')).toBe('/jobs?search=3339119e');
    expect(jobTarget('billing')).toBeNull();
    expect(jobTarget('dead')).toBeNull();
  });

  it('matches whole words and their beginnings, not scattered letters', () => {
    expect(matches('page API Keys', 'key api')).toBe(1);
    expect(matches('Jobs that run', 'inv', ['processing', 'active'])).toBe(0);
  });
});
