import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ColorBlock } from './PersonBlocks';
import { setPersonColor } from '../../api/people';

vi.mock('../../api/people', () => ({ setPersonColor: vi.fn(), updatePerson: vi.fn() }));

const NATE = { id: 1, name: 'Nate', color: 'violet' };
let people;
const refreshPeople = vi.fn();
const showToast = vi.fn();
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ people, refreshPeople }) }));
vi.mock('../../context/UIContext', () => ({ useUI: () => ({ showToast }) }));

const swatch = (name) => screen.getByRole('button', { name: new RegExp(`^${name}`) });

describe('ColorBlock', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    people = [NATE];
    refreshPeople.mockResolvedValue();
  });
  afterEach(() => act(() => onlineManager.setOnline(true)));

  it('saves a color the moment it is tapped, showing it straight away', async () => {
    setPersonColor.mockResolvedValue({});
    render(<ColorBlock person={NATE} />);
    fireEvent.click(swatch('Plum'));
    expect(swatch('Plum')).toHaveAccessibleName('Plum, chosen');
    await waitFor(() => expect(refreshPeople).toHaveBeenCalled());
    expect(setPersonColor).toHaveBeenCalledWith(1, 'plum');
  });

  // Several quick taps must not arrive out of order: one save at a time, then the last one tapped.
  it('sends one save at a time, and only the last of the taps made meanwhile', async () => {
    let finishFirst;
    setPersonColor
      .mockImplementationOnce(() => new Promise((resolve) => { finishFirst = resolve; }))
      .mockResolvedValue({});
    render(<ColorBlock person={NATE} />);
    fireEvent.click(swatch('Plum'));
    fireEvent.click(swatch('Teal'));
    fireEvent.click(swatch('Olive'));
    expect(setPersonColor).toHaveBeenCalledTimes(1);

    await act(async () => finishFirst({}));
    await waitFor(() => expect(refreshPeople).toHaveBeenCalledTimes(1));
    expect(setPersonColor.mock.calls).toEqual([[1, 'plum'], [1, 'olive']]);
  });

  it('goes back to the saved color and says so when a save is refused', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setPersonColor.mockRejectedValue(new Error('nope'));
    render(<ColorBlock person={NATE} />);
    fireEvent.click(swatch('Plum'));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Couldn't save that color.", { tone: 'error' }));
    await waitFor(() => expect(swatch('Violet')).toHaveAccessibleName('Violet, chosen'));
  });

  it('keeps showing a color that was saved when the people list can’t be read back', async () => {
    setPersonColor.mockResolvedValue({});
    refreshPeople.mockRejectedValue(new Error('timed out'));
    render(<ColorBlock person={NATE} />);
    fireEvent.click(swatch('Plum'));
    await waitFor(() => expect(refreshPeople).toHaveBeenCalled());
    await act(async () => {});
    expect(swatch('Plum')).toHaveAccessibleName('Plum, chosen');
    expect(showToast).not.toHaveBeenCalled();
  });

  it('says in words why the colors are off without a connection', () => {
    act(() => onlineManager.setOnline(false));
    render(<ColorBlock person={NATE} />);
    expect(screen.getByText('Changing a color needs a connection.')).toBeInTheDocument();
    expect(swatch('Plum')).toBeDisabled();
  });
});
