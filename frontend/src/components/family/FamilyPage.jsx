import { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useCatalogById } from '../../hooks/useCatalogById';
import { useGoBack } from '../../hooks/useGoBack';
import { flattenHistory } from '../../lib/historySync';
import { useStatsFromHistory } from '../../hooks/useStatsFromHistory';
import { useViewerZone } from '../../hooks/useViewerZone';
import { useWaitingWorkouts } from '../../hooks/useWaitingWorkouts';
import { formatDay } from '../../utils/dateRange';
import { formatDayHeading } from '../../utils/datetime';
import { buildFamily, familyJournal, familyWeek, sinceTheyStarted, timeTogether } from '../../utils/familyPage';
import { formatSetSpaced } from '../../utils/formatSet';
import { namesText } from '../../utils/groupRun';
import { planIncludes } from '../../utils/planFeatures';
import { formatRunLength } from '../../utils/routineRuns';
import { isoDay } from '../../utils/statsFromHistory';
import BackLink from '../shared/BackLink';
import Card from '../shared/Card';
import EmptyState from '../shared/EmptyState';
import ExerciseThumb from '../shared/ExerciseThumb';
import Facts from '../shared/Facts';
import { HistoryWindowHeading } from '../shared/HistoryWindowNotice';
import { windowHeading } from '../shared/historyWindowCopy';
import IconButton from '../shared/IconButton';
import OfflineDataNotice from '../shared/OfflineDataNotice';
import PageTitle from '../shared/PageTitle';
import PersonCircle from '../shared/PersonCircle';
import SectionLabel from '../shared/SectionLabel';
import Skeleton from '../shared/Skeleton';
import WaitingWorkouts from '../shared/WaitingWorkouts';
import { IconCalendar, IconChevronLeft, IconChevronRight, IconFlag, IconHouse, IconStar, IconTrophy } from '../shared/icons';
import { usePlayPeople } from '../timed/playPeople';
import { trendsExercisePath } from '../trends/trendsRoutes';
import { showsFamily } from './familyAccess';

const DAYS_AT_A_TIME = 14;
const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MONTH_LETTERS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * The Family page (Nate, 2026-12-27): what a household that trains together has done, in one calm place.
 * Opened from the account menu; no tab, no card elsewhere.
 *
 * Top to bottom: Time together, This week, Since they started, then a day-by-day journal in which a
 * milestone, a first time and "a year ago today" are rows, not cards of their own.
 *
 * Everything is worked out on this device from the History it already holds for each person
 * (utils/familyPage.js), through the same hook Trends reads, so the page asks the server for nothing of its
 * own and is the same page with no signal. What must stay true is in .claude/rules/family-page.md: nobody
 * ranked, nothing private (no body weight, check-ins or notes), and "together" only where it is certain.
 */
export default function FamilyPage() {
  const goBack = useGoBack();
  const { account } = useAuth();
  const { visiblePeople } = useAccountAccess();

  // A link followed on a sign-in the page isn't for (familyAccess.js) lands on Log, as an unknown address does.
  if (!showsFamily(account, visiblePeople)) return <Navigate to="/app/log" replace />;

  return (
    <div className="family">
      <BackLink onClick={goBack}>&larr; Back</BackLink>
      <PageTitle>Family</PageTitle>
      <Family people={visiblePeople} plan={account?.plan} />
    </div>
  );
}

