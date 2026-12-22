import { fireEvent, screen } from '@testing-library/react';

// The Pro card's bands are a radio list under "How many clients?" since Duet loop 5 (N15), and its
// price is one line under them ("$19 a month", "$190 a year · …, billed yearly"); each band row also
// shows its own short price ("$19 / mo"). Shared by BillingTab.test.jsx and billingChannels.test.jsx.
const NAME = 'How many clients?';

export const proBandGroup = () => screen.getByRole('group', { name: NAME });

export const proBandValues = () =>
  Array.from(proBandGroup().querySelectorAll('input[type="radio"]')).map((radio) => radio.value);

export const chosenProBand = () => proBandGroup().querySelector('input:checked')?.value ?? null;

export async function chooseProBand(id) {
  const group = await screen.findByRole('group', { name: NAME });
  fireEvent.click(group.querySelector(`input[value="${id}"]`));
}

export const proPriceLine = () => document.querySelector('.pro-price-line')?.textContent ?? null;
