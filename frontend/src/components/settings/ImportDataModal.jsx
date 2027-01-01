import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext';
import { useAppState } from '../../context/AppStateContext';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { commitImport, previewImport } from '../../api/dataImport';
import { invalidateAfterImport } from '../../lib/queryClient';
import Modal from '../shared/Modal';
import Button from '../shared/Button';
import Spinner from '../shared/Spinner';
import { cancelButtonStyle } from '../shared/ConfirmDialog';
import { IconUpload } from '../shared/icons';

// Reading a workout CSV (or the same layout as an .xlsx) into one person's history.
//
// Online-only (Tier 3), like every other bulk/retroactive write: it is a whole-history write with
// no idempotency key on the wire, and queueing it would fire against data that has changed
// underneath it. What keeps a refusal from costing anything is that the modal stays open with the
// file, the person and the preview intact -- re-picking a file the person still has on disk is not
// the same loss as re-typing a Contact Us message, which is what PERSON_DEFAULTS.contactDraft
// exists for. Deliberately NOT persisted to localStorage: a multi-megabyte CSV would blow the
// quota that appStatePersistence and outboxSequence depend on.
//
// Preview then commit, always. The file is posted twice rather than the server holding parse state
// between them; recomputing duplicates at commit time against live data is what makes the commit
// safe to retry.
const MAX_VISIBLE_ERRORS = 20;
// From here an import takes long enough to be worth saying so.
const SLOW_IMPORT_SETS = 1000;

