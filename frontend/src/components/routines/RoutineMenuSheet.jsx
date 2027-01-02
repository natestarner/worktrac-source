import { COVER_HINT, canChooseCover } from '../covers/coverMenu';
import Modal from '../shared/Modal';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import ReadOnlyWrap from '../shared/ReadOnlyWrap';
import {
  IconCalendar,
  IconClipboardList,
  IconCopy,
  IconImage,
  IconLink,
  IconPencil,
  IconShare,
  IconSliders,
  IconTrash,
  IconTrendingUp,
  IconUnlink,
  IconUsers,
} from '../shared/icons';

// A routine's ⋯, on its card and on its own page (the routines list hand-off; useRoutineMenu opens it): Copy to…, Edit, View progress and Delete, Delete last
// and set apart, titled with the routine's full name (the card may have cut it). Someone following a
// family routine somebody else manages gets Set targets in place of Edit, and no Delete: RoutineDto.editable is the server's own answer.
//
// Copy to… is for other people, so it is there when this login may write for some; Duplicate makes a second one here.
// Copy to…, Duplicate, Add to a program, Edit, Set targets and Delete are online-only writes, so offline they are greyed by
// OfflineDisabledWrap (ReadOnlyWrap inside it, so a read-only message wins) and say why underneath;
// View progress is a read and always works.
//
// Share… and Stop sharing (Duet loop 2) show only where the server says this login may share the
// routine (RoutineDto.canShare: your own routine, never one a trainer assigned); both are online-only.
//
// See original opens the routine a copy was made from, while it is still shared
// (RoutineDto.sourceShareCode). A read, so it is never greyed.
// Cover photo is for a creator, on what is theirs (RoutineDto.canAddCover).
export default function RoutineMenuSheet({
  routine,
  personId,
  familyAccess,
  onClose,
  onCopy,
  onDuplicate,
  onAddToProgram,
  onEdit,
  onReport,
  onDelete,
  onShare,
  onStopSharing,
  onSeeOriginal,
  onCover,
}) {
  const editable = routine.editable !== false;
  const canSetTargets = !editable && familyAccess;
  // Every item closes the sheet first, so what it opens (a dialog, a page) is never under it.
  const pick = (action) => () => {
    onClose();
    action(routine);
  };

  return (
    <Modal title={routine.name} onClose={onClose} align="bottom" width={480}>
      <div className="routine-menu" role="group" aria-label={`Options for ${routine.name}`}>
        {onCopy && (
          <OfflineDisabledWrap message="Copying a routine needs a connection.">
            <MenuItem icon={IconUsers} onClick={pick(onCopy)}>Copy to&hellip;</MenuItem>
          </OfflineDisabledWrap>
        )}
        {onDuplicate && (
          <OfflineDisabledWrap message="Duplicating a routine needs a connection.">
            <MenuItem icon={IconCopy} onClick={pick(onDuplicate)}>Duplicate</MenuItem>
          </OfflineDisabledWrap>
        )}
        {onAddToProgram && (
          <OfflineDisabledWrap message="Changing a program needs a connection.">
            <MenuItem icon={IconCalendar} onClick={pick(onAddToProgram)}>Add to a program</MenuItem>
          </OfflineDisabledWrap>
        )}
        {editable && (
          <OfflineDisabledWrap message="Editing a routine needs a connection.">
            <ReadOnlyWrap personId={personId}>
              <MenuItem icon={IconPencil} onClick={pick(onEdit)}>Edit</MenuItem>
            </ReadOnlyWrap>
          </OfflineDisabledWrap>
        )}
        {canSetTargets && (
          <OfflineDisabledWrap message="Setting targets needs a connection.">
            <ReadOnlyWrap personId={personId}>
              <MenuItem icon={IconSliders} onClick={pick(onEdit)}>Set targets</MenuItem>
            </ReadOnlyWrap>
          </OfflineDisabledWrap>
        )}
        <MenuItem icon={IconTrendingUp} onClick={pick(onReport)}>View progress</MenuItem>
        {routine.sourceShareCode && onSeeOriginal && (
          <MenuItem icon={IconClipboardList} onClick={pick(onSeeOriginal)}>See original</MenuItem>
        )}
        {routine.canShare === true && onShare && (
          <OfflineDisabledWrap message="Sharing a routine needs a connection.">
            <MenuItem icon={routine.shareCode ? IconLink : IconShare} onClick={pick(onShare)}>{routine.shareCode ? 'Share link\u2026' : 'Share\u2026'}</MenuItem>
          </OfflineDisabledWrap>
        )}
        {routine.canShare === true && routine.shareCode && onStopSharing && (
          <OfflineDisabledWrap message="Stopping sharing needs a connection.">
            <MenuItem icon={IconUnlink} onClick={pick(onStopSharing)}>Stop sharing</MenuItem>
          </OfflineDisabledWrap>
        )}
        {routine.canAddCover === true && onCover && canChooseCover() && (
          <OfflineDisabledWrap message="Changing a cover photo needs a connection.">
            <MenuItem icon={IconImage} hint={COVER_HINT} onClick={pick(onCover)}>Cover photo</MenuItem>
          </OfflineDisabledWrap>
        )}
        {/* One that lives inside a program goes when its program lets go of it. */}
        {editable && routine.programId == null && (
          <OfflineDisabledWrap message="Deleting a routine needs a connection.">
            <ReadOnlyWrap personId={personId}>
              <MenuItem icon={IconTrash} danger separated onClick={pick(onDelete)}>
                Delete
              </MenuItem>
            </ReadOnlyWrap>
          </OfflineDisabledWrap>
        )}
      </div>
    </Modal>
  );
}

// A row of the sheet: an icon and its words, as in History's menu and the account menu. A disabled row says why under its label (the `title` a wrapper gave it, which a
// phone never shows on its own).
function MenuItem({ icon: ItemIcon, hint, children, onClick, danger = false, separated = false, disabled, title, style }) {
  const classes = ['routine-menu-item', 'pressable', danger && 'routine-menu-item--danger', separated && 'routine-menu-item--separated']
    .filter(Boolean)
    .join(' ');
  return (
    <button type="button" className={classes} onClick={onClick} disabled={disabled} style={style}>
      <span>
        <ItemIcon size={18} />
        {children}
      </span>
      {(disabled && title ? title : hint) && <small>{disabled && title ? title : hint}</small>}
    </button>
  );
}
