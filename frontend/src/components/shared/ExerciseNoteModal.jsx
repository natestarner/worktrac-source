import { useState } from 'react';
import Modal from './Modal';
import { cancelButtonStyle } from './ConfirmDialog';
import Button from './Button';
import { FIELD_LIMITS } from '../../utils/fieldLimits';

// Shared editor for both exercise note types (see ExerciseDetail.jsx): the standing
// per-person note and the per-session note. A blank save clears the note. Centered, like
// every other content modal (EditSetModal, CustomFieldEditorModal, ConfigureExerciseModal)
// -- Modal's align="bottom" sheet variant is for a control that replaces something you
// just tapped in place; a note editor has no such anchor and reads as stuck/broken pinned
// to the bottom edge on a desktop-width screen.
export default function ExerciseNoteModal({ title, subtitle, initialNote, onClose, onSave }) {
  const [note, setNote] = useState(initialNote || '');

  async function handleSave() {
    await onSave(note.trim());
    onClose();
  }

  // A blank save already clears the note server-side, but requiring someone to
  // select-all-and-delete the text isn't an obvious way to remove one -- this is the
  // explicit one-tap equivalent, mirroring ConfigureExerciseModal's "Delete this exercise".
  async function handleDelete() {
    await onSave('');
    onClose();
  }

  return (
    <Modal width={420} onClose={onClose} title={title}>
      <div style={{ fontSize: 13, color: 'var(--color-muted)', marginBottom: 14 }}>{subtitle}</div>
      <textarea
        autoFocus
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={FIELD_LIMITS.note}
        rows={4}
        placeholder="Write a note..."
        // 16px avoids iOS Safari's input-zoom -- see ExercisePicker.jsx's fontSize comment.
        style={{
          width: '100%',
          boxSizing: 'border-box',
          padding: 14,
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-md)',
          fontSize: 16,
          fontFamily: 'inherit',
          resize: 'vertical',
          marginBottom: 18,
        }}
      />
      <div style={{ display: 'flex', gap: 10 }}>
        <button onClick={onClose} style={cancelButtonStyle}>
          Cancel
        </button>
        <Button
          onClick={handleSave}
          style={{ flex: 1, padding: 14, background: 'var(--color-accent-strong)', color: '#fff', border: 'none', borderRadius: 'var(--radius-md)', fontSize: 15, fontWeight: 700, cursor: 'pointer' }}
        >
          Save
        </Button>
      </div>
      {initialNote && (
        <Button onClick={handleDelete} style={{ ...cancelButtonStyle, width: '100%', color: 'var(--color-danger)', marginTop: 10 }}>
          Delete note
        </Button>
      )}
    </Modal>
  );
}