function Family({ people, plan }) {
  const zone = useViewerZone();
  const [held, setHeld] = useState({}); // by person: { digests, status, historyWindow }, once their History has answered
  const report = useCallback((id, feed) => setHeld((was) => ({ ...was, [id]: feed })), []);
  const [back, setBack] = useState(0);
  const [days, setDays] = useState(DAYS_AT_A_TIME);

  const waiting = people.some((p) => !held[p.id] || held[p.id].status === 'loading');
  const ready = people.filter((p) => held[p.id]?.status === 'ready');
  // No History on this device for them and none arriving: said by name, and left out of every number.
  const missing = people.filter((p) => held[p.id]?.status === 'unavailable');

  // On Free the device holds the window only (90 days, the server's number). The page is then about that
  // window and says so once, under its title, as History, PRs and Trends do; nothing on it is locked.
  const hiddenSessions = planIncludes(plan, 'FULL_HISTORY') ? 0 : ready.reduce((n, p) => n + (held[p.id].historyWindow?.hiddenSessions ?? 0), 0);
  const windowStart = hiddenSessions > 0 ? ready.map((p) => held[p.id].historyWindow?.windowStart).find(Boolean) ?? null : null;
  const full = hiddenSessions === 0;
  const earliestHiddenAt = ready.map((p) => held[p.id].historyWindow?.earliestHiddenAt).filter(Boolean).sort()[0] ?? null;

  // `held` changes only when somebody's History does (PersonFeed), so this is not rebuilt on a week's arrow.
  const family = useMemo(
    () =>
      buildFamily(
        people.filter((p) => held[p.id]?.status === 'ready').map((person) => ({ person, digests: held[person.id].digests, live: held[person.id].live })),
        { zone, now: Date.now() },
      ),
    [people, held, zone],
  );
  const parts = useMemo(() => {
    const now = Date.now();
    return {
      together: timeTogether(family, { zone, now, windowStart }),
      week: familyWeek(family, { zone, now, back }),
      since: sinceTheyStarted(family, { zone }),
      journal: familyJournal(family, { zone, now, full, days }),
    };
  }, [family, zone, windowStart, back, full, days]);

  const feeds = people.map((p) => <PersonFeed key={p.id} personId={p.id} report={report} />);

  if (waiting) {
    return (
      <>
        {feeds}
        <Loading />
      </>
    );
  }
  if (ready.length === 0) {
    return (
      <>
        {feeds}
        <EmptyState
          icon={IconHouse}
          title="Family needs a connection the first time"
          body="Once everyone’s workouts are on this device, this page works anywhere."
        />
      </>
    );
  }

  const unsynced = people
    .flatMap((p) => (held[p.id].unsynced ?? []).map((w) => ({ ...w, who: p.name })))
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  const anyWorkouts = family.people.some((p) => p.workouts.length > 0);
  const period = windowStart ? windowHeading(windowStart) : null;

  return (
    <>
      {feeds}
      {/* What isn't in these numbers yet, as Trends says it. With no workouts at all the band below says it. */}
      {anyWorkouts && <OfflineDataNotice updatedAt={Math.min(...ready.map((p) => held[p.id].updatedAt))} />}
      <HistoryWindowHeading plan={plan} historyWindow={windowStart ? { windowStart, hiddenSessions, earliestHiddenAt } : null} />
      {missing.length > 0 && (
        <p className="family-note">{`${namesText(missing.map((p) => possessive(p.name)))} workouts need a connection the first time, so they aren’t counted here yet.`}</p>
      )}
      {anyWorkouts ? (
        <div className="family-columns">
          <div className="family-cards">
            <TimeTogether together={parts.together} period={period} />
            <Week week={parts.week} onBack={() => setBack((n) => n + 1)} onForward={() => setBack((n) => Math.max(0, n - 1))} />
            <Since lines={parts.since} period={period} />
          </div>
          <Journal journal={parts.journal} onMore={() => setDays((n) => n + DAYS_AT_A_TIME)} />
        </div>
      ) : unsynced.length > 0 ? (
        <WaitingWorkouts workouts={unsynced} />
      ) : (
        <EmptyState icon={IconHouse} title="Nothing here yet" body="When anyone trains, their week shows up here." />
      )}
    </>
  );
}

// One per person, drawing nothing: their History through the hook Trends and the widgets read, so the sets
// still waiting to sync are in it and it comes from the device with no signal (WidgetSync does the same).
function PersonFeed({ personId, report }) {
  const unsynced = useWaitingWorkouts(personId);
  const { digests, history, live: queued, status, historyWindow, updatedAt } = useStatsFromHistory(personId);
  // The workout in progress while its sets wait to sync, and the routines History already has in it
  // (familyPage.js#runsIn), so one started together reads the same before the sync as after.
  const live = useMemo(() => {
    if (!queued) return null;
    const id = queued.id ?? null;
    return { id, runs: id == null ? null : flattenHistory(history).find((s) => s.id === id)?.runs ?? null };
  }, [queued, history]);
  useEffect(() => {
    report(personId, { digests, status, historyWindow, updatedAt, live, unsynced });
  }, [personId, digests, status, historyWindow, updatedAt, live, unsynced, report]);
  return null;
}

function Loading() {
  return (
    <div className="family-columns" aria-busy="true" aria-label="Loading">
      <div className="family-cards">
        {[96, 148].map((height) => (
          <Card key={height}>
            <Skeleton width="40%" height={14} />
            <Skeleton height={height} radius={12} style={{ marginTop: 'var(--space-4)' }} />
          </Card>
        ))}
      </div>
    </div>
  );
}

