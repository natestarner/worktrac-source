import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { addDays, todayStr } from '../../utils/dateRange';
import SummaryCards from './SummaryCards';

function overview(overrides = {}) {
  return {
    currentStreakWeeks: 1,
    streakMayBeLonger: false,
    workoutsThisWeek: 1,
    workoutsLastWeek: 0,
    volumeThisMonthLb: 2835,
    volumeLastMonthLb: 0,
    ...overrides,
  };
}

// The tiles a new person reads on day one. They said "+1 vs last week (0)" and "2835 lb (new)",
// which made someone stop and decode them; each now says it in words.
describe('SummaryCards wording', () => {
  it.each([
    [1, 0, 'None last week'],
    [0, 0, 'None last week either'],
    [3, 3, 'Same as last week'],
    [4, 2, '2 more than last week (2)'],
    [1, 3, '2 fewer than last week (3)'],
    // The tile already says 0 (Duet loop 6).
    [0, 3, '3 last week'],
  ])('%i workouts this week against %i last reads "%s"', (thisWeek, lastWeek, text) => {
    render(<SummaryCards overview={overview({ workoutsThisWeek: thisWeek, workoutsLastWeek: lastWeek })} defaultUnit="lb" />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('shows a first month of volume as the number, with what it lacks on its own line', () => {
    render(<SummaryCards overview={overview()} defaultUnit="lb" />);
    expect(screen.getByText('2,835 lb')).toBeInTheDocument();
    expect(screen.getByText('Nothing the 30 days before to compare')).toBeInTheDocument();
    expect(screen.queryByText(/\(new\)/)).toBeNull();
  });

  it('still compares against the month before when there is one', () => {
    render(<SummaryCards overview={overview({ volumeLastMonthLb: 2000, volumeThisMonthLb: 2500 })} defaultUnit="lb" />);
    expect(screen.getByText('+25% vs last month')).toBeInTheDocument();
    expect(screen.queryByText('Nothing the 30 days before to compare')).toBeNull();
  });
});

// Volume adds up weight, so a month of push-ups is 0 lb without being a month of nothing.
describe('SummaryCards with no weighted sets', () => {
  const none = { volumeThisMonthLb: 0, volumeLastMonthLb: 0 };

  it('says so when there were sets', () => {
    render(<SummaryCards overview={overview({ ...none, workoutDays: [{ date: todayStr(), setCount: 3 }] })} defaultUnit="lb" />);
    expect(screen.getByText('No weighted sets in the last 30 days')).toBeInTheDocument();
  });

  it('says there were none when the last ones are older', () => {
    render(<SummaryCards overview={overview({ ...none, workoutDays: [{ date: addDays(todayStr(), -30), setCount: 3 }] })} defaultUnit="lb" />);
    expect(screen.getByText('No sets logged in the last 30 days')).toBeInTheDocument();
  });
});

describe('SummaryCards streak', () => {
  it('counts the weeks, and says there may be more where a Free window hides them', () => {
    const { rerender } = render(<SummaryCards overview={overview({ currentStreakWeeks: 105 })} defaultUnit="lb" />);
    expect(screen.getByText('105 weeks')).toBeInTheDocument();
    rerender(<SummaryCards overview={overview({ currentStreakWeeks: 13, streakMayBeLonger: true })} defaultUnit="lb" />);
    expect(screen.getByText('13+ weeks')).toBeInTheDocument();
  });
});
