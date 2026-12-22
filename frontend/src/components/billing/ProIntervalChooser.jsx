import { useId } from 'react';

// Monthly vs yearly for the PRO card, owned by that card.
//
// ⚠️ PRO HAS ITS OWN INTERVAL, AND IT IS ON THE PRO CARD. It used to be the Plus card's PlanChooser,
// whose value silently also priced Pro and decided which bands Pro listed -- with nothing on the Pro
// card saying so. App Review (1.3.0, 2026-11-23, guideline 2.1(b)) could not find the monthly Pro
// subscriptions because the screen sat on Yearly, and Pro Unlimited, which the App Store sells
// monthly only, vanished outright. A trainer reading the Pro card should never need to know that a
// control in somebody else's card changes their price.
//
// Drawn as the app's segmented switch (Duet loop 5, N15), with the yearly saving as a small tag on
// Yearly where one is passed (the web only; the store channel passes none). Still a real radio
// group under the look: the inputs are visually hidden, not removed, so arrow keys, one tab stop and
// the radios' names all stay as they were.
//
// ⚠️ LABELS. Each radio's accessible name is "Pro monthly" / "Pro yearly", not the visible
// "Monthly" / "Yearly": the Plus card's radios are named "Monthly: $3.99 / month" and
// "Yearly: $29 / year ...", and "Monthly" is a substring of the first -- Playwright's default name
// match is a case-insensitive substring, so the bare word would make every existing selector for a
// Plus interval match two radios. "Pro monthly" neither contains nor is contained by either.
// The accessible name still contains the visible word (WCAG 2.5.3, label in name).
//
// `intervals` is what can actually be bought on this card (the store channel can lack one
// interval entirely); with only one there is nothing to choose and nothing is rendered.
const LABELS = { MONTH: 'Monthly', YEAR: 'Yearly' };

export default function ProIntervalChooser({ value, onChange, intervals, savings = null }) {
  const headingId = useId();
  if (intervals.length < 2) return null;
  return (
    <div role="radiogroup" aria-labelledby={headingId} className="seg seg-fill pro-interval">
      <span id={headingId} className="sr-only">
        Pay monthly or yearly?
      </span>
      {intervals.map((id) => {
        const selected = value === id;
        return (
          <label key={id} className={['seg-item', selected && 'is-active', 'pressable'].filter(Boolean).join(' ')}>
            <input
              type="radio"
              name="pro-billing-interval"
              value={id}
              checked={selected}
              onChange={() => onChange(id)}
              aria-label={`Pro ${LABELS[id].toLowerCase()}`}
              className="sr-only"
            />
            <span>{LABELS[id]}</span>
            {id === 'YEAR' && savings && (
              <span className="pro-interval-save" aria-hidden="true">
                {savings}
              </span>
            )}
          </label>
        );
      })}
    </div>
  );
}