// ── Time together ─────────────────────────────────────────────────────────────────────────────

function TimeTogether({ together, period }) {
  if (!together) {
    return (
      <Card className="family-card">
        <CardHead title="Time together" />
        <p className="family-quiet">Start a routine for two or more of you, and the time you train together adds up here.</p>
      </Card>
    );
  }
  const { seconds, count, bars, weekly, usualDays } = together;
  const tallest = Math.max(...bars.map((b) => b.seconds));
  const now = bars.find((b) => b.current);
  return (
    <Card className="family-card">
      <CardHead title="Time together" aside={period ?? 'Last 12 months'} />
      <div className="trends-figure">
        <Length seconds={seconds} />
      </div>
      <p className="activity-comparison">
        {count === 1 ? '1 workout together' : `${count} workouts together`}
        {usualDays.length > 0 && `, mostly ${namesText(usualDays)}`}
      </p>
      <div
        className={`family-bars${weekly ? ' family-bars--weekly' : ''}`}
        role="img"
        aria-label={`Time together ${weekly ? 'each week' : 'each month'}. ${weekly ? 'This week' : 'This month'}: ${formatRunLength(now?.seconds) ?? 'none yet'}.`}
      >
        {bars.map((bar) => (
          <span key={bar.key} className={bar.current ? 'is-now' : undefined}>
            <i style={{ height: bar.seconds ? `${Math.max(6, Math.round((bar.seconds / tallest) * 100))}%` : undefined }} />
            <b>{bar.month == null ? '' : weekly ? MONTH_NAMES[bar.month] : MONTH_LETTERS[bar.month]}</b>
          </span>
        ))}
      </div>
    </Card>
  );
}

// "41 h", "7 h 30 min", "45 min": the card's figure, the unit small beside the number.
function Length({ seconds }) {
  const minutes = Math.max(1, Math.round(seconds / 60));
  const hours = Math.floor(minutes / 60);
  if (hours >= 10) {
    return (
      <>
        {Math.round(minutes / 60)}
        <small> h</small>
      </>
    );
  }
  return (
    <>
      {hours > 0 && (
        <>
          {hours}
          <small> h </small>
        </>
      )}
      {(hours === 0 || minutes % 60 > 0) && (
        <>
          {minutes % 60}
          <small> min</small>
        </>
      )}
    </>
  );
}

// ── This week ─────────────────────────────────────────────────────────────────────────────────

function Week({ week, onBack, onForward }) {
  const people = usePlayPeople();
  const thisWeek = week.today != null;
  const title = thisWeek ? 'This week' : `${formatDay(isoDay(week.start))} to ${formatDay(isoDay(week.end))}`;

  return (
    <Card className="family-card">
      <div className="trends-card-head">
        <h2 className="trends-card-title">{title}</h2>
        <span className="family-pager">
          <IconButton icon={IconChevronLeft} label="Earlier week" disabled={!week.hasEarlier} onClick={onBack} />
          <IconButton icon={IconChevronRight} label="Later week" disabled={thisWeek} onClick={onForward} />
        </span>
      </div>
      {week.workouts > 0 ? (
        <>
          <div className="trends-figure">
            {week.workouts}
            <small> {week.workouts === 1 ? 'workout' : 'workouts'}</small>
          </div>
          {week.together > 0 && <p className="activity-comparison">{timesTogether(week.together)}</p>}
        </>
      ) : (
        <p className="family-fresh">{thisWeek ? 'A fresh week' : 'A week off'}</p>
      )}

      {/* The picture is for the eye; the same week is read out below it, a person at a time. */}
      <div className="family-board" aria-hidden="true">
        {DAY_LETTERS.map((letter, day) => (
          <span key={day} className={`family-board-day${week.today === day ? ' is-today' : ''}`} style={{ gridRow: 1, gridColumn: day + 2 }}>
            {letter}
          </span>
        ))}
        {week.bands.flatMap((band) =>
          runsOf(band.rows).map(([from, to]) => (
            <span key={`${band.day}-${from}`} className="family-band" style={{ gridColumn: band.day + 2, gridRow: `${from + 2} / ${to + 3}` }} />
          )),
        )}
        {week.rows.map(({ person, days }, row) => (
          <FamilyRowOfDays key={person.id} person={person} days={days} row={row} color={people(person.id).color} />
        ))}
      </div>
      <ul className="sr-only">
        {week.rows.map(({ person, days }) => (
          <li key={person.id}>{spokenWeek(person, days, thisWeek)}</li>
        ))}
      </ul>
      {week.bands.length > 0 && (
        <p className="family-key" aria-hidden="true">
          <i />
          Trained together
        </p>
      )}
    </Card>
  );
}

