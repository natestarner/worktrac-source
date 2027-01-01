import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WorkingOutNow from './WorkingOutNow';
import { OPEN_EXERCISE_MS } from '../../utils/workingOutNow';

const NOW = new Date('2026-12-29T18:00:00Z').getTime();
const MIN = 60_000;
let auth;
let open;
let live;
let timed;
vi.mock('../../context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: () => ({ openExercisesByPerson: open }) }));
vi.mock('../../context/TimedPlayContext', () => ({ useTimedPlay: () => ({ includes: (id) => timed.includes(id) }) }));
vi.mock('../../hooks/useLiveSession', () => ({ useLivePeople: (ids) => new Set(ids.filter((id) => live.includes(id))) }));

const [MAYA, CHRIS, ELI, SAM] = [1, 2, 3, 4];
const catalogById = new Map([
  [10, { id: 10, name: 'Barbell Bench Press' }],
  [11, { id: 11, name: 'Seated Cable Row' }],
  [12, { id: 12, name: 'Push-up' }],
]);
const onJoin = vi.fn();
const show = (joinable) => render(<WorkingOutNow personId={CHRIS} catalogById={catalogById} logged={[]} joinable={joinable} onJoin={onJoin} />);
const joins = () => screen.queryAllByRole('button', { name: /^Join in/ }).map((b) => b.getAttribute('aria-label'));

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  onJoin.mockClear();
  auth = {
    account: { membersSeeEveryone: true },
    people: [{ id: MAYA, name: 'Maya' }, { id: CHRIS, name: 'Chris' }, { id: ELI, name: 'Eli' }, { id: SAM, name: 'Sam' }],
  };
  open = { [MAYA]: { exerciseId: 10, leftScreenAt: NOW - 5 * MIN } };
  live = [MAYA, CHRIS, ELI, SAM];
  timed = [];
});
afterEach(() => vi.useRealTimers());

describe('"Working out now" on the Log page', () => {
  it('names the exercise and who has it open, and Join in opens it', () => {
    show();
    expect(screen.getByRole('region', { name: 'Working out now' })).toBeInTheDocument();
    expect(joins()).toEqual(['Join in: Barbell Bench Press, Maya']);
    fireEvent.click(screen.getByRole('button', { name: /^Join in/ }));
    expect(onJoin).toHaveBeenCalledWith(10);
  });

  // Nate, 2027-01-01: two answers on one page, and the wrong one was the big one.
  it('leaves out somebody whose routine can be joined, which says what they are really doing', () => {
    show(['Maya']);
    expect(joins()).toEqual([]);
  });

  it('names everybody on the same exercise in its one row', () => {
    open[ELI] = { exerciseId: 10, leftScreenAt: NOW - 9 * MIN };
    show();
    expect(joins()).toEqual(['Join in: Barbell Bench Press, Maya and Eli']);
  });

  it('shows the two newest of three, then all of them', () => {
    open[ELI] = { exerciseId: 11, leftScreenAt: NOW - MIN };
    open[SAM] = { exerciseId: 12, leftScreenAt: NOW - 20 * MIN };
    show();
    expect(joins()).toEqual(['Join in: Seated Cable Row, Eli', 'Join in: Barbell Bench Press, Maya']);
    fireEvent.click(screen.getByRole('button', { name: 'Show all 3' }));
    expect(joins()).toHaveLength(3);
    expect(screen.queryByRole('button', { name: /^Show all/ })).toBeNull();
  });

  it('says nothing where people can’t see each other', () => {
    auth.account.membersSeeEveryone = false;
    expect(show().container).toBeEmptyDOMElement();
  });

  it('leaves out somebody in a timed routine, whose workout is over, or whose exercise is not known here', () => {
    open = {
      [MAYA]: { exerciseId: 10, leftScreenAt: NOW - MIN },
      [ELI]: { exerciseId: 11, leftScreenAt: NOW - MIN },
      [SAM]: { exerciseId: 99, leftScreenAt: NOW - MIN },
    };
    timed = [MAYA];
    live = [MAYA, SAM];
    expect(show().container).toBeEmptyDOMElement();
  });

  it('goes by itself once their hour is up', () => {
    show();
    act(() => vi.advanceTimersByTime(OPEN_EXERCISE_MS - 5 * MIN - 1000));
    expect(joins()).toHaveLength(1);
    act(() => vi.advanceTimersByTime(1000));
    expect(joins()).toHaveLength(0);
  });
});
