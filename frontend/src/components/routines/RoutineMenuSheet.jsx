import Modal from '../shared/Modal';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import ReadOnlyWrap from '../shared/ReadOnlyWrap';
import { showsTargets } from './routineDraft';

// A routine card's ⋯ (the routines list hand-off): Copy to…, Edit, See report and Delete, Delete last
// and set apart, titled with the routine's full name (the card may have cut it). Someone following a
// family routine somebody else manages gets Set targets in place of Edit, only on a timed routine
// (targets show only there, Nate, Dec 6), and no Delete: RoutineDto.editable is the server's own answer.
//
// Copy to…, Edit, Set targets and Delete are online-only writes, so offline they are greyed by
// OfflineDisabledWrap (ReadOnlyWrap inside it, so a read-only message wins) and say why underneath;
// See report is a read and always works.
//
// Share… and Stop sharing (Duet loop 2) show only where the server says this login may share the
// routine (RoutineDto.canShare: your own routine, never one a trainer assigned); both are online-only.
//
// See original opens the routine a copy was made from, while it is still shared
// (RoutineDto.sourceShareCode). A read, so it is never greyed.
export default function RoutineMenuSheet({
  routine,
  personId,
  familyAccess,
  onClose,
  onCopy,
  onEdit,
  onReport,
  onDelete,
  onShare,
  onStopSharing,
  onSeeOriginal,
}) {
  const editable = routine.editable !== false;
  const canSetTargets = !editable && familyAccess && showsTargets(routine);
  // Every item closes the sheet first, so what it opens (a dialog, a page) is never under it.
  const pick = (action) => () => {
    onClose();
    action(routine);
  };

  return (
    <Modal title={routine.name} onClose={onClose} align="bottom" width={480}>
      <div className="routine-menu" role="group" aria-label={`Options for ${routine.name}`}>
        <OfflineDisabledWrap message="Copying a routine needs a connection.">
          <MenuItem onClick={pick(onCopy)}>Copy to&hellip;</MenuItem>
        </OfflineDisabledWrap>
        {editable && (
          <OfflineDisabledWrap message="Editing a routine needs a connection.">
            <ReadOnlyWrap personId={personId}>
              <MenuItem onClick={pick(onEdit)}>Edit</MenuItem>
            </ReadOnlyWrap>
          </OfflineDisabledWrap>
        )}
        {canSetTargets && (
          <OfflineDisabledWrap message="Setting targets needs a connection.">
            <ReadOnlyWrap personId={personId}>
              <MenuItem onClick={pick(onEdit)}>Set targets</MenuItem>
            </ReadOnlyWrap>
          </OfflineDisabledWrap>
        )}
        <MenuItem onClick={pick(onReport)}>See report</MenuItem>
        {routine.sourceShareCode && onSeeOriginal && <MenuItem onClick={pick(onSeeOriginal)}>See original</MenuItem>}
        {routine.canShare === true && onShare && (
          <OfflineDisabledWrap message="Sharing a routine needs a connection.">
            <MenuItem onClick={pick(onShare)}>{routine.shareCode ? 'Share link\u2026' : 'Share\u2026'}</MenuItem>
          </OfflineDisabledWrap>
        )}
        {routine.canShare === true && routine.shareCode && onStopSharing && (
          <OfflineDisabledWrap message="Stopping sharing needs a connection.">
            <MenuItem onClick={pick(onStopSharing)}>Stop sharing</MenuItem>
          </OfflineDisabledWrap>
        )}
        {editable && (
          <OfflineDisabledWrap message="Deleting a routine needs a connection.">
            <ReadOnlyWrap personId={personId}>
              <MenuItem danger separated onClick={pick(onDelete)}>
                Delete
              </MenuItem>
            </ReadOnlyWrap>
          </OfflineDisabledWrap>
        )}
      </div>
    </Modal>
  );
}

// A row of the sheet. A disabled row says why under its label (the `title` a wrapper gave it, which a
// phone never shows on its own).
function MenuItem({ children, onClick, danger = false, separated = false, disabled, title, style }) {
  const classes = ['routine-menu-item', 'pressable', danger && 'routine-menu-item--danger', separated && 'routine-menu-item--separated']
    .filter(Boolean)
    .join(' ');
  return (
    <button type="button" className={classes} onClick={onClick} disabled={disabled} style={style}>
      <span>{children}</span>
      {disabled && title && <small>{title}</small>}
    </button>
  );
}
