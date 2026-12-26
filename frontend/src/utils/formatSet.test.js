import { describe, expect, it } from 'vitest';
import { formatSet, formatSetSpaced, formatTarget, targetSetsText } from './formatSet';

describe('formatSet', () => {
  it('formats compactly with a multiplication sign', () => {
    expect(formatSet({ weight: 135, reps: 8, unit: 'lb' })).toBe('135lb×8');
  });

  it('defaults to lb when unit is missing', () => {
    expect(formatSet({ weight: 135, reps: 8 })).toBe('135lb×8');
  });
});

describe('formatSetSpaced', () => {
  it('formats with spaces around the multiplication sign', () => {
    expect(formatSetSpaced({ weight: 60, reps: 5, unit: 'kg' })).toBe('60 kg × 5');
  });
});

// A weight of 0 is bodyweight, not a blank -- "0lb×10" on a pull-up read as a forgotten field.
describe('formatSet with a bodyweight set', () => {
  it('reads BW in place of a zero weight, whatever the unit', () => {
    expect(formatSet({ weight: 0, reps: 10, unit: 'lb' })).toBe('BW×10');
    expect(formatSet({ weight: 0, reps: 10, unit: 'kg' })).toBe('BW×10');
    expect(formatSetSpaced({ weight: 0, reps: 10, unit: 'lb' })).toBe('BW × 10');
  });

  // The API sends weights as strings off a BigDecimal ("0.00"), and a draft can hold "0".
  it('treats a zero sent as text the same way', () => {
    expect(formatSet({ weight: '0.00', reps: 8 })).toBe('BW×8');
    expect(formatSetSpaced({ weight: '0', reps: 8 })).toBe('BW × 8');
  });

  it('leaves any added load as a weight', () => {
    expect(formatSet({ weight: 25, reps: 6, unit: 'lb' })).toBe('25lb×6');
  });

  it('still shows a bodyweight hold as a bare time', () => {
    expect(formatSet({ weight: 0, reps: 0, durationSeconds: 45 })).toBe('0:45');
  });
});

// A hold is the second measure a set can carry (see the exercises.tracking_type discriminator).
// Times are m:ss via formatRestTime, the app's one seconds-to-clock formatter, so a duration reads
// the same here as in the stepper, the hold timer and the rest timer.
describe('formatSet with a duration', () => {
  it('shows a bodyweight hold as a bare time, with no weight or multiplication sign', () => {
    expect(formatSet({ weight: 0, reps: 0, durationSeconds: 45, unit: 'lb' })).toBe('0:45');
    expect(formatSetSpaced({ weight: 0, reps: 0, durationSeconds: 45, unit: 'lb' })).toBe('0:45');
  });

  it('shows added load alongside the time once there is any', () => {
    expect(formatSet({ weight: 25, reps: 0, durationSeconds: 90, unit: 'lb' })).toBe('25lb×1:30');
    expect(formatSetSpaced({ weight: 25, reps: 0, durationSeconds: 90, unit: 'lb' })).toBe('25 lb × 1:30');
  });

  it('pads seconds past the minute mark', () => {
    expect(formatSet({ weight: 0, reps: 0, durationSeconds: 63, unit: 'lb' })).toBe('1:03');
  });

  // The marker for "this is a hold" is durationSeconds, never reps === 0 -- 0 reps is also a legal
  // strength value (a failed set), and reading it as a hold would render it as a time.
  it('does not treat a zero-rep strength set as a hold', () => {
    expect(formatSet({ weight: 135, reps: 0, unit: 'lb' })).toBe('135lb×0');
    expect(formatSet({ weight: 135, reps: 0, durationSeconds: null, unit: 'lb' })).toBe('135lb×0');
  });
});


