import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ImportDataModal from './ImportDataModal';
import { commitImport, previewImport } from '../../api/dataImport';
import { useAuth } from '../../context/AuthContext';
import { useAppState } from '../../context/AppStateContext';

const navigate = vi.hoisted(() => vi.fn());
vi.mock('react-router-dom', () => ({ useNavigate: () => navigate }));
vi.mock('../../api/dataImport', () => ({ previewImport: vi.fn(), commitImport: vi.fn() }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../context/AppStateContext', () => ({ useAppState: vi.fn() }));
const showToast = vi.hoisted(() => vi.fn());
vi.mock('../../context/UIContext', () => ({ useUI: () => ({ showToast, openConfirm: vi.fn() }) }));

function renderModal(onClose = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ImportDataModal onClose={onClose} />
    </QueryClientProvider>,
  );
}

// jsdom's file input needs a real File; .text() is what the component calls for a CSV.
function chooseFile(name = 'workouts.csv', content = 'Exercise,Date,Reps\nBench,2026-08-20,8\n') {
  const file = new File([content], name, { type: 'text/csv' });
  const input = screen.getByLabelText('Choose a file');
  fireEvent.change(input, { target: { files: [file] } });
  return file;
}

function preview(overrides = {}) {
  return {
    batchId: null,
    sessionCount: 1,
    setCount: 3,
    skippedDuplicateCount: 0,
    newExerciseNames: [],
    notesApplied: 0,
    notesSkipped: 0,
    favoritesApplied: 0,
    tagsApplied: 0,
    newTagNames: [],
    sessionNotesApplied: 0,
    appliedDefaults: [],
    ignoredColumns: [],
    rowErrors: [],
    ...overrides,
  };
}

describe('ImportDataModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    onlineManager.setOnline(true);
    useAuth.mockReturnValue({
      people: [
        { id: 1, name: 'Nate' },
        { id: 2, name: 'Ethan' },
      ],
    });
    useAppState.mockReturnValue({ activePersonId: 1, selectPerson: vi.fn() });
  });
  afterEach(() => onlineManager.setOnline(true));

  // The contract has to be readable BEFORE a file is picked -- discovering it from an error is
  // the failure this disclosure exists to prevent.
  it("says why the server refused the file, not only that it did", async () => {
    previewImport.mockRejectedValue(Object.assign(new Error('That file has no Exercise column.'), { status: 400 }));
    renderModal();
    chooseFile();
    // In the sheet itself: it covers a toast.
    expect(await screen.findByText('That file has no Exercise column.')).toBeInTheDocument();
  });

  it('states which columns are required before any file is chosen', () => {
    renderModal();

    fireEvent.click(screen.getByRole('button', { name: /What the file needs/ }));

    expect(screen.getByText('Exercise')).toBeInTheDocument();
    expect(screen.getByText('Date')).toBeInTheDocument();
    expect(screen.getByText('Reps')).toBeInTheDocument();
    expect(screen.getByText(/Custom Fields and Est. 1RM aren’t/)).toBeInTheDocument();
  });

  it('previews the chosen file against the selected person', async () => {
    previewImport.mockResolvedValue(preview());
    renderModal();

    chooseFile();

    await waitFor(() => expect(previewImport).toHaveBeenCalledWith(1, expect.any(String), 'workouts.csv'));
    expect(await screen.findByText(/will be added to Nate’s history/)).toBeInTheDocument();
  });

  // Which rows count as duplicates depends entirely on whose history they're compared against, so
  // changing the person has to re-ask rather than reuse the previous answer.
  it('re-previews against the new person when the target changes', async () => {
    previewImport.mockResolvedValue(preview());
    renderModal();
    chooseFile();
    await waitFor(() => expect(previewImport).toHaveBeenCalledTimes(1));

    fireEvent.change(screen.getByLabelText('Import into'), { target: { value: '2' } });

    await waitFor(() => expect(previewImport).toHaveBeenLastCalledWith(2, expect.any(String), 'workouts.csv'));
  });

  // The count on the button is what will actually happen -- someone must not press "Import 42" and
  // get 40.
  it('puts the real count and the target person on the button', async () => {
    previewImport.mockResolvedValue(preview({ setCount: 42 }));
    renderModal();
    chooseFile();

    expect(await screen.findByRole('button', { name: 'Import 42 sets into Nate' })).toBeEnabled();
  });

  it('counts only the importable rows when some cannot be read', async () => {
    previewImport.mockResolvedValue(
      preview({ setCount: 40, rowErrors: [{ line: 3, message: 'No date.' }, { line: 9, message: 'No date.' }] }),
    );
    renderModal();
    chooseFile();

    expect(await screen.findByRole('button', { name: 'Import 40 of 42 rows' })).toBeInTheDocument();
    expect(screen.getByText('Line 3:', { exact: false })).toBeInTheDocument();
  });

  // Duet, 2026-12-25: 3,021 sets went in behind a spinner on the button, with no word of how long.
  it('says how many sets are going in while they are written, and holds the file and person still', async () => {
    previewImport.mockResolvedValue(preview({ setCount: 3021, sessionCount: 1200 }));
    let finish;
    commitImport.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    renderModal();
    chooseFile();
    expect(await screen.findByText('3,021')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Import 3,021 sets into Nate' }));

    expect(await screen.findByText(/Importing 3,021 sets….*This can take a minute\./)).toBeInTheDocument();
    expect(screen.getByLabelText('Choose a file')).toBeDisabled();
    expect(screen.getByLabelText('Import into')).toBeDisabled();

    finish(preview({ setCount: 3021, sessionCount: 1200, batchId: 5 }));
    expect(await screen.findByText('Import complete')).toBeInTheDocument();
  });

  it('takes a file dropped on the box, and shows which one it has', async () => {
    previewImport.mockResolvedValue(preview());
    renderModal();
    const file = new File(['Exercise,Date,Reps\nBench,2026-08-20,8\n'], 'old-log.csv', { type: 'text/csv' });

    fireEvent.drop(screen.getByText('CSV or Excel', { exact: false }), { dataTransfer: { files: [file] } });

    expect(await screen.findByText('old-log.csv')).toBeInTheDocument();
    await waitFor(() => expect(previewImport).toHaveBeenCalledWith(1, expect.any(String), 'old-log.csv'));
  });

  // Offering a button that would do nothing is worse than not offering one.
  it('disables importing when every row is already there, and says so', async () => {
    previewImport.mockResolvedValue(preview({ setCount: 0, sessionCount: 0, skippedDuplicateCount: 42 }));
    renderModal();
    chooseFile();

    expect(await screen.findByText(/Nothing to import/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import' })).toBeDisabled();
  });

  // Duet, 2026-12-18: a file where every row failed said "All 0 rows are already in Sam's history".
  it('says the rows could not be read when none could, never that they are already there', async () => {
    previewImport.mockResolvedValue(
      preview({ setCount: 0, sessionCount: 0, skippedDuplicateCount: 0, rowErrors: [{ line: 2, message: 'Bad date' }, { line: 3, message: 'Bad date' }] }),
    );
    renderModal();
    chooseFile();

    expect(await screen.findByText('Nothing to import. None of the 2 rows can be read; see below.')).toBeInTheDocument();
    expect(screen.queryByText(/already in/)).not.toBeInTheDocument();
  });

  it('names both when some rows are already there and the rest cannot be read', async () => {
    previewImport.mockResolvedValue(
      preview({ setCount: 0, sessionCount: 0, skippedDuplicateCount: 4, rowErrors: [{ line: 2, message: 'Bad date' }] }),
    );
    renderModal();
    chooseFile();

    expect(await screen.findByText(/4 rows are already in .*history, and 1 row can.t be read/)).toBeInTheDocument();
  });

  it('reports the defaults it applied before anything is committed', async () => {
    previewImport.mockResolvedValue(
      preview({ appliedDefaults: ['No weights, so every set is imported as bodyweight.'] }),
    );
    renderModal();
    chooseFile();

    expect(await screen.findByText(/imported as bodyweight/)).toBeInTheDocument();
  });

  it('says when exercises and tags will reach the whole household', async () => {
    previewImport.mockResolvedValue(preview({ newExerciseNames: ['Neck Curl'], newTagNames: ['Neck'] }));
    renderModal();
    chooseFile();

    expect(await screen.findByText(/^1 exercise will be added to your household's shared lists/)).toBeInTheDocument();
    expect(screen.getByText("1 tag will be added to your household's shared lists.")).toBeInTheDocument();
  });

  it('shows the result and offers an undo route once committed', async () => {
    previewImport.mockResolvedValue(preview());
    commitImport.mockResolvedValue(preview({ batchId: 7 }));
    renderModal();
    chooseFile();

    fireEvent.click(await screen.findByRole('button', { name: /^Import 3 sets/ }));

    expect(await screen.findByText('Import complete')).toBeInTheDocument();
    expect(screen.getByText(/Undo this import from the Data section/)).toBeInTheDocument();
  });

  // Duet, 2026-12-25: it landed on Log, because switching person navigates to their last tab itself.
  it('opens the History of whoever the file was imported for', async () => {
    const selectPerson = vi.fn();
    const setLastTab = vi.fn();
    useAppState.mockReturnValue({ activePersonId: 1, selectPerson, setLastTab });
    previewImport.mockResolvedValue(preview());
    commitImport.mockResolvedValue(preview({ batchId: 7 }));
    renderModal();
    fireEvent.change(screen.getByLabelText('Import into'), { target: { value: '2' } });
    chooseFile();
    fireEvent.click(await screen.findByRole('button', { name: /^Import 3 sets/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Ethan.s history/ }));

    expect(selectPerson).toHaveBeenCalledWith(2);
    expect(setLastTab).toHaveBeenCalledWith('/app/history');
    expect(navigate).not.toHaveBeenCalled();
  });

  // After the import the notes say what happened, not what will (Duet, 2026-12-18).
  it('reports the shared-list additions in the past tense once committed', async () => {
    previewImport.mockResolvedValue(preview({ newExerciseNames: ['Neck Curl', 'Neck Bridge', 'Neck Roll'] }));
    commitImport.mockResolvedValue(preview({ batchId: 7, newExerciseNames: ['Neck Curl', 'Neck Bridge', 'Neck Roll'] }));
    renderModal();
    chooseFile();
    expect(await screen.findByText(/^3 exercises will be added to your household's shared lists/)).toHaveTextContent('shared lists: Neck Curl, Neck Bridge, Neck Roll.');

    fireEvent.click(await screen.findByRole('button', { name: /^Import 3 sets/ }));

    expect(await screen.findByText(/^3 exercises were added to your household's shared lists/)).toBeInTheDocument();
  });

  // 2.7's end user test, JRN-F2 and F3: "No weights", third of six gray lines, was all it said.
  it('names the columns it doesn’t know first, and then the new exercises', async () => {
    const names = ['Bench Press', 'Row', 'Curl', 'Dip', 'Plank', 'Squat', 'Lunge'];
    previewImport.mockResolvedValue(preview({ unusedColumns: ['Load', 'Notes'], newExerciseNames: names, appliedDefaults: ['No units, so weights are read in lb.'] }));
    renderModal();
    chooseFile();
    const unused = await screen.findByText('Not used: Load, Notes.');
    const added = screen.getByText('Bench Press, Row, Curl, Dip, Plank and 2 more');
    const rest = screen.getByText('No units, so weights are read in lb.');
    expect(unused.compareDocumentPosition(added) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(added.compareDocumentPosition(rest) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each([
    ['America/New_York', /^Times are read as London winter time \(UTC\): Tue 7:02\sAM in the file shows as Tue 2:02\sAM here\.$/],
    ['UTC', null],
  ])('shows what the file’s first time becomes in %s', async (zone, words) => {
    vi.stubEnv('TZ', zone);
    const at = '2026-11-10T07:02:00Z';
    previewImport.mockResolvedValue(preview({ timeReadAsUtc: at }));
    renderModal();
    chooseFile();
    await screen.findByRole('button', { name: /^Import 3 sets/ });
    const line = screen.queryByText(/^Times are read as London winter time/)?.textContent ?? null;
    if (words) expect(line).toMatch(words);
    else expect(line).toBeNull();
    vi.unstubAllEnvs();
  });

  // NUM-F5: four rows that can't be read put Import below the sheet's edge.
  it('keeps its buttons at the foot of the sheet', async () => {
    renderModal();
    expect(screen.getByRole('button', { name: 'Cancel' }).closest('.when-foot')).not.toBeNull();
  });

  it('says dates and times are read as UTC', () => {
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: /What the file needs/ }));
    expect(screen.getByText(/read as/)).toHaveTextContent('Dates and times are read as UTC');
  });

  // A gated write has no outbox behind it, so a failure must not also cost the person their file
  // selection -- the modal stays put and the whole thing is one more tap.
  it('keeps the file and preview when the commit fails', async () => {
    previewImport.mockResolvedValue(preview());
    commitImport.mockRejectedValue(new Error('boom'));
    const onClose = vi.fn();
    renderModal(onClose);
    chooseFile();

    fireEvent.click(await screen.findByRole('button', { name: /^Import 3 sets/ }));

    await waitFor(() => expect(commitImport).toHaveBeenCalled());
    expect(onClose).not.toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: /^Import 3 sets/ })).toBeInTheDocument();
    expect(screen.getByText(/will be added to Nate’s history/)).toBeInTheDocument();
  });

  it('refuses to import while offline and says why', async () => {
    onlineManager.setOnline(false);
    renderModal();

    expect(screen.getByText('Importing needs a connection.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import' })).toBeDisabled();
  });
});
