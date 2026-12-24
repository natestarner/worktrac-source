import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SiriTip from './SiriTip';
import { showSiriSetup, voiceStartAppName } from '../../lib/native';

vi.mock('../../lib/native', () => ({ voiceStartAppName: vi.fn(), showSiriSetup: vi.fn() }));

beforeEach(() => {
  localStorage.clear();
  voiceStartAppName.mockResolvedValue('Huddle Lower');
});

describe('SiriTip', () => {
  it("says the phrase with the person's own routine and this app's name", async () => {
    render(<SiriTip routineName="Upper Push" />);
    expect(await screen.findByText(/Hey Siri, start Upper Push in Huddle Lower/)).toBeInTheDocument();
  });

  it('says what to do the first time, and leads to the Siri switch', async () => {
    render(<SiriTip routineName="Upper Push" />);
    expect(await screen.findByText('The first time, say it with Huddle Lower open and tap Turn On.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Not working?' }));
    expect(showSiriSetup).toHaveBeenCalledTimes(1);
  });

  it('stays away once hidden', async () => {
    const { unmount } = render(<SiriTip routineName="Upper Push" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Hide Siri tip' }));
    expect(screen.queryByRole('note')).toBeNull();
    unmount();
    render(<SiriTip routineName="Upper Push" />);
    await Promise.resolve();
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('never shows where Siri cannot start a routine: the web, or an old iPhone', async () => {
    voiceStartAppName.mockResolvedValue(null);
    render(<SiriTip routineName="Upper Push" />);
    await Promise.resolve();
    expect(screen.queryByRole('note')).toBeNull();
  });
});