// A trainer's prescribed target. Unlike a logged set it can be PARTIAL, which is the whole reason
// it does not reuse formatSetSpaced -- that one assumes both halves and renders "undefined lb × 5".
describe('formatTarget', () => {
  it('renders both halves when both are prescribed', () => {
    expect(formatTarget({ targetWeight: 185, targetReps: 5, targetUnit: 'lb' })).toBe('185 lb × 5');
  });

  it('keeps the unit the target was written in', () => {
    expect(formatTarget({ targetWeight: 100, targetReps: 5, targetUnit: 'kg' })).toBe('100 kg × 5');
  });

  // "135 lb, as many as you get" is a real prescription, not a half-written one.
  it("writes a tile's target tight, as a set's pill does", () => {
    expect(formatTarget({ targetWeight: 187.5, targetReps: 10, targetUnit: 'lb' }, { tight: true })).toBe('187.5lb×10');
    expect(formatTarget({ targetWeight: 60, targetUnit: 'kg' }, { tight: true })).toBe('60kg');
    expect(formatTarget({ targetReps: 5 }, { tight: true })).toBe('5 reps');
  });

  it('renders a weight with reps left open', () => {
    expect(formatTarget({ targetWeight: 135, targetUnit: 'lb' })).toBe('135 lb');
  });

  // And so is "5 reps at whatever you can manage".
  it('renders reps with the weight left open', () => {
    expect(formatTarget({ targetReps: 5 })).toBe('5 reps');
    expect(formatTarget({ targetReps: 1 })).toBe('1 rep');
  });

  // ⚠️ Null, never an empty string: the caller renders nothing at all rather than an empty row,
  // and an empty string would still be truthy enough to draw the "Target" label beside nothing.
  it('answers null when nothing is prescribed', () => {
    expect(formatTarget({})).toBeNull();
    expect(formatTarget()).toBeNull();
    expect(formatTarget({ targetWeight: null, targetReps: null, targetUnit: null })).toBeNull();
  });

  // The server sends a BigDecimal, which arrives as 185 or 185.5 -- never as a trailing-zero
  // string. Number() keeps it that way rather than printing "185.00" on the gym floor.
  it('does not print trailing zeros from the decimal column', () => {
    expect(formatTarget({ targetWeight: 185.0, targetReps: 5, targetUnit: 'lb' })).toBe('185 lb × 5');
    expect(formatTarget({ targetWeight: 182.5, targetReps: 5, targetUnit: 'lb' })).toBe('182.5 lb × 5');
  });

  // A target of zero reps cannot be stored (CK_routine_exercises_target_reps), but zero WEIGHT is
  // legitimate -- a bodyweight prescription -- and must not be read as "no target".
  it('treats a zero weight as a real target rather than an absent one', () => {
    expect(formatTarget({ targetWeight: 0, targetReps: 10, targetUnit: 'lb' })).toBe('0 lb × 10');
  });
});

describe('timed routine sets (phase 5)', () => {
  // Duet loop 5, N1: only what was RECORDED is shown; the missing half used to be a dash.
  it('a weight not recorded is left out, never read as bodyweight', () => {
    expect(formatSet({ weight: 0, reps: 10, unit: 'lb', weightNotRecorded: true })).toBe('10 reps');
    expect(formatSetSpaced({ weight: 0, reps: 1, unit: 'lb', weightNotRecorded: true })).toBe('1 rep');
  });

  it('reps not recorded are left out, never read as a failed set (V148)', () => {
    expect(formatSetSpaced({ weight: 35, reps: 0, unit: 'lb', repsNotRecorded: true })).toBe('35 lb');
    expect(formatSet({ weight: 35, reps: 0, unit: 'lb', repsNotRecorded: true })).toBe('35lb');
    expect(formatSetSpaced({ weight: 0, reps: 0, unit: 'lb', repsNotRecorded: true })).toBe('BW');
    expect(formatSetSpaced({ weight: 0, reps: 0, unit: 'lb', weightNotRecorded: true, repsNotRecorded: true })).toBe('—');
  });

  it("a rep step's time follows the set, after a middot", () => {
    expect(formatSet({ weight: 135, reps: 8, unit: 'lb', elapsedSeconds: 50 })).toBe('135lb×8 · 0:50');
    expect(formatSetSpaced({ weight: 0, reps: 12, unit: 'lb', elapsedSeconds: 75 })).toBe('BW × 12 · 1:15');
    expect(formatSetSpaced({ weight: 35, reps: 0, unit: 'lb', repsNotRecorded: true, elapsedSeconds: 40 })).toBe('35 lb · 0:40');
    expect(formatSet({ weight: 0, reps: 0, unit: 'lb', weightNotRecorded: true, repsNotRecorded: true, elapsedSeconds: 30 })).toBe('0:30');
  });
});

describe('targetSetsText: a different target each round', () => {
  const set = (targetWeight, targetReps) => ({ targetWeight, targetReps, targetUnit: targetWeight == null ? null : 'lb' });
  const PULL_UP = { loadType: 'bodyweight' };
  it.each([
    ['the weight changes', [set(95, 12), set(115, 10), set(135, 8)], null, '95×12, 115×10, 135×8 lb'],
    ['only the reps change', [set(135, 12), set(135, 10), set(135, 8)], null, '135 lb × 12, 10, 8'],
    ['every round alike', [set(95, 12), set('95.00', 12)], null, '95 lb × 12'],
    ['bodyweight, then some added', [set(null, 15), set(0, 12), set(5, 10)], PULL_UP, 'BW×15, BW×12, 5×10 lb'],
    ['no weight at all', [set(null, 15), set(null, 12)], null, '15, 12 reps'],
    ['weights with no reps', [set(95, null), set(115, null)], null, '95, 115 lb'],
    ['a round left blank', [set(95, 12), set(null, null), set(135, null)], null, '95×12, –, 135×– lb'],
    ['nothing planned', [set(null, null), set(null, null)], null, null],
  ])('%s', (_, sets, exercise, text) => expect(targetSetsText(sets, exercise)).toBe(text));
});
