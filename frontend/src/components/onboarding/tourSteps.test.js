import { describe, expect, it } from 'vitest';
import { TOUR_ANCHORS, TOUR_STEPS } from './tourSteps';

// Pinned as a literal, same reasoning as HelpTab.test.jsx's SECTION_IDS: deriving this from
// App.jsx's route table would make the test agree with any typo instead of catching it.
const REAL_APP_ROUTES = [
  '/app/log',
  '/app/history',
  '/app/prs',
  '/app/routines',
  '/app/trends',
  '/app/settings',
  '/app/profile',
  '/app/help',
  '/app/contact',
];

describe('TOUR_STEPS', () => {
  it('has exactly eight steps', () => {
    expect(TOUR_STEPS).toHaveLength(8);
  });

  it('gives every step a unique id, in a stable order', () => {
    const ids = TOUR_STEPS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([
      'log-tab',
      'people-bar',
      'exercise-search',
      'add-exercise',
      'set-entry',
      'customize-exercise',
      'routines',
      'account-menu',
    ]);
  });

  // A typo in either tourSteps.js or the component carrying the matching data-tour-anchor
  // attribute is otherwise a silent no-spotlight with no error anywhere.
  it("anchors every step at a value actually declared in TOUR_ANCHORS", () => {
    const declared = new Set(Object.values(TOUR_ANCHORS));
    for (const step of TOUR_STEPS) {
      expect(declared.has(step.anchor), `${step.id} anchors an undeclared value: ${step.anchor}`).toBe(true);
    }
  });

  it('gives every step a non-empty title and body', () => {
    for (const step of TOUR_STEPS) {
      expect(step.title.trim(), `${step.id} has an empty title`).not.toBe('');
      expect(step.body.trim(), `${step.id} has an empty body`).not.toBe('');
    }
  });

  // The tour opens a weighted exercise for a brand-new person, where the weight is blank over a disabled "Enter a
  // weight" (TestFlight 1.4, 2026-11-25), so the steppers' step carries a sample draft.
  it('puts a sample weight in on the step that spotlights the steppers', () => {
    const steps = Object.fromEntries(TOUR_STEPS.map((s) => [s.id, s]));
    expect(steps['set-entry'].screen.sampleDraft).toBe(true);
    expect(steps['customize-exercise'].screen.sampleDraft).toBeUndefined();
    expect(steps['set-entry'].body).toMatch(/enter your weight and reps, then tap Log set/i);
  });

  // Nate, 2026-12-30: no step of its own for Log set, "because it is so obvious", and the routines step is about ready-made
  // programs and routines, and making your own.
  it('gives Log set no step of its own, and sends them to Explore for programs and routines', () => {
    expect(TOUR_STEPS.map((s) => s.anchor)).not.toContain('log-set');
    const { body } = TOUR_STEPS.find((s) => s.id === 'routines');
    expect(body).toMatch(/explore programs and routines.*build your own/i);
  });

  // Mirrors chartHelp.test.js's mutual-non-containment check: "Step N of 8" is rendered beside the
  // title, so two titles that overlap as substrings would make a Playwright getByText/getByRole
  // selector for one step ambiguous with another.
  it('keeps every title mutually non-containing', () => {
    const titles = TOUR_STEPS.map((s) => s.title);
    for (const a of titles) {
      for (const b of titles) {
        if (a !== b) expect(b.toLowerCase()).not.toContain(a.toLowerCase());
      }
    }
  });

  // Steps 5-6 (set-entry, customize-exercise) are the only ones that need an exercise
  // open on screen; every other step arranges the picker.
  it('declares exercise: "open" for steps 5-6 only', () => {
    const openIds = new Set(['set-entry', 'customize-exercise']);
    for (const step of TOUR_STEPS) {
      expect(step.screen.exercise).toBe(openIds.has(step.id) ? 'open' : 'none');
    }
  });

  it('points every step at a route that actually exists', () => {
    for (const step of TOUR_STEPS) {
      expect(REAL_APP_ROUTES, `${step.id} points at an unknown route: ${step.screen.route}`).toContain(step.screen.route);
    }
  });
});
