import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SiriSection from './SiriSection';
import { useRoutines } from '../../hooks/useRoutines';
import { showSiriSetup } from '../../lib/native';

vi.mock('../../lib/native', () => ({ showSiriSetup: vi.fn() }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: () => ({ activePersonId: 7 }) }));
vi.mock('../../hooks/useRoutines', () => ({ useRoutines: vi.fn() }));

beforeEach(() => useRoutines.mockReturnValue({ routines: [{ id: 1, name: 'Upper Push' }] }));

describe('SiriSection', () => {
  it("says the phrase with one of the person's own routines, and leads to Siri's switch", () => {
    render(<SiriSection appName="Huddle Lower" />);
    expect(useRoutines).toHaveBeenCalledWith(7);
    expect(screen.getByText('“Hey Siri, start Upper Push in Huddle Lower”')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open Siri’s settings' }));
    expect(showSiriSetup).toHaveBeenCalledTimes(1);
  });

  it('gives an example to someone with no routine yet', () => {
    useRoutines.mockReturnValue({ routines: [] });
    render(<SiriSection appName="Huddle" />);
    expect(screen.getByText('“Hey Siri, start Leg Day in Huddle”')).toBeInTheDocument();
  });
});
