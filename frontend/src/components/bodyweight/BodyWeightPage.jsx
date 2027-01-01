import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { downloadBodyWeightCsv } from '../../api/bodyWeights';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useArrival } from '../../hooks/useArrival';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useBodyWeights } from '../../hooks/useBodyWeights';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { useGoBack } from '../../hooks/useGoBack';
import { saveBodyWeight } from '../../lib/bodyWeights';
import { chartSpans, inUnit, weightText, within } from '../../utils/bodyWeight';
import { formatDay, todayStr } from '../../utils/dateRange';
import { formatDayHeading } from '../../utils/datetime';
import BackLink from '../shared/BackLink';
import Button from '../shared/Button';
import Card from '../shared/Card';
import EmptyState from '../shared/EmptyState';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import PageTitle from '../shared/PageTitle';
import SegmentedToggle from '../shared/SegmentedToggle';
import Skeleton from '../shared/Skeleton';
import { IconChevronRight, IconScale } from '../shared/icons';
import ExerciseLine from '../trends/ExerciseLine';
import WeighInSheet from './WeighInSheet';
import { CHART_PACE, drawLine } from '../trends/chartMotion';

const FIRST_ROWS = 8;

/**
 * The active person's body weight (Nate, 2026-12-26): in the account menu once it is on for them in App settings.
 *
 * Adults only, and private: PersonDto.bodyWeightOn is false to a family member who may not see it, and the server
 * refuses them too. No goals, BMI, or colors for up and down.
 */
export default function BodyWeightPage() {
  const goBack = useGoBack();
  const { account, people } = useAuth();
  const { activePersonId } = useAppState();
  const person = people.find((p) => String(p.id) === String(activePersonId));

  return (
    <div className="body-weight">
      <BackLink onClick={goBack}>&larr; Back</BackLink>
      <PageTitle>Body weight</PageTitle>
      {person?.bodyWeightOn ? (
        <Weights key={person.id} person={person} unit={account?.defaultUnit || 'lb'} />
      ) : (
        <NotOn person={person} />
      )}
    </div>
  );
}

// Reached by switching person here, or by an old link.
function NotOn({ person }) {
  const navigate = useNavigate();
  const { canWritePerson, isMember, ownerName } = useAccountAccess();
  if (!canWritePerson(person?.id)) {
    return <EmptyState icon={IconScale} title="This is private" body="Only they, and anyone who logs for them, can see a person’s body weight." />;
  }
  return (
    <EmptyState
      icon={IconScale}
      title={`Body weight is off for ${person?.name ?? 'this person'}`}
      body={isMember ? `It’s for adults, and only shows once ${ownerName || 'the account owner'} turns it on.` : 'It’s for adults, and only shows once it’s turned on.'}
      action={
        // Never on a member's own word: that sign-in may be a child's (BodyWeightService#track).
        !isMember && (
          <Button variant="secondary" onClick={() => navigate('/app/settings/body-weight')}>
            Open App settings
          </Button>
        )
      }
    />
  );
}

