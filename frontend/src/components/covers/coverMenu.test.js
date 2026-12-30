import { expect, it, vi } from 'vitest';
import { isNativeApp } from '../../lib/native';
import { canChooseCover } from './coverMenu';

vi.mock('../../lib/native', () => ({ isNativeApp: vi.fn() }));

it('offers Cover photo on the web, never in the App Store app, whose photo picker would open the camera', () => {
  isNativeApp.mockReturnValue(false);
  expect(canChooseCover()).toBe(true);
  isNativeApp.mockReturnValue(true);
  expect(canChooseCover()).toBe(false);
});
