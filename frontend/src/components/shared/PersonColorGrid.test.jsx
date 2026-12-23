import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PersonColorGrid from './PersonColorGrid';

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    people: [
      { id: 1, name: 'Nate', color: 'violet' },
      { id: 2, name: 'Max', color: 'amber' },
      { id: 3, name: 'Iris', color: 'amber' },
      { id: 4, name: 'Sam', color: 'teal' },
    ],
  }),
}));

describe('PersonColorGrid', () => {
  afterEach(() => act(() => onlineManager.setOnline(true)));

  it('offers all 18, saying which is chosen and who has the others', () => {
    render(<PersonColorGrid value="violet" personId={1} onPick={vi.fn()} />);
    expect(screen.getAllByRole('button')).toHaveLength(18);
    expect(screen.getByRole('button', { name: 'Violet, chosen' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Teal, Sam has this' })).toHaveTextContent('S');
    expect(screen.getByRole('button', { name: 'Amber, Max and 1 more have this' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Plum' })).toBeInTheDocument();
  });

  it("still lets a color somebody has be picked", () => {
    const onPick = vi.fn();
    render(<PersonColorGrid value="violet" personId={1} onPick={onPick} />);
    fireEvent.click(screen.getByRole('button', { name: 'Teal, Sam has this' }));
    expect(onPick).toHaveBeenCalledWith('teal');
  });

  it('is off without a connection', () => {
    act(() => onlineManager.setOnline(false));
    render(<PersonColorGrid value="violet" personId={1} onPick={vi.fn()} />);
    expect(screen.getByRole('group', { name: 'Color' })).toBeDisabled();
  });
});