export default function ImportDataModal({ onClose }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { people } = useAuth();
  const { activePersonId, selectPerson, setLastTab } = useAppState();
  const { online, pending, run } = useGatedMutation();

  const [targetPersonId, setTargetPersonId] = useState(activePersonId);
  const [file, setFile] = useState(null);
  const [csv, setCsv] = useState(null);
  const [sheetName, setSheetName] = useState(null);
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [fileError, setFileError] = useState(null);
  const [reading, setReading] = useState(false);

  // The file, the person and the preview are all in, so what is in flight is the import itself.
  const importing = pending && preview != null;
  const targetName = people.find((p) => p.id === targetPersonId)?.name || 'this person';

  async function handleFileChosen(chosen) {
    if (!chosen || importing) return;
    setFile(chosen);
    setPreview(null);
    setResult(null);
    setFileError(null);
    setSheetName(null);
    setReading(true);

    try {
      let text;
      let sheet = null;
      // Branching on FILE TYPE, not connectivity -- this is not a register entry.
      if (chosen.name.toLowerCase().endsWith('.xlsx')) {
        const { workbookToCsv } = await import('../../utils/workbookToCsv');
        const converted = await workbookToCsv(chosen);
        text = converted.csv;
        sheet = converted.sheetName;
      } else if (chosen.name.toLowerCase().endsWith('.xls')) {
        throw new Error('That’s an older kind of Excel file. Save it as .xlsx or CSV, then choose it again.');
      } else {
        text = await chosen.text();
      }
      setCsv(text);
      setSheetName(sheet);
      await previewFor(targetPersonId, text, chosen.name);
    } catch (error) {
      setCsv(null);
      setFileError(error?.message || "That file couldn't be read.");
    } finally {
      setReading(false);
    }
  }

  // Takes the person explicitly rather than reading targetPersonId, because handlePersonChange
  // needs to preview against the NEW person in the same tick the state is set -- and which rows
  // count as duplicates depends entirely on whose history they are compared against.
  const previewFor = run(
    async (personId, text, filename) => {
      const summary = await previewImport(personId, text, filename);
      setPreview(summary);
    },
    {
      offlineMessage: 'You need a connection to import data.',
      errorMessage: "Couldn't read that file.",
      showServerMessage: true, // it says what's wrong with the file, such as a missing column
      onError: setFileError, // in the sheet, where it stays: a toast is under the dimmed page and goes away
    },
  );

  async function handlePersonChange(event) {
    const nextId = Number(event.target.value);
    setTargetPersonId(nextId);
    setPreview(null);
    setResult(null);
    setFileError(null);
    if (csv) {
      await previewFor(nextId, csv, file?.name);
    }
  }

  const handleImport = run(
    async () => {
      setFileError(null);
      const summary = await commitImport(targetPersonId, csv, file?.name);
      invalidateAfterImport(queryClient, targetPersonId);
      setResult(summary);
    },
    {
      offlineMessage: 'You need a connection to import data.',
      // The modal stays open on failure with everything still selected, so this costs a tap.
      errorMessage: "Couldn't import that file.",
      showServerMessage: true,
      onError: setFileError,
    },
  );

  function handleViewHistory() {
    onClose();
    if (targetPersonId === activePersonId) {
      navigate('/app/history');
      return;
    }
    // Switching person itself navigates, to their last tab (AppShell), after anything done here. So
    // History is made that tab, as SharedRoutinePage does; navigating landed on Log (Duet, 2026-12-25).
    selectPerson(targetPersonId);
    setLastTab('/app/history');
  }

  // What was found in the file comes to the top of the sheet: on a small phone all of it was behind the buttons held at
  // the foot, "Not used" included.
  const foundRef = useRef(null);
  useEffect(() => {
    if (preview || result) foundRef.current?.scrollIntoView?.({ block: 'start' });
  }, [preview, result]);

  if (result) {
    return (
      <Modal width={420} onClose={onClose} title="Import complete">
        <div ref={foundRef} className="import-found" style={{ fontSize: 14, color: 'var(--color-text)', marginBottom: 'var(--space-4)' }}>
          Added <strong>{count(result.setCount)}</strong> {result.setCount === 1 ? 'set' : 'sets'} across{' '}
          <strong>{count(result.sessionCount)}</strong> {result.sessionCount === 1 ? 'workout' : 'workouts'} to {targetName}
          &rsquo;s history.
        </div>
        <Summary summary={result} targetName={targetName} sheetName={sheetName} done />
        <div className="when-foot" style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <button onClick={onClose} style={cancelButtonStyle}>
            Done
          </button>
          <Button variant="primary" style={{ flex: '2 1 160px', minWidth: 0, whiteSpace: 'normal' }} onClick={handleViewHistory}>
            View {targetName}&rsquo;s history
          </Button>
          {result.batchId != null && (
            <div style={{ flexBasis: '100%', fontSize: 12, color: 'var(--color-muted)', textAlign: 'center' }}>
              Changed your mind? Undo this import from the Data section in App Settings.
            </div>
          )}
        </div>
      </Modal>
    );
  }

  const importable = preview ? preview.setCount : 0;
  const rowErrorCount = preview ? preview.rowErrors.length : 0;
  const nothingToDo = preview != null && importable === 0;

  return (
    <Modal width={420} onClose={onClose} title="Import data">
      <label htmlFor="import-person" style={labelStyle}>
        Import into
      </label>
      <select
        id="import-person"
        value={targetPersonId}
        onChange={handlePersonChange}
        disabled={importing}
        style={selectStyle}
      >
        {people.map((person) => (
          <option key={person.id} value={person.id}>
            {person.name}
          </option>
        ))}
      </select>

      <FileDrop file={file} disabled={importing} onChosen={handleFileChosen} />

      <WhatGetsImported />

      {(reading || (pending && !preview)) && (
        <div role="status" className="import-progress">
          <Spinner size={16} />
          <span>Reading {file?.name}&hellip;</span>
        </div>
      )}

      {fileError && (
        <div role="alert" style={{ ...noticeStyle, color: 'var(--color-danger)', fontWeight: 600 }}>
          {fileError}
        </div>
      )}

      {/* Announced rather than silently appearing -- the result is the whole point of the step. */}
      <div aria-live="polite" ref={foundRef} className="import-found">
        {preview && (
          <>
            <div style={{ fontSize: 14, color: 'var(--color-text)', marginBottom: 'var(--space-3)' }}>
              {nothingToDo ? (
                <NothingToImport skipped={preview.skippedDuplicateCount} unreadable={rowErrorCount} targetName={targetName} />
              ) : (
                <>
                  <strong>{count(preview.setCount)}</strong> {preview.setCount === 1 ? 'set' : 'sets'} across{' '}
                  <strong>{count(preview.sessionCount)}</strong>{' '}
                  {preview.sessionCount === 1 ? 'workout' : 'workouts'} will be added to {targetName}
                  &rsquo;s history.
                </>
              )}
            </div>
            <Summary summary={preview} targetName={targetName} sheetName={sheetName} />
          </>
        )}
      </div>

      {/* Thousands of sets take a while to write, and the button's spinner alone said nothing about how
          many or how long (Duet, 2026-12-25). */}
      {importing && (
        <div role="status" className="import-progress">
          <Spinner size={16} />
          <span>
            Importing {count(importable)} {importable === 1 ? 'set' : 'sets'}&hellip;
            {importable >= SLOW_IMPORT_SETS && ' This can take a minute.'}
          </span>
        </div>
      )}

      {/* Held at the sheet's foot: four rows that can't be read put both buttons below its edge (NUM-F5). */}
      <div className="when-foot">
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        <button onClick={onClose} style={cancelButtonStyle}>
          Cancel
        </button>
        <Button
          variant="primary"
          // "Import 3,021 sets into Alex Carter" takes two lines on a phone, and its own row on the narrowest, rather than running off the sheet.
          style={{ flex: '2 1 160px', minWidth: 0, whiteSpace: 'normal' }}
          onClick={handleImport}
          disabled={!online || pending || reading || !preview || nothingToDo}
        >
          {buttonLabel(importable, rowErrorCount, targetName)}
        </Button>
      </div>
      {!online && (
        <div style={{ fontSize: 12, color: 'var(--color-muted)', marginTop: 'var(--space-3)' }}>
          Importing needs a connection.
        </div>
      )}
      </div>
    </Modal>
  );
}

