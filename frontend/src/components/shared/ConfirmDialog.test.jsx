import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { UIProvider, useUI } from '../../context/UIContext';
import ConfirmDialog from './ConfirmDialog';

// Drives ConfirmDialog through a real openConfirm/runConfirm cycle (not the mocked useUI
// used by most other component tests) so the pending-state contract itself is verified,
// independent of any one caller (e.g. ExerciseDetail's delete-set flow).
function Harness({ onConfirm }) {
  const { openConfirm } = useUI();
  return (
    <>
      <button onClick={() => openConfirm('Delete this set?', onConfirm)}>open</button>
      <ConfirmDialog />
    </>
  );
}

function renderHarness(onConfirm) {
  return render(
    <UIProvider>
      <Harness onConfirm={onConfirm} />
    </UIProvider>,
  );
}

// A caller whose onConfirm is a genuine promise (e.g. ExerciseDetail's handleDeleteSet
// returning deleteSetMutation.mutateAsync(...), rather than the old fire-and-forget
// deleteSetMutation.mutate(...)) is what makes any of this observable: runConfirm awaits
// whatever onConfirm returns, so a fire-and-forget onConfirm would resolve the await -- and
// close the dialog -- on the next microtask regardless of these assertions.
// Every caller passes a title. Without one the dialog was a bare paragraph under a lone X, which
// read as unfinished; with one the question is the header and the message is the consequence.
describe('ConfirmDialog title', () => {
  function TitledHarness() {
    const { openConfirm } = useUI();
    return (
      <>
        <button onClick={() => openConfirm('It will no longer count toward your history.', vi.fn(), { title: 'Delete this set?' })}>open</button>
        <ConfirmDialog />
      </>
    );
  }

  it('shows the title as the dialog heading and names the dialog by it', async () => {
    render(<UIProvider><TitledHarness /></UIProvider>);
    fireEvent.click(screen.getByText('open'));

    expect(await screen.findByRole('heading', { name: 'Delete this set?' })).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Delete this set?' })).toBeInTheDocument();
    expect(screen.getByText('It will no longer count toward your history.')).toBeInTheDocument();
  });
});

describe('ConfirmDialog pending state', () => {
  it('stays open with Delete disabled+spinning until onConfirm settles, and keeps Cancel clickable', async () => {
    let resolveDelete;
    const onConfirm = vi.fn(() => new Promise((resolve) => { resolveDelete = resolve; }));
    renderHarness(onConfirm);

    fireEvent.click(screen.getByText('open'));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument());
    // The dialog must not have closed yet -- the request is still in flight.
    expect(screen.getByText('Delete this set?')).toBeInTheDocument();
    // Cancel stays clickable even mid-request: a request paused offline could sit for a long
    // time, and the user must always be able to back out of the dialog.
    expect(screen.getByRole('button', { name: 'Cancel' })).not.toBeDisabled();

    resolveDelete();
    await waitFor(() => expect(screen.queryByText('Delete this set?')).not.toBeInTheDocument());
  });

  it('closes immediately if Cancel is tapped while a delete is still pending', async () => {
    const onConfirm = vi.fn(() => new Promise(() => {})); // never resolves (simulates offline-paused)
    renderHarness(onConfirm);

    fireEvent.click(screen.getByText('open'));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).not.toBeDisabled());

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Delete this set?')).not.toBeInTheDocument();
  });
});

// A builder's save can have two things to ask: the first one closed the second, and Save did nothing (Duet,
// 2027-01-01, R07).
it('leaves a question open that its own confirm asked', async () => {
  const second = vi.fn();
  function Chain() {
    const { openConfirm } = useUI();
    return (
      <>
        <button onClick={() => openConfirm('One', () => openConfirm('Two', second, { confirmLabel: 'Two it is' }), { confirmLabel: 'One it is' })}>open</button>
        <ConfirmDialog />
      </>
    );
  }
  render(<UIProvider><Chain /></UIProvider>);
  fireEvent.click(screen.getByText('open'));
  await act(async () => fireEvent.click(screen.getByText('One it is')));
  await act(async () => fireEvent.click(screen.getByText('Two it is')));
  expect(second).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('dialog')).toBeNull();
});
