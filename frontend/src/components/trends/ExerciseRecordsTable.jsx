import { formatDateLabel, formatRestTime } from '../../utils/datetime';
import { displayWeight } from '../../utils/formulas';
import { dtoVolumeKind, formatVolume } from '../../utils/sessionVolume';
import Skeleton from '../shared/Skeleton';
import SectionLabel from '../shared/SectionLabel';
import { formatWhole } from '../../utils/formatSet';

// The selected exercise's bests: all-time, or on Free `period` ("last 90 days"), all that Free's History holds.
// The headings say which, so nobody reads a 90-day best as their best ever. This is the one part of Trends meant to be consulted
// mid-workout ("what have I done for 5+ before?"), so it stays a plain readable table rather than
// another plot.

const rowStyle = {
  display: 'flex',
  alignItems: 'baseline',
  justifyContent: 'space-between',
  gap: 8,
  padding: '8px 0',
  borderBottom: '1px solid var(--color-subtle-bg)',
  fontSize: 14,
};

const labelStyle = { color: 'var(--color-muted)' };
const valueStyle = { fontWeight: 600, textAlign: 'right' };
const dateStyle = { color: 'var(--color-muted)', fontSize: 12, fontWeight: 400, marginLeft: 6 };

function Row({ label, value, date, empty }) {
  return (
    <div style={rowStyle}>
      <span style={labelStyle}>{label}</span>
      <span style={empty ? { ...valueStyle, color: 'var(--color-muted)', fontWeight: 400 } : valueStyle}>
        {value}
        {date && <span style={dateStyle}>{formatDateLabel(date)}</span>}
      </span>
    </div>
  );
}

// The shared primitive, with only the spacing this table needs. It was previously a LOCAL component
// of the same name, shadowing the import -- so the app had two `SectionLabel`s that rendered at
// different sizes and weights, and which one you got depended on which file you were reading.
function RecordsSectionLabel({ children }) {
  return <SectionLabel style={{ margin: 'var(--space-4) 0 var(--space-1)' }}>{children}</SectionLabel>;
}