// The count on the button is what will actually happen, never the file's row count -- someone
// should not press "Import 42" and get 40.
function buttonLabel(importable, rowErrorCount, targetName) {
  if (importable === 0) return 'Import';
  const total = importable + rowErrorCount;
  const noun = importable === 1 ? 'set' : 'sets';
  if (rowErrorCount > 0) {
    return `Import ${count(importable)} of ${count(total)} rows`;
  }
  return `Import ${count(importable)} ${noun} into ${targetName}`;
}

const count = (n) => n.toLocaleString('en-US');

// The app's own box in place of the browser's file button, which looked like nothing else in Huddle and
// read "No file chosen" (Duet, 2026-12-25). The input is still there and still named "Choose a file": it is
// what a tap, the keyboard and a screen reader use. A file can be dropped on the box too, and only a
// screen with a mouse says so.
function FileDrop({ file, disabled, onChosen }) {
  const [over, setOver] = useState(false);
  return (
    <label
      className={`file-drop pressable${over ? ' is-over' : ''}`}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        if (!disabled) onChosen(event.dataTransfer?.files?.[0]);
      }}
    >
      <input
        id="import-file"
        type="file"
        accept=".csv,.xlsx,text/csv"
        aria-label="Choose a file"
        className="sr-only"
        disabled={disabled}
        onChange={(event) => {
          const chosen = event.target.files?.[0];
          onChosen(chosen);
          // So choosing the same file again, once it is fixed, reads it again.
          event.target.value = '';
        }}
      />
      <span className="file-drop-icon">
        <IconUpload size={20} />
      </span>
      <span className="file-drop-text">
        <span className="file-drop-title">{file ? file.name : 'Choose a file'}</span>
        <span className="file-drop-hint">
          {file ? (
            'Choose a different file'
          ) : (
            <>
              CSV or Excel<span className="file-drop-mouse">, or drop it here</span>
            </>
          )}
        </span>
      </span>
    </label>
  );
}

