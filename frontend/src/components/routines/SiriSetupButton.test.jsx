import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import SiriSetupButton from './SiriSetupButton';
import { showSiriSetup, voiceStartAppName } from '../../lib/native';

vi.mock('../../lib/native', () => ({ voiceStartAppName: vi.fn(), showSiriSetup: vi.fn() }));

it('opens the way to the Siri switch', async () => {
  voiceStartAppName.mockResolvedValue('Huddle');
  render(<SiriSetupButton />);
  fireEvent.click(await screen.findByRole('button', { name: 'Turn on Siri' }));
  expect(showSiriSetup).toHaveBeenCalledTimes(1);
});

it('is not there where Siri cannot start a routine', async () => {
  voiceStartAppName.mockResolvedValue(null);
  render(<SiriSetupButton />);
  await Promise.resolve();
  expect(screen.queryByRole('button')).toBeNull();
});
