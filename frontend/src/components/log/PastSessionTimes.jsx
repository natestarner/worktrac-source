import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { editSession } from '../../api/sessions';
import { queryKeys } from '../../api/queryKeys';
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
// While a field is being changed it keeps a draft, and saves on blur or Enter: a date or time field
// reports every keystroke and every turn of the iPhone's wheel, and "1" on the way to "19:10" is not a
// time anyone meant (Date and Start used to save on each one; Duet, 2026-12-14). A field the browser
// reports as half-typed ("--:50 PM", `validity.badInput`) saves nothing: its value is '', which for End
// would otherwise mean "no length". Then the field shows the saved workout again.
//
// A workout still going is also the one on the session bar, so a moved start is written into the
// person's live session too (patched, never built: offline-internals.md).
export default function PastSessionTimes({ session, personId, onSaved }) {
  const queryClient = useQueryClient();
  const { pending, run } = useGatedMutation({
    offlineMessage: "Changing a workout's time needs a connection.",
    errorMessage: "Couldn't change that workout's time.",
    // The endpoint's refusals are written for a person ("A workout can't end in the future.").
    showServerMessage: true,
  });
  // null = not being edited: the field shows the saved workout.
  const [dateDraft, setDateDraft] = useState(null);
  const [startDraft, setStartDraft] = useState(null);
  const [endDraft, setEndDraft] = useState(null);

  const save = run(async (times) => {
    const updated = await editSession(session.id, times);
    onSaved(updated, personId);
    if (updated && updated.endedAt == null) {
      queryClient.setQueryData(queryKeys.liveSession(personId), (live) =>
        live && live.id === updated.id ? { ...live, startedAt: updated.startedAt } : live);
    }
    // Both months: the one History holds the workout in now, and the one it is in after a move.
    refreshHistory(queryClient, personId, historyScopeFor(queryClient, personId, session.id, updated?.startedAt ?? null));
    return updated;
  });

  const savedDate = toLocalDateStr(session.startedAt);
  const savedTime = toLocalTimeStr(session.startedAt);

  // Date and Start: the workout's new start, from this field's draft and the other's saved value.
  async function commitStart(event, draft, clear, toStart) {
    if (draft === null) return;
    const [dateStr, timeStr] = toStart(draft);
    // A cleared or half-typed field is someone mid-edit, not a time to save.
    if (!halfTyped(event) && dateStr && timeStr) {
      const iso = localDateTimeToIso(dateStr, timeStr);
      if (iso !== localDateTimeToIso(savedDate, savedTime)) await save({ startedAt: iso });
    }
    clear(null);
  }

  async function commitEnd(event) {
    if (endDraft === null) return;
    if (!halfTyped(event)) {
      const iso = endIsoFor(session.startedAt, endDraft);
      const current = session.endedAt == null ? null : endIsoFor(session.startedAt, endFieldValue(session));
      if (iso !== null && iso !== current) await save({ endedAt: iso });
    }
    setEndDraft(null);
  }

  const ongoing = session.endedAt == null;
  const shownEnd = endDraft ?? endFieldValue(session);
  const draftIso = endDraft === null ? null : endIsoFor(session.startedAt, endDraft);
  const nextDay = draftIso ? endsNextDay({ startedAt: session.startedAt, endedAt: draftIso }) : endsNextDay(session);

  return (
    <div
      className={`past-session-frame__fields${ongoing ? ' past-session-frame__fields--ongoing' : ''}`}
      aria-busy={pending || undefined}
    >
      <label className="past-session-field past-session-field--date">
        <span className="past-session-field__label">Date</span>
        <input
          type="date"
          aria-label="Session date"
          value={dateDraft ?? savedDate}
          onChange={(e) => setDateDraft(e.target.value)}
          onBlur={(e) => commitStart(e, dateDraft, setDateDraft, (d) => [d, savedTime])}
          onKeyDown={blurOnEnter}
        />
      </label>
      <label className="past-session-field">
        <span className="past-session-field__label">Start</span>
        <input
          type="time"
          aria-label="Session time"
          value={startDraft ?? savedTime}
          onChange={(e) => setStartDraft(e.target.value)}
          onBlur={(e) => commitStart(e, startDraft, setStartDraft, (t) => [savedDate, t])}
          onKeyDown={blurOnEnter}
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
            onKeyDown={blurOnEnter}
          />
        </label>
      )}
    </div>
  );
}

function blurOnEnter(e) {
  if (e.key === 'Enter') e.currentTarget.blur();
}

// A date or time field the browser holds as half-typed reports '' as its value.
function halfTyped(event) {
  return Boolean(event?.currentTarget?.validity?.badInput);
}