function FamilyRowOfDays({ person, days, row, color }) {
  return (
    <>
      <span className="family-who" style={{ gridRow: row + 2, gridColumn: 1 }}>
        <PersonCircle personId={person.id} size={24} />
        <span>{person.name}</span>
      </span>
      {days.map((day, at) => (
        <span
          key={at}
          className={`family-mark${day.trained ? ' is-on' : ''}`}
          style={{ gridRow: row + 2, gridColumn: at + 2, ...(day.trained ? { '--family-person': color } : null) }}
        />
      ))}
    </>
  );
}

// [0, 1, 3] -> [[0, 1], [3, 3]]: a band is drawn over neighbours only, so it never covers the row of
// someone between them who wasn't in it.
function runsOf(rows) {
  const runs = [];
  for (const row of rows) {
    const last = runs[runs.length - 1];
    if (last && last[1] === row - 1) last[1] = row;
    else runs.push([row, row]);
  }
  return runs;
}

const timesTogether = (n) => (n === 1 ? 'Together once' : n === 2 ? 'Together twice' : `Together ${n} times`);

function spokenWeek(person, days, thisWeek) {
  const trained = days
    .map((day, at) => (day.trained ? `${DAY_NAMES[at]}${day.with.length ? ` with ${namesText(day.with)}` : ''}` : null))
    .filter(Boolean);
  return trained.length ? `${person.name} trained ${namesText(trained)}.` : thisWeek
      ? `${person.name} hasn’t trained this week.`
      : `${person.name} didn’t train that week.`;
}

// ── Since they started ────────────────────────────────────────────────────────────────────────

function Since({ lines, period }) {
  const navigate = useNavigate();
  const { selectPerson } = useAppState();
  if (lines.length === 0) return null;

  const open = (line) => {
    // Their own exercise page on Trends: the page is one person's, so that person comes with it.
    selectPerson(line.person.id);
    navigate(trendsExercisePath(line.exerciseId), { state: { from: 'family' } });
  };

  return (
    <Card flush className="family-card family-list">
      <CardHead title={period ? `In the ${period.charAt(0).toLowerCase()}${period.slice(1)}` : 'Since they started'} />
      {lines.map((line) => (
        <button
          key={line.person.id}
          type="button"
          className="family-row family-row--since pressable"
          aria-label={`${line.person.name}, ${line.name}: from ${line.from} to ${line.to} ${line.unit}. Open in Trends.`}
          onClick={() => open(line)}
        >
          <PersonCircle personId={line.person.id} size={32} className="family-row-lead" />
          <span className="family-row-words">
            <b>{line.person.name}</b>
            <small>{line.name}</small>
          </span>
          <span className="family-row-value">
            {line.from} <span className="family-to">to</span> {line.to} {line.unit}
            {!period && <small>since {sinceDay(line.since)}</small>}
          </span>
          <IconChevronRight size={16} />
        </button>
      ))}
    </Card>
  );
}

// ── Day by day ────────────────────────────────────────────────────────────────────────────────

function Journal({ journal, onMore }) {
  const navigate = useNavigate();
  const { selectPerson } = useAppState();
  const catalog = useCatalogById();
  if (journal.days.length === 0) return null;

  // History is one person's, so opening a workout there switches to whose it is.
  const open = (personId, sessionId) => {
    selectPerson(personId);
    navigate('/app/history', sessionId != null ? { state: { historyRevealSessionId: sessionId } } : undefined);
  };

  return (
    <div className="family-journal">
      <SectionLabel as="h2">Day by day</SectionLabel>
      {journal.days.map(({ day, rows }) => (
        <Card key={day} flush as="section" className="family-list" aria-label={formatDayHeading(isoDay(day))}>
          <h3 className="family-day">{formatDayHeading(isoDay(day))}</h3>
          {rows.map((row) => (
            <JournalRow key={row.key} row={row} open={open} catalog={catalog} />
          ))}
        </Card>
      ))}
      {journal.more && (
        <button type="button" className="family-more pressable" onClick={onMore}>
          Show earlier days
        </button>
      )}
    </div>
  );
}