function Weights({ person, unit }) {
  const queryClient = useQueryClient();
  const { openConfirm } = useUI();
  const { run } = useGatedMutation({ errorMessage: 'Couldn’t download it. Try again.' });
  const { entries, loading, unavailable } = useBodyWeights(person.id);
  // The day the sheet is open on.
  const [weighing, setWeighing] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const today = todayStr();

  const add = (
    <Button variant="primary" onClick={() => setWeighing(today)}>
      Add weight
    </Button>
  );

  function remove(date) {
    setWeighing(null);
    openConfirm("This can't be undone.", () => saveBodyWeight(queryClient, { personId: person.id, date }), {
      title: `Remove the weight from ${formatDay(date)}?`,
      confirmLabel: 'Remove',
    });
  }

  const rows = showAll ? entries : entries.slice(0, FIRST_ROWS);
  return (
    <>
      {loading && entries.length === 0 && (
        <Card size="dense">
          <Skeleton height={40} style={{ marginBottom: 16 }} />
          <Skeleton height={178} />
        </Card>
      )}
      {!loading && entries.length === 0 && (
        <EmptyState
          icon={IconScale}
          title={unavailable ? 'Earlier weights need a connection the first time' : 'No weights yet'}
          body={unavailable ? 'You can still add one now.' : 'Add one whenever you like. It works without a signal.'}
          action={add}
        />
      )}
      {entries.length > 0 && (
        <>
          <WeightChart entries={entries} unit={unit} today={today} action={add} />
          <Card flush as="section" aria-label="All weights">
            <ul className="weigh-rows">
              {rows.map((entry) => (
                <li key={entry.date}>
                  <button type="button" className="weigh-row pressable pressable-subtle" aria-haspopup="dialog" onClick={() => setWeighing(entry.date)}>
                    <span>{formatDayHeading(entry.date)}</span>
                    <b>
                      {weightText(inUnit(entry, unit))} {unit}
                    </b>
                    <IconChevronRight size={16} />
                  </button>
                </li>
              ))}
            </ul>
          </Card>
          {entries.length > rows.length && (
            <Button variant="ghost" onClick={() => setShowAll(true)}>
              Show all {entries.length}
            </Button>
          )}
        </>
      )}
      <p className="body-weight-private">
        Only {person.name}, and anyone who logs for them, can see this. Connected AI apps can’t read it.
      </p>
      {entries.length > 0 && (
        <OfflineDisabledWrap message="Downloading needs a connection.">
          <Button
            variant="ghost"
            size="sm"
            onClick={run(() => downloadBodyWeightCsv(person.id), { offlineMessage: 'Downloading needs a connection.' })}
          >
            Download as a spreadsheet
          </Button>
        </OfflineDisabledWrap>
      )}
      {weighing && (
        <WeighInSheet
          entries={entries}
          date={weighing}
          unit={unit}
          onClose={() => setWeighing(null)}
          onRemove={remove}
          onSave={(date, weight) => {
            saveBodyWeight(queryClient, { personId: person.id, date, weight, unit });
            setWeighing(null);
          }}
        />
      )}
    </>
  );
}

function WeightChart({ entries, unit, today, action }) {
  const [span, setSpan] = useState('3');
  const [picked, setPicked] = useState(null);
  const spans = chartSpans(entries, today);
  const inSpan = within(entries, span, today);
  // Nothing in it lately: the last one is still what they weigh.
  const shown = inSpan.length ? inSpan : entries.slice(0, 1);
  const points = shown.map((entry) => ({ date: entry.date, sessionId: entry.date, value: inUnit(entry, unit) })).reverse();
  const found = points.findIndex((p) => p.date === picked);
  const at = found < 0 ? points.length - 1 : found;
  const point = points[at];
  const latest = at === points.length - 1;
  const ref = useArrival((play, card) => drawLine(play, card, points[0].value), { slower: CHART_PACE });

  return (
    <Card ref={ref} as="section" size="dense" className="body-weight-chart" data-testid="body-weight-chart">
      <div className={`body-weight-head${points.some((p) => p.date.slice(0, 4) !== today.slice(0, 4)) ? ' body-weight-head--years' : ''}`}>
        <div>
          <h2 className="trends-card-title">
            {latest ? 'Latest · ' : ''}
            {formatDayHeading(point.date)}
          </h2>
          <p className="trends-figure" data-testid="body-weight-figure">
            {weightText(point.value)}
            <small> {unit}</small>
          </p>
        </div>
        {action}
      </div>
      {/* On a line of its own: beside the button a longer one pushed the button down, and the chart with it. */}
      <p className="body-weight-change">{changeText(points, at, unit)}</p>
      {points.length > 1 && (
        <ExerciseLine
          key={`${span} ${points.length}`}
          points={points}
          view={{ tick: String, say: (n) => ({ value: weightText(n), unit }) }}
          picked={at}
          onPick={(i) => setPicked(points[i].date)}
          label="Weight on the chart"
          byDate
        />
      )}
      {spans.length > 1 && (
        <SegmentedToggle
          ariaLabel="How far back"
          fill
          value={span}
          onChange={(value) => {
            setPicked(null);
            setSpan(value);
          }}
          options={spans.map(({ value, label }) => ({ value, label }))}
        />
      )}
    </Card>
  );
}

function changeText(points, at, unit) {
  if (points.length === 1) return 'Add another to start the line.';
  if (at === 0) return 'The first on the chart.';
  const change = Math.round((points[at].value - points[0].value) * 100) / 100;
  const since = formatDay(points[0].date);
  if (change === 0) return `The same as ${since}`;
  return `${change > 0 ? '+' : '−'}${weightText(Math.abs(change))} ${unit} since ${since}`;
}