// Everything the preview found that isn't the headline count: what was assumed, what was skipped,
// what isn't coming across, and which rows can't be read. A default nobody is shown is a silent
// guess, which is the thing this panel exists to prevent.
//
// `done`: the same notes after the import, in the past tense ("3 exercises were added", not "will be":
// Duet, 2026-12-18).
// First, and not in the small gray list: what wasn't read, and what the import makes. "No weights", third of six gray
// lines, was all that told somebody ten weeks of bench press were coming in as bodyweight (2.7's end user test, JRN-F2).
function Summary({ summary, targetName, sheetName, done = false }) {
  const unused = summary.unusedColumns ?? []; // none from a server before 2.7
  const added = summary.newExerciseNames;
  const notes = [];
  if (sheetName) notes.push(`Read sheet "${sheetName}".`);
  if (summary.skippedDuplicateCount > 0 && summary.setCount > 0) {
    const one = summary.skippedDuplicateCount === 1;
    notes.push(
      done
        ? `${count(summary.skippedDuplicateCount)} ${one ? 'row was' : 'rows were'} already in ${targetName}'s history and ${one ? 'was' : 'were'} skipped.`
        : `${count(summary.skippedDuplicateCount)} ${one ? 'row is' : 'rows are'} already in ${targetName}'s history and will be skipped.`,
    );
  }
  // Exercises and tags are account-scoped, so this is the one household-wide effect of a
  // per-person import. Saying so beats someone discovering it in another person's picker.
  const toLists = (n, one, many) =>
    `${count(n)} ${n === 1 ? one : many} ${done ? `${n === 1 ? 'was' : 'were'} added` : 'will be added'} to your household's shared lists`;
  if (summary.newTagNames.length > 0) notes.push(`${toLists(summary.newTagNames.length, 'tag', 'tags')}.`);
  if (summary.notesSkipped > 0) {
    const one = summary.notesSkipped === 1;
    notes.push(
      done
        ? `${count(summary.notesSkipped)} exercise ${one ? 'note' : 'notes'} already existed and ${one ? "wasn't" : "weren't"} replaced.`
        : `${count(summary.notesSkipped)} exercise ${one ? 'note' : 'notes'} already ${one ? 'exists' : 'exist'} and won't be replaced.`,
    );
  }
  for (const applied of summary.appliedDefaults) notes.push(applied);
  const time = readAsUtc(summary.timeReadAsUtc);
  if (time) notes.unshift(time);
  if (summary.ignoredColumns.length > 0) {
    notes.push(`Not imported: ${summary.ignoredColumns.join(', ')}.`);
  }

  const visibleErrors = summary.rowErrors.slice(0, MAX_VISIBLE_ERRORS);
  const hiddenErrors = summary.rowErrors.length - visibleErrors.length;

  return (
    <>
      {unused.length > 0 && (
        <p style={firstNoteStyle}>
          <strong>Not used: {unused.join(', ')}.</strong> Huddle doesn&rsquo;t know {unused.length === 1 ? 'this column' : 'these columns'}.
        </p>
      )}
      {added.length > 0 && (
        <p style={firstNoteStyle}>
          {toLists(added.length, 'exercise', 'exercises')}: <strong>{someOf(added)}</strong>.
        </p>
      )}
      {notes.length > 0 && (
        <ul style={noteListStyle}>
          {notes.map((note) => (
            <li key={note} style={{ marginBottom: 4 }}>
              {note}
            </li>
          ))}
        </ul>
      )}
      {summary.rowErrors.length > 0 && (
        <div style={{ marginTop: 'var(--space-4)' }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-danger)', marginBottom: 6 }}>
            {count(summary.rowErrors.length)} {summary.rowErrors.length === 1 ? 'row' : 'rows'} can&rsquo;t be read
          </div>
          {/* Capped and scrollable: a file with 500 problems would otherwise push the primary
              action off the bottom of a phone screen. */}
          <ul style={errorListStyle}>
            {visibleErrors.map((error) => (
              <li key={`${error.line}-${error.message}`} style={{ marginBottom: 4 }}>
                <strong>Line {error.line}:</strong> {error.message}
              </li>
            ))}
          </ul>
          {hiddenErrors > 0 && (
            <div style={{ fontSize: 12, color: 'var(--color-muted)', marginTop: 4 }}>&hellip;and {count(hiddenErrors)} more.</div>
          )}
        </div>
      )}
    </>
  );
}

const MAX_NAMED = 6;

function someOf(names) {
  if (names.length <= MAX_NAMED) return names.join(', ');
  return `${names.slice(0, MAX_NAMED - 1).join(', ')} and ${count(names.length - MAX_NAMED + 1)} more`;
}

// Times are read as UTC on purpose, the way an export writes them (docs/architecture/import-export.md). In a file
// somebody kept themselves that moves every workout, sometimes to another day, so what the first one becomes here is
// shown before they import. Nothing where both are the same.
function readAsUtc(at) {
  if (!at) return null;
  const say = (timeZone) => new Date(at).toLocaleString('en-US', { timeZone, weekday: 'short', hour: 'numeric', minute: '2-digit' });
  const inFile = say('UTC');
  const here = say(undefined);
  if (inFile === here) return null;
  return `Times are read as London winter time (UTC): ${inFile} in the file shows as ${here} here.`;
}

// The headline when a file brings nothing in. It said "All 0 rows are already in Sam's history" for a
// file where every row failed to read (Duet, 2026-12-18): say which of the two it was.
function NothingToImport({ skipped, unreadable, targetName }) {
  const rows = (n) => `${count(n)} ${n === 1 ? 'row' : 'rows'}`;
  if (unreadable === 0) {
    return (
      <>
        Nothing to import. {skipped === 1 ? 'The one row is' : `All ${rows(skipped)} are`} already in {targetName}&rsquo;s history.
      </>
    );
  }
  if (skipped === 0) {
    return <>Nothing to import. {unreadable === 1 ? 'The one row can’t be read' : `None of the ${rows(unreadable)} can be read`}; see below.</>;
  }
  return (
    <>
      Nothing to import. {rows(skipped)} {skipped === 1 ? 'is' : 'are'} already in {targetName}&rsquo;s history, and{' '}
      {rows(unreadable)} can&rsquo;t be read.
    </>
  );
}