function JournalRow({ row, open, catalog }) {
  switch (row.type) {
    case 'together': {
      const names = namesText(row.people.map((p) => p.name));
      const length = formatRunLength(row.seconds);
      return (
        <button type="button" className="family-row family-row--together pressable" onClick={() => open(row.personId, row.sessionId)}>
          <Faces people={row.people} />
          <span className="family-row-words">
            <b>{row.name || 'Workout'}</b>
            <small>
              <Facts parts={[`${names} together`, length]} />
            </small>
            {row.exerciseIds.length > 0 && (
              <span className="family-pictures" aria-hidden="true">
                {row.exerciseIds.map((id) => (
                  <ExerciseThumb key={id} exercise={catalog.get(id) ?? { id }} />
                ))}
              </span>
            )}
          </span>
          <IconChevronRight size={16} />
        </button>
      );
    }
    case 'workout': {
      const length = formatRunLength(row.seconds);
      return (
        <button type="button" className="family-row pressable" onClick={() => open(row.person.id, row.sessionId)}>
          <PersonCircle personId={row.person.id} size={32} className="family-row-lead" />
          <span className="family-row-words">
            <b>{row.person.name}</b>
            <small>
              <Facts parts={[row.name, row.exercises > 0 && (row.exercises === 1 ? '1 exercise' : `${row.exercises} exercises`), length]} />
            </small>
          </span>
          <IconChevronRight size={16} />
        </button>
      );
    }
    case 'records': {
      const [first, ...rest] = row.records;
      return (
        <button type="button" className="family-row family-row--news pressable" onClick={() => open(row.person.id, row.sessionId)}>
          <span className="family-tile family-tile--record family-row-lead">
            <IconTrophy size={18} />
          </span>
          <span className="family-row-words">
            <b>
              {row.person.name} <span className="family-pr">{row.records.length === 1 ? 'New PR' : `${row.records.length} new PRs`}</span>
            </b>
            <small>
              {first.exerciseName}
              {first.set && ` ${formatSetSpaced(first.set)}`}
              {rest.length > 0 && ` and ${rest.length} more`}
            </small>
          </span>
          <IconChevronRight size={16} />
        </button>
      );
    }
    case 'firsts': {
      const [first, ...rest] = row.exercises;
      return (
        <button type="button" className="family-row family-row--news pressable" onClick={() => open(row.person.id, row.sessionId)}>
          <span className="family-tile family-row-lead">
            <IconStar size={18} />
          </span>
          <span className="family-row-words">
            <b>{row.person.name}</b>
            <small>First time doing {rest.length > 1 ? `${first.name} and ${rest.length} more` : namesText(row.exercises.map((e) => e.name))}</small>
          </span>
          <IconChevronRight size={16} />
        </button>
      );
    }
    case 'milestone':
      return (
        <div className="family-row family-row--news">
          <span className="family-tile family-row-lead">
            <IconFlag size={18} />
          </span>
          <span className="family-row-words">
            <b>{row.count} workouts together</b>
            <small>Since {formatDay(isoDay(row.since))}</small>
          </span>
        </div>
      );
    case 'ago': {
      const names = namesText(row.people.map((p) => p.name));
      return (
        <div className="family-row family-row--news">
          <span className="family-tile family-row-lead">
            <IconCalendar size={18} />
          </span>
          <span className="family-row-words">
            <b>A year ago today</b>
            <small>{row.name ? `${names} did ${row.name} together` : `${names} ${row.people.length === 2 ? 'both' : 'all'} trained`}</small>
          </span>
        </div>
      );
    }
    default:
      return null;
  }
}

// Who was in it, overlapped in the household's order. Three at most, then a count: the names are beside it.
function Faces({ people }) {
  const shown = people.length > 3 ? people.slice(0, 2) : people;
  return (
    <span className="family-faces family-row-lead" aria-hidden="true">
      {shown.map((p) => (
        <PersonCircle key={p.id} personId={p.id} size={28} />
      ))}
      {people.length > shown.length && <span className="family-faces-more">+{people.length - shown.length}</span>}
    </span>
  );
}

function CardHead({ title, aside }) {
  return (
    <div className="trends-card-head">
      <h2 className="trends-card-title">{title}</h2>
      {aside && <span className="family-period">{aside}</span>}
    </div>
  );
}

// "Mar 3" this year, "Oct 2025" before it: the day stops mattering once it is that long ago.
function sinceDay(day) {
  const date = isoDay(day);
  return date.slice(0, 4) === String(new Date().getFullYear()) ? formatDay(date) : formatDay(date, { month: 'short', year: 'numeric' });
}

const possessive = (name) => (/s$/i.test(name) ? `${name}’` : `${name}’s`);
