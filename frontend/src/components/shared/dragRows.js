// What every reorderable list hands dnd-kit (the routine builder, the Routines list, the program builder).

// One object for good: useSensor keys its memoization off its IDENTITY, so a fresh literal every render rebuilds
// the sensor and reattaches dnd-kit's document-level pointer listeners.
export const POINTER_SENSOR_OPTIONS = { activationConstraint: { distance: 4 } };

// dnd-kit's own instructions describe its keyboard sensor's pick-up/move/drop, which is deliberately not
// registered: the arrow keys on a grip are each list's own. Call it once, outside the component.
export function dragInstructions(thing) {
  return {
    screenReaderInstructions: {
      draggable: `To reorder this ${thing}, press and drag its grip handle with a mouse or touch. Or, with the handle focused, press the up or down arrow key to move it one position at a time.`,
    },
  };
}
