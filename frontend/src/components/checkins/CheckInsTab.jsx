import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext';
import { useAppState } from '../../context/AppStateContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { useUI } from '../../context/UIContext';
import { queryKeys } from '../../api/queryKeys';
import { addCheckIn, listCheckIns, removeCheckIn } from '../../api/checkIns';
import { accountVocab } from '../../utils/accountVocab';
import { formatDateLabel, toLocalDateStr } from '../../utils/datetime';
import PageTitle from '../shared/PageTitle';
import Card from '../shared/Card';
import Button from '../shared/Button';
import Skeleton from '../shared/Skeleton';
import EmptyState from '../shared/EmptyState';
import IconButton from '../shared/IconButton';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import { IconTrash } from '../shared/icons';
import BackLink from '../shared/BackLink';
import { useGoBack } from '../../hooks/useGoBack';
import { useCutText } from '../../hooks/useCutText';
import TargetField from '../routines/TargetField';
import { MOST_BODY_WEIGHT } from '../../utils/bodyWeight';

/**
 * Check-ins for the ACTIVE person: a weigh-in, a note, or both.
 *
 * ⚠️ THE WORD "NOTE" IS NEVER A LABEL HERE. This is the third note concept in the app —
 * `person_exercise.note` is the "standing note" on an exercise and `session_exercise_notes` is the
 * "note for this session" — and "Notes" already appears on screens this shares a suite with.
 * Playwright matches accessible names as a case-insensitive substring, so a "Private note" control
 * would break unrelated specs and read as a fourth concept. Visibility is a PROPERTY of a check-in.
 *
 * ⚠️ Writing one is TIER-3 GATED, never durable: the POST has no idempotency key, so a replay would
 * record the same weigh-in twice. The draft is persisted per person so refusing offline costs
 * nothing typed — a gate over free text without that is the silently-lost outcome the contract
 * forbids.
 */
