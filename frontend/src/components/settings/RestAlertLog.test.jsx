import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import RestAlertLog from './RestAlertLog';

const at = vi.hoisted(() => ({ native: true, api: '' }));
vi.mock('../../lib/native/platform', async (real) => ({ ...(await real()), isNativeApp: () => at.native }));
vi.mock('../../config', async (real) => ({ ...(await real()), getApiUrl: (path) => `${at.api}${path}` }));

it.each([
  ['Huddle Lower', true, 'https://api.dev.huddle.fitness', true],
  ['the App Store app', true, 'https://api.huddle.fitness', false],
  ['an app that could not read its config', true, '', false],
  ['the website', false, 'https://api.dev.huddle.fitness', false],
])('in %s', (_, native, api, shown) => {
  Object.assign(at, { native, api });
  expect(render(<RestAlertLog />).container.textContent.includes('Rest alerts')).toBe(shown);
});
