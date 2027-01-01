import { onlineManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BodyWeightPage from './BodyWeightPage';
import { listBodyWeights, putBodyWeight, removeBodyWeight } from '../../api/bodyWeights';
import { renderWithQuery } from '../../test/queryWrapper';
import { addDays, todayStr } from '../../utils/dateRange';

vi.mock('../../api/bodyWeights', () => ({
  listBodyWeights: vi.fn(),
  putBodyWeight: vi.fn(),
  removeBodyWeight: vi.fn(),
  downloadBodyWeightCsv: vi.fn(),
}));
const state = vi.hoisted(() => ({ people: [], canWrite: true, isMember: false, openConfirm: null }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ account: { defaultUnit: 'lb' }, people: state.people }) }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: () => ({ activePersonId: 1 }) }));
vi.mock('../../context/UIContext', () => ({ useUI: () => ({ showToast: vi.fn(), openConfirm: state.openConfirm }) }));
vi.mock('../../hooks/useAccountAccess', () => ({ useAccountAccess: () => ({ canWritePerson: () => state.canWrite, isMember: state.isMember, ownerName: 'Nate' }) }));

const today = todayStr();
const ago = (days) => addDays(today, -days);

const renderPage = () =>
  renderWithQuery(
    <MemoryRouter>
      <BodyWeightPage />
    </MemoryRouter>,
  );

const figure = () => screen.getByTestId('body-weight-figure').textContent;
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));
function type(value) {
  const box = screen.getByRole('textbox', { name: 'Body weight (lb)' });
  act(() => box.focus());
  fireEvent.change(box, { target: { value } });
  act(() => box.blur());
}

describe('BodyWeightPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.people = [{ id: 1, name: 'Alex', bodyWeightOn: true }];
    state.canWrite = true;
    state.isMember = false;
    state.openConfirm = vi.fn();
    putBodyWeight.mockResolvedValue(null);
    removeBodyWeight.mockResolvedValue(null);
    listBodyWeights.mockResolvedValue([
      { date: ago(7), weight: 183, unit: 'lb' },
      { date: ago(40), weight: 184.2, unit: 'lb' },
    ]);
  });
  afterEach(() => act(() => onlineManager.setOnline(true)));

  it('shows the latest, the change since the first on the chart, and a row a day', async () => {
    renderPage();
    await waitFor(() => expect(figure()).toBe('183.0 lb'));
    expect(screen.getByText(/^−1\.2 lb since /)).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'All weights' })).getAllByRole('listitem')).toHaveLength(2);
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Weight on the chart' }), { key: 'Home' });
    expect(figure()).toBe('184.2 lb');
  });

  it('opens at the last weight, so today is a tap away', async () => {
    renderPage();
    await waitFor(() => expect(figure()).toBe('183.0 lb'));
    press('Add weight');
    expect(screen.getByRole('textbox', { name: 'Body weight (lb)' })).toHaveValue('183');
    press('+');
    press('Save');
    await waitFor(() => expect(putBodyWeight).toHaveBeenCalledWith(1, today, { weight: 183.2, unit: 'lb' }));
  });

  // 1776 for 177.6 was saved, and flattened the whole chart.
  it('takes no weight nobody has', async () => {
    renderPage();
    await waitFor(() => expect(figure()).toBe('183.0 lb'));
    press('Add weight');
    type('1776');
    expect(screen.getByRole('alert')).toHaveTextContent('That can’t be a body weight. Check the number.');
    expect(screen.getByRole('textbox', { name: 'Body weight (lb)' })).toHaveValue('1776');
    expect(screen.getByRole('button', { name: 'Check the weight' })).toBeDisabled();
    type('177.6');
    press('Save');
    await waitFor(() => expect(putBodyWeight).toHaveBeenCalledWith(1, today, { weight: 177.6, unit: 'lb' }));
  });

  it('starts in the box when there is no weight to step from, and leaves the keyboard away when there is', async () => {
    listBodyWeights.mockResolvedValue([]);
    const first = renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Add weight' }));
    expect(screen.getByRole('textbox', { name: 'Body weight (lb)' })).toHaveFocus();
    first.unmount();

    listBodyWeights.mockResolvedValue([{ date: ago(7), weight: 183, unit: 'lb' }]);
    renderPage();
    await waitFor(() => expect(figure()).toBe('183.0 lb'));
    press('Add weight');
    expect(screen.getByRole('textbox', { name: 'Body weight (lb)' })).not.toHaveFocus();
  });

  it('shows a weight saved with no signal, on a device that never held the list, and says what is missing', async () => {
    act(() => onlineManager.setOnline(false));
    renderPage();
    expect(await screen.findByText('Earlier weights need a connection the first time')).toBeInTheDocument();
    press('Add weight');
    expect(screen.getByRole('button', { name: 'Enter a weight' })).toBeDisabled();
    type('182.4');
    press('Save');
    await waitFor(() => expect(figure()).toBe('182.4 lb'));
    expect(putBodyWeight).not.toHaveBeenCalled();
  });

  it('changes a day from its row, and asks before removing it', async () => {
    renderPage();
    await waitFor(() => expect(figure()).toBe('183.0 lb'));
    fireEvent.click(screen.getByRole('button', { name: /184\.2 lb/ }));
    expect(screen.getByRole('dialog', { name: 'Change weight' })).toBeInTheDocument();
    press('Remove this weight');
    expect(removeBodyWeight).not.toHaveBeenCalled();
    act(() => state.openConfirm.mock.calls[0][1]());
    await waitFor(() => expect(removeBodyWeight).toHaveBeenCalledWith(1, ago(40)));
  });

  it('asks for nothing while it is off, and tells a family member only that it is private', () => {
    state.people = [{ id: 1, name: 'Alex', bodyWeightOn: false }];
    renderPage();
    expect(screen.getByText('Body weight is off for Alex')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open App settings' })).toBeInTheDocument();
    cleanup();
    state.isMember = true;
    renderPage();
    expect(screen.getByText(/only shows once Nate turns it on/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open App settings' })).toBeNull();
    cleanup();
    state.canWrite = false;
    renderPage();
    expect(screen.getByText('This is private')).toBeInTheDocument();
    expect(listBodyWeights).not.toHaveBeenCalled();
  });
});