export default function CheckInsTab() {
  const goBack = useGoBack();
  const queryClient = useQueryClient();
  const { account, people } = useAuth();
  const { activePersonId, checkInDraft, setCheckInDraft, clearCheckInDraft } = useAppState();
  const { canWritePerson, isMember, isManager, isOwner, ownerName, selfPersonId } = useAccountAccess();
  const { run, pending } = useGatedMutation();
  const { openConfirm, showToast } = useUI();
  const [weightError, setWeightError] = useState(null);

  const vocab = accountVocab(account?.vocab);
  const person = people.find((p) => String(p.id) === String(activePersonId));
  // Each field sends only ITS OWN value; the reducer merges against the current draft. Spreading
  // `...draft` here instead would rebuild it from this render's closure, so two changes in one tick
  // would clobber each other -- which is exactly what happened before.
  const draft = { bodyWeight: '', note: '', visibleToPerson: true, ...checkInDraft };

  const { data: entries, isLoading, isError } = useQuery({
    queryKey: queryKeys.checkIns(activePersonId),
    queryFn: () => listCheckIns(activePersonId),
    enabled: activePersonId != null,
  });

  // A member can only ever write on themselves; the server agrees, so this hides rather than
  // disables — a control somebody can never use under any circumstances is noise.
  const mayWrite = canWritePerson(activePersonId);
  // Only staff may keep something back. A person cannot hide an entry from themselves, and the
  // server forces that regardless of what is sent.
  // Nor on their OWN person: "Keep this to myself, <you> won't see it" offered a trainer privacy
  // from themselves (Pro test pass, 2026-12-05). The owner's selfPersonId is null by design, so
  // their own person is the primary one.
  const onSelf =
    (selfPersonId != null && String(selfPersonId) === String(activePersonId)) ||
    (isOwner && person?.isPrimary === true);
  const mayKeepPrivate = !isMember && !onSelf;

  // Cancel first: an invalidation during a FIRST load is swallowed (frontend-core.md), so a list asked for
  // before the save answered after it and left "No check-ins yet" under "Check-in saved".
  function refreshCheckIns() {
    const queryKey = queryKeys.checkIns(activePersonId);
    queryClient.cancelQueries({ queryKey }).then(() => queryClient.invalidateQueries({ queryKey }));
  }

  const save = run(
    async () => {
      const weight = draft.bodyWeight === '' ? null : Number(draft.bodyWeight);
      if (weight !== null && (weight <= 0 || weight > MOST_BODY_WEIGHT[account?.defaultUnit || 'lb'])) {
        setWeightError('That can’t be a body weight. Check the number.');
        return;
      }
      await addCheckIn(activePersonId, {
        bodyWeight: Number.isNaN(weight) ? null : weight,
        bodyWeightUnit: account?.defaultUnit || 'lb',
        note: draft.note.trim() === '' ? null : draft.note.trim(),
        visibleToPerson: mayKeepPrivate ? draft.visibleToPerson : true,
      });
      // ⚠️ Cleared ONLY after the save lands. On a failure the draft stays exactly as typed, which
      // is the whole reason gating this write is acceptable.
      clearCheckInDraft();
      // ⚠️ NOT AWAITED. Awaiting an invalidation inside a gated write keeps the write "pending" until
      // every matching query has refetched -- and pending is what disables this button. The list
      // updated but the form stayed disabled until a reload, which reads as the screen being broken
      // after one successful save. Same trap frontend-core.md records for
      // LogTab.handleExerciseCreated; the refetch does not need to be waited on to happen.
      refreshCheckIns();
      // The new entry can land below the screen, so this is what says it worked.
      showToast('Check-in saved');
    },
    {
      offlineMessage: 'Saving a check-in needs a connection.',
      errorMessage: "Couldn't save that check-in.",
      showServerMessage: true,
    },
  );

  const discard = run(
    async (entry) => {
      await removeCheckIn(activePersonId, entry.id);
      refreshCheckIns();
    },
    {
      offlineMessage: 'Removing a check-in needs a connection.',
      errorMessage: "Couldn't remove that check-in.",
    },
  );

  // The trash asks first, like every other delete in the app: it removed the entry on the first tap,
  // with no undo, beside the text a trainer reads (Duet, 2026-12-18).
  function confirmDiscard(entry) {
    openConfirm("This can't be undone.", () => discard(entry), {
      title: `Remove the check-in from ${formatDateLabel(toLocalDateStr(entry.enteredAt))}?`,
      confirmLabel: 'Remove',
    });
  }

  const nothingToSave = draft.bodyWeight === '' && draft.note.trim() === '';

  return (
    <div>
      <BackLink onClick={goBack}>&larr; Back</BackLink>

      <PageTitle>{person ? `${person.name}’s check-ins` : 'Check-ins'}</PageTitle>

      {mayWrite && (
        <Card size="dense" style={{ marginBottom: 24 }}>
          <label htmlFor="check-in-weight" style={fieldLabelStyle}>
            Body weight ({account?.defaultUnit || 'lb'})
          </label>
          {/* Whatever it can't take (a letter, a third decimal) is refused as it is typed, like every
              number box: a number input showed "62,5" and handed over nothing. */}
          <TargetField
            id="check-in-weight"
            decimal
            value={draft.bodyWeight === '' ? null : Number(draft.bodyWeight)}
            invalid={Boolean(weightError)}
            onCommit={(weight) => {
              setCheckInDraft({ bodyWeight: weight == null ? '' : String(weight) });
              setWeightError(null);
            }}
          />
          {weightError && <div role="alert" className="field-error">{weightError}</div>}

          <label htmlFor="check-in-body" style={{ ...fieldLabelStyle, marginTop: 'var(--space-3)' }}>
            How did it go?
          </label>
          <textarea
            id="check-in-body"
            rows={3}
            maxLength={2000}
            value={draft.note}
            onChange={(e) => setCheckInDraft({ note: e.target.value })}
            aria-describedby={isMember ? 'check-in-seen' : undefined}
            style={{ ...inputStyle, minHeight: 80, padding: 'var(--space-2)', resize: 'vertical' }}
          />
          {isMember && (
            <p id="check-in-seen" style={{ margin: 'var(--space-1) 0 0', fontSize: 'var(--text-sm)', color: 'var(--color-muted)' }}>
              {ownerName ?? `Your ${vocab.owner}`} can see this.
            </p>
          )}

          {mayKeepPrivate && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginTop: 'var(--space-3)' }}>
              <input
                type="checkbox"
                checked={!draft.visibleToPerson}
                onChange={(e) => setCheckInDraft({ visibleToPerson: !e.target.checked })}
                style={{ width: 20, height: 20 }}
              />
              {/* Phrased as what it DOES rather than as a state, so there is no ambiguity about
                  which way a ticked box points. */}
              <span style={{ fontSize: 'var(--text-sm)' }}>
                Keep this to myself: {person?.name || `this ${vocab.member}`} won&rsquo;t see it
              </span>
            </label>
          )}

          <OfflineDisabledWrap message="Saving a check-in needs a connection.">
            <Button variant="primary" fullWidth style={{ marginTop: 'var(--space-4)' }} disabled={pending || nothingToSave} onClick={() => save()}>
              Save check-in
            </Button>
          </OfflineDisabledWrap>
        </Card>
      )}

      {isLoading && (
        <Card size="dense">
          <Skeleton height={18} style={{ marginBottom: 12 }} />
          <Skeleton height={18} />
        </Card>
      )}

      {isError && !entries && (
        <Card size="dense">
          <div style={{ fontSize: 14, color: 'var(--color-muted)' }}>
            Couldn&rsquo;t load check-ins just now.
          </div>
        </Card>
      )}

      {entries && entries.length === 0 && (
        <EmptyState title="No check-ins yet" body="Record a weigh-in or how a workout felt." />
      )}

      {entries && entries.length > 0 && (
        <Card flush>
          {entries.map((entry, index) => (
            <div
              key={entry.id}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 'var(--space-2)',
                padding: 'var(--space-3)',
                borderBottom: index === entries.length - 1 ? 'none' : '1px solid var(--color-border)',
              }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-muted)' }}>
                  {/* enteredAt is an INSTANT; formatDateLabel takes a local date string, so the
                      conversion happens here rather than being assumed. Without it a check-in
                      logged late evening in a negative-offset zone would read as the next day. */}
                  {formatDateLabel(toLocalDateStr(entry.enteredAt))}
                  {entry.authorName && ` · ${entry.authorName}`}
                  {/* ⚠️ The trainer's own signal that this one is private. Without it a trainer
                      cannot tell, while reading, which entries their client can see -- and would
                      eventually write a private observation into the visible slot. */}
                  {!entry.visibleToPerson && ` · ${isManager ? `${ownerName ?? 'the trainer'} and assistants` : 'you and your assistants'}`}
                </div>
                {entry.bodyWeight != null && (
                  <div style={{ fontSize: 'var(--text-md)', fontWeight: 'var(--weight-semibold)', marginTop: 2 }}>
                    {Number(entry.bodyWeight)} {entry.bodyWeightUnit}
                  </div>
                )}
                {entry.note && (
                  <CheckInNote note={entry.note} about={`check-in from ${formatDateLabel(toLocalDateStr(entry.enteredAt))}`} />
                )}
              </div>
              {(entry.authoredByYou || !isMember) && (
                <OfflineDisabledWrap message="Removing a check-in needs a connection.">
                  <IconButton
                    icon={IconTrash}
                    label={`Remove check-in from ${formatDateLabel(toLocalDateStr(entry.enteredAt))}`}
                    tone="danger"
                    onClick={() => confirmDiscard(entry)}
                  />
                </OfflineDisabledWrap>
              )}
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}

// What was written, six lines of it and then More: one long check-in pushed the ones before it off the
// screen (Duet, 2026-12-25). The same More as the last workout's note on the Log page.
function CheckInNote({ note, about }) {
  const [open, setOpen] = useState(false);
  const [text, cut] = useCutText(note, open);
  return (
    <div className="check-in-note">
      <div ref={text} className={`check-in-note-text${open ? ' is-open' : ''}`}>{note}</div>
      {(cut || open) && (
        <button
          type="button"
          className="check-in-note-more"
          aria-expanded={open}
          aria-label={`${open ? 'Less' : 'More'}: ${about}`}
          onClick={() => setOpen(!open)}
        >
          {open ? 'Less' : 'More'}
        </button>
      )}
    </div>
  );
}

const fieldLabelStyle = {
  display: 'block',
  fontSize: 'var(--text-sm)',
  color: 'var(--color-muted)',
  marginBottom: 'var(--space-1)',
};

const inputStyle = {
  width: '100%',
  minHeight: 44,
  padding: '0 var(--space-2)',
  // 16px, or iOS Safari zooms the viewport on focus (frontend-core.md).
  fontSize: 'var(--text-md)',
  color: 'var(--color-text)',
  background: 'var(--color-surface)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
};