// The contract, before a file is chosen rather than after it fails. Same disclosure pattern as
// ContactTab's WhatGetsSent, and collapsed for the same reason: it must be findable without
// crowding the one control that matters.
function WhatGetsImported() {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ marginTop: 'var(--space-4)', marginBottom: 'var(--space-4)' }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="pressable"
        style={discloseButtonStyle}
      >
        What the file needs {open ? '▴' : '▾'}
      </button>
      {open && (
        <div style={discloseBodyStyle}>
          <p style={{ margin: 0, marginBottom: 'var(--space-3)' }}>
            A CSV or Excel file with a heading row. Three columns are required:
          </p>
          <ul style={{ margin: 0, marginBottom: 'var(--space-3)', paddingLeft: 18 }}>
            <li>
              <strong>Exercise</strong>
            </li>
            <li>
              <strong>Date</strong>
            </li>
            <li>
              <strong>Reps</strong> or <strong>Duration (sec)</strong>
            </li>
          </ul>
          <p style={{ margin: 0, marginBottom: 'var(--space-3)' }}>
            Everything else is optional: <em>Time</em> (else midday UTC), <em>Weight</em>, or <em>Weight (lb)</em> or <em>Weight (kg)</em> (else bodyweight),{' '}
            <em>Unit</em> (else your account default), <em>Session Start</em> (else one workout per day),{' '}
            <em>Session End</em> (else the workout&rsquo;s last set), <em>Session Type</em>, <em>Set #</em>, <em>Rest (sec)</em>, <em>Session Note</em>,{' '}
            <em>Exercise Note</em>, <em>Favorite</em> and <em>Tags</em>. <em>Primary Muscles</em> and{' '}
            <em>Secondary Muscles</em> describe an exercise the import adds; one you already have keeps its own.
            Custom Fields and Est. 1RM aren&rsquo;t imported.
          </p>
          <p style={{ margin: 0, marginBottom: 'var(--space-3)' }}>
            Dates and times are read as <strong>UTC</strong>, the way Huddle&rsquo;s own export writes them, so a
            file of local times lands shifted by your time zone&rsquo;s offset.
          </p>
          <p style={{ margin: 0, marginBottom: 'var(--space-3)' }}>
            Importing only ever <strong>adds</strong>. Nothing already in your history is changed or deleted,
            and rows you already have are skipped.
          </p>
          <p style={{ margin: 0, color: 'var(--color-muted)' }}>
            Not sure of the format? Export your data first and use that file as a template.
          </p>
        </div>
      )}
    </div>
  );
}

const labelStyle = {
  display: 'block',
  fontSize: 13,
  fontWeight: 700,
  color: 'var(--color-muted)',
  marginBottom: 6,
};

// 16px, like every other input: anything smaller makes iOS Safari zoom the viewport on focus.
const selectStyle = {
  width: '100%',
  padding: 12,
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
  fontSize: 16,
  background: 'var(--color-surface)',
  color: 'var(--color-text)',
  minHeight: 44,
};

const noticeStyle = {
  fontSize: 13,
  color: 'var(--color-muted)',
  marginBottom: 'var(--space-3)',
};

const firstNoteStyle = {
  margin: '0 0 var(--space-3)',
  fontSize: 14,
  color: 'var(--color-text)',
  lineHeight: 'var(--leading-normal)',
  overflowWrap: 'anywhere',
};

const noteListStyle = {
  margin: 0,
  paddingLeft: 18,
  fontSize: 13,
  color: 'var(--color-muted)',
  lineHeight: 'var(--leading-normal)',
};

const errorListStyle = {
  margin: 0,
  paddingLeft: 18,
  fontSize: 13,
  color: 'var(--color-muted)',
  lineHeight: 'var(--leading-normal)',
  maxHeight: 180,
  overflowY: 'auto',
};

const discloseButtonStyle = {
  background: 'none',
  border: 'none',
  padding: 0,
  minHeight: 40,
  color: 'var(--color-accent-text)',
  fontSize: 'var(--text-sm)',
  fontWeight: 'var(--weight-semibold)',
  cursor: 'pointer',
};

const discloseBodyStyle = {
  marginTop: 'var(--space-2)',
  padding: 'var(--space-3)',
  background: 'var(--color-subtle-bg)',
  borderRadius: 'var(--radius-md)',
  fontSize: 'var(--text-sm)',
  color: 'var(--color-text)',
  lineHeight: 'var(--leading-normal)',
};
