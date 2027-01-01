import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import AddToProgramSheet from './AddToProgramSheet';
import { draftFromProgram, setWeekCount } from './programDraft';

const push = { id: 1, name: 'Push', exercises: [] };
const program = (id, name, weeks, over = {}) => ({
  id, name, timesAround: 1, editable: true, mine: null,
  workouts: weeks.flatMap((names, i) => names.map((n, j) => ({ id: id * 100 + i * 10 + j, week: i + 1, routineId: 50 + j, name: n }))), ...over,
});
let held = [];
let programDraft = null;
let opened = null;
vi.mock('../../hooks/usePrograms', () => ({ usePrograms: () => ({ programs: held, active: null }) }));
vi.mock('../../hooks/useRoutines', () => ({ useRoutines: () => ({ routines: [push], everyRoutine: [push] }) }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: () => ({ programDraft }) }));
vi.mock('./useOpenProgramBuilder', () => ({ useOpenProgramBuilder: () => ({ openProgramBuilder: (id, draft, into) => { opened = { id, draft: draft(), into }; } }) }));

const names = (draft) => draft.weeks.map((w) => w.rows.map((r) => r.name));
const tap = (name) => fireEvent.click(screen.getByRole('button', { name }));
const show = () => render(<AddToProgramSheet routine={push} personId={7} onClose={vi.fn()} />);

beforeEach(() => {
  programDraft = null;
  opened = null;
});

it('asks which program and which week, and opens the builder with it there', () => {
  held = [program(3, 'Strong', [['Legs'], ['Legs']]), program(4, 'Coach’s', [['Legs']], { editable: false })];
  show();
  expect(screen.queryByText('Coach’s')).toBeNull(); // somebody else's to change
  tap(/^Strong/);
  tap(/^Week 2/);
  expect(opened).toMatchObject({ id: 3, into: 1 });
  expect(names(opened.draft)).toEqual([['Legs'], ['Legs', 'Push']]);
});

it('adds to the changes already waiting in that program', () => {
  held = [program(3, 'Strong', [['Legs']])];
  programDraft = setWeekCount(draftFromProgram(held[0]), 2);
  show();
  tap(/^Strong/);
  tap(/^Week 2 ?Empty/);
  expect(names(opened.draft)).toEqual([['Legs'], ['Push']]);
});

it('starts a new program with it', () => {
  held = [];
  show();
  tap(/^New program/);
  expect(opened.id).toBeNull();
  expect(names(opened.draft)[0]).toEqual(['Push']);
});
