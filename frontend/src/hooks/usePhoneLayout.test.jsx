import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PHONE_SIDEWAYS, PHONE_UPRIGHT } from './usePhoneLayout';

// The hook places the account menu and the stylesheet places everything else, so the two must ask the
// same question or a phone on its side has two account menus, or none.
describe('the phone layout queries', () => {
  const css = readFileSync('src/index.css', 'utf8').replace(/\s+/g, ' ');

  it('are the ones index.css draws the phone chrome with', () => {
    expect(css).toContain(`@media ${PHONE_UPRIGHT}, ${PHONE_SIDEWAYS} {`);
    expect(css).toContain(`@media ${PHONE_SIDEWAYS} {`);
  });

  it('are the only place either asks what the device is', () => {
    expect(css.match(/max-device-width/g)).toHaveLength(2);
  });
});
