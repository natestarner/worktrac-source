import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { editSession } from '../../api/sessions';
import { historyScopeFor, refreshHistory } from '../../lib/queryClient';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { localDateTimeToIso, toLocalDateStr, toLocalTimeStr } from '../../utils/datetime';
import { endFieldValue, endIsoFor, endsNextDay } from '../../utils/sessionTimes';

// The past-session frame's date, start and end (LogTab draws it as the frame's header).
//
// Date and Start MOVE the whole workout: its sets stay in it and its length is kept. End changes only
// when it finished -- the End tap that came late, or a past workout logged afterwards, which has no
// length until someone gives it one. A workout still going has no End field: it ends with End
// workout.
//
// Online-only, like logging a past workout (PastSessionModal). A change is one PATCH with an absolute
// time, so it could be queued, but the frame is a sit-at-home screen and a time that saved nowhere
// while the frame showed it would be the silently-lost outcome. Offline the change is refused with a
// toast and the field goes back to the saved time, because every field shows the SAVED workout
// (`session`, replaced by the server's answer), never a value of its own.
//
// End is the exception while it is being typed: a time field reports every keystroke, and "1" on the
// way to "19:10" is an end before the start. So End keeps a draft while focused and saves on blur or
// Enter, then shows the saved workout again.
export default function PastSessionTimes({ session, personId, onSaved }) {
  const queryClient = useQueryClient();
  const { pending, run } = useGatedMutation({
    offlineMessage: "Changing a workout's time needs a connection.",
    errorMessage: "Couldn't change that workout's time.",
    // The endpoint's refusals are written for a person ("A workout can't end in the future.").
    showServerMessage: true,
  });
  const [endDraft, setEndDraft] = useState(null); // null = not being edited: show the saved end

  const save = run(async (times) => {
    const updated = await editSession(session.id, times);
    onSaved(updated, personId);
    // Both months: the one History holds the workout in now, and the one it is in after a move.
    refreshHistory(queryClient, personId, historyScopeFor(queryClient, personId, session.id, updated?.startedAt ?? null));
    return updated;
  });

  function moveStart(dateStr, timeStr) {
    // A cleared date or time field is someone mid-edit, not a time to save.
    if (!dateStr || !timeStr) return;
    save({ startedAt: localDateTimeToIso(dateStr, timeStr) });
  }

  async function commitEnd() {
    if (endDraft === null) return;
    const iso = endIsoFor(session.startedAt, endDraft);
    const current = session.endedAt == null ? null : endIsoFor(session.startedAt, endFieldValue(session));
    if (iso !== null && iso !== current) await save({ endedAt: iso });
    setEndDraft(null);
  }

  const ongoing = session.endedAt == null;
  const shownEnd = endDraft ?? endFieldValue(session);
  const draftIso = endDraft === null ? null : endIsoFor(session.startedAt, endDraft);
  const nextDay = draftIso ? endsNextDay({ startedAt: session.startedAt, endedAt: draftIso }) : endsNextDay(session);

  return (
    <div className="past-session-frame__fields" aria-busy={pending || undefined}>
      <label className="past-session-field past-session-field--date">
        <span className="past-session-field__label">Date</span>
        <input
          type="date"
          aria-label="Session date"
          value={toLocalDateStr(session.startedAt)}
          onChange={(e) => moveStart(e.target.value, toLocalTimeStr(session.startedAt))}
        />
      </label>
      <label className="past-session-field">
        <span className="past-session-field__label">Start</span>
        <input
          type="time"
          aria-label="Session time"
          value={toLocalTimeStr(session.startedAt)}
          onChange={(e) => moveStart(toLocalDateStr(session.startedAt), e.target.value)}
        />
      </label>
      {!ongoing && (
        <label className="past-session-field">
          <span className="past-session-field__label">
            End
            {/* An empty time field is a blank box on an iPhone, with no placeholder to explain it. */}
            {shownEnd === '' && <span className="past-session-field__note"> · not set</span>}
            {nextDay && <span className="past-session-field__note"> · next day</span>}
          </span>
          <input
            type="time"
            aria-label="Session end time"
            value={shownEnd}
            onChange={(e) => setEndDraft(e.target.value)}
            onBlur={commitEnd}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
          />
        </label>
      )}
    </div>
  );
}