export default function ExerciseRecordsTable({ records, loading, defaultUnit, period = null }) {
  if (loading) {
    return (
      <div style={{ marginTop: 16 }}>
        <Skeleton width={90} height={11} style={{ marginBottom: 10 }} />
        <Skeleton width="100%" height={120} radius={8} />
      </div>
    );
  }
  if (!records || records.totalSets === 0) {
    return null;
  }

  const covering = period ? ` \u00b7 ${period}` : '';
  const w = (lb) => displayWeight(lb, defaultUnit);

  // The session-volume record, in the exercise's own unit (utils/sessionVolume.js): pounds, total
  // reps for an unloaded exercise, total time for a hold -- the same formatVolume the celebration
  // and the PRs board use, so one record reads identically on all three. Rendered in every view,
  // since every exercise now has one. A records payload cached before volumeKind existed held a
  // 0 lb figure for bodyweight/holds, so those two views skip the row until it refetches rather
  // than print "0 lb".
  const sessionVolumeRow = records.bestSessionVolume && (records.volumeKind || !(records.bodyweightOnly || records.durationTracked)) && (
    <Row
      // A hold's session volume is its total time (lower test pass, Dec 4: "Best session volume
      // 0:30" on Child's Pose), so it is named as one there.
      label={records.durationTracked ? 'Most time in one workout' : 'Most volume in one workout'}
      value={formatVolume(records.bestSessionVolume.valueLb, dtoVolumeKind(records), defaultUnit)}
      date={records.bestSessionVolume.date}
    />
  );

  // Same call as bodyweightOnly below, one measure over: a hold carries 0 reps, so every
  // weight- and rep-based record is 0 and a column of zeros is worse than no column. The two
  // records that mean anything are the longest time and the heaviest load held -- kept separate
  // rather than fused into one load-adjusted score, exactly as heaviest weight sits beside
  // est. 1RM. Mirrors ExerciseRecordsDto.durationTracked.
  if (records.durationTracked) {
    return (
      <div style={{ marginTop: 8 }}>
        <RecordsSectionLabel>Records{covering}</RecordsSectionLabel>
        <Row
          label="Longest time"
          value={
            records.longestHold.weightLb > 0
              ? `${formatRestTime(records.longestHold.durationSeconds)} @ ${w(records.longestHold.weightLb)} ${defaultUnit}`
              : formatRestTime(records.longestHold.durationSeconds)
          }
          date={records.longestHold.date}
        />
        {/* Only worth a row once something was actually loaded -- otherwise it just restates the
            longest time at 0 lb. */}
        {records.heaviestLoadHeld?.weightLb > 0 && (
          <Row
            label="Heaviest load held"
            value={`${w(records.heaviestLoadHeld.valueLb)} ${defaultUnit} × ${formatRestTime(records.heaviestLoadHeld.durationSeconds)}`}
            date={records.heaviestLoadHeld.date}
          />
        )}
        {sessionVolumeRow}
        <Row label="Total time" value={formatRestTime(records.totalHoldSeconds)} />
        <Row label="Total sets" value={records.totalSets} />
      </div>
    );
  }

  // Every weight-based record is 0 for an exercise never loaded (pull-ups, push-ups) -- and an
  // est. 1RM there is a rep count wearing a costume. Reps are the real record, so that's all we
  // show. Mirrors ExerciseRecordsDto.bodyweightOnly / SetMeasures#comparableLb.
  if (records.bodyweightOnly) {
    return (
      <div style={{ marginTop: 8 }}>
        <RecordsSectionLabel>Records &middot; bodyweight{covering}</RecordsSectionLabel>
        <Row
          label="Most reps in a set"
          value={`${records.mostReps.reps} reps`}
          date={records.mostReps.date}
        />
        {sessionVolumeRow}
        <Row label="Total reps" value={`${records.totalReps} reps`} />
        <Row label="Total sets" value={records.totalSets} />
      </div>
    );
  }

  return (
    <div style={{ marginTop: 8 }}>
      <RecordsSectionLabel>{period ? `Bests${covering}` : 'All-time bests'}</RecordsSectionLabel>
      {/* Epley-estimated, so this legitimately disagrees with "Heaviest weight" below it: a
          185 lb x 8 estimates to ~234 lb and outranks a 225 lb x 1 single. That disagreement is
          the reason both rows exist -- the qualifier names the set the estimate came from, so a
          number that beats your best actual lift doesn't read as a bug. Guarded because the
          backend sends null when every set is bodyweight. */}
      {records.bestEst1rm && (
        <Row
          label="Best est. 1RM"
          value={`${w(records.bestEst1rm.valueLb)} ${defaultUnit} (${w(records.bestEst1rm.weightLb)} ${defaultUnit} × ${records.bestEst1rm.reps})`}
          date={records.bestEst1rm.date}
        />
      )}
      <Row
        label="Heaviest weight"
        value={`${w(records.heaviestWeight.valueLb)} ${defaultUnit} × ${records.heaviestWeight.reps}`}
        date={records.heaviestWeight.date}
      />
      <Row
        label="Best set volume"
        value={`${formatWhole(w(records.bestSetVolume.valueLb))} ${defaultUnit}`}
        date={records.bestSetVolume.date}
      />
      {sessionVolumeRow}
      <Row
        label="Most reps in a set"
        // "8 @ 260 lb", not the app's usual "260 lb × 8" -- this row's subject is the rep count, and
        // the weight is the qualifier. Written out as "reps" because a bare "8 × 260 lb" reads
        // backwards next to the weight-first rows above it.
        value={`${records.mostReps.reps} reps @ ${w(records.mostReps.weightLb)} ${defaultUnit}`}
        date={records.mostReps.date}
      />

      <RecordsSectionLabel>{period ? `Totals${covering}` : 'Lifetime'}</RecordsSectionLabel>
      <Row label="Total sets" value={records.totalSets} />
      <Row label="Total reps" value={records.totalReps} />
      <Row label="Total volume" value={`${formatWhole(w(records.totalVolumeLb))} ${defaultUnit}`} />
    </div>
  );
}
