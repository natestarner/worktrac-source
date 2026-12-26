import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAppState } from '../../context/AppStateContext';
import { useAuth } from '../../context/AuthContext';
import { useHistoryWindow } from '../../hooks/useHistoryWindow';
import { getRoutineReport } from '../../api/routines';
import { queryKeys } from '../../api/queryKeys';
import { useGoBack } from '../../hooks/useGoBack';
import BackLink from '../shared/BackLink';
import Card from '../shared/Card';
import EmptyState from '../shared/EmptyState';
import HistoryWindowNotice from '../shared/HistoryWindowNotice';
import { windowLabel } from '../shared/historyWindowCopy';
import SectionLabel from '../shared/SectionLabel';
import Skeleton from '../shared/Skeleton';
import RefreshIndicator from '../shared/RefreshIndicator';
import { IconClipboardList } from '../shared/icons';
import { formatDate, formatDateLabel, toLocalDateStr } from '../../utils/datetime';
import { formatSetSpaced } from '../../utils/formatSet';
import { formatRunLength, timesDoneLabel } from '../../utils/routineRuns';
import { ROUTINES_PATH } from './routineRoutes';

// One routine's report (phase 1d), reached from its row on the Routines tab: how often it has been
// done, when last, by whom, how long it usually takes, and each step's best set run by run.
//
// An online read (GET /routines/{id}/report), cached and persisted like any query, so a report
// this device has opened before still shows offline. One never opened here with no way to fetch
// it says so, keyed on the READ's state, never on useOnlineStatus -- the same rule as the
// Routines list (resilience.md's register).
//
// On Free the server shows only the runs inside the history window (billing.md), while Times done
// and Last done stay the whole history: the window notice says what the runs cover, in the words
// PRs and Trends use, and a routine whose every run is older shows its summary alone rather than
// steps reading "Not logged yet".
export default function RoutineReport() {
  const { routineId: routineIdParam } = useParams();
  const routineId = Number(routineIdParam);
  const { activePersonId } = useAppState();
  const { account } = useAuth();
  const { historyWindow } = useHistoryWindow(activePersonId);
  const goBack = useGoBack(ROUTINES_PATH);

  const query = useQuery({
    queryKey: queryKeys.routineReport(activePersonId, routineId),
    queryFn: () => getRoutineReport(activePersonId, routineId),
    enabled: !!activePersonId && Number.isFinite(routineId),
    // Read again every time it opens, over the copy on screen: a client may have trained, or been given
    // this routine, on another device since (Duet, 2026-12-25).
    refetchOnMount: 'always',
    // A routine that is gone (deleted, or another person's) answers 404; asking again won't change it.
    retry: (count, error) => error?.status !== 404 && count < 3,
  });
  const report = query.data;
  const unavailable = report === undefined && (query.isPaused || (query.isError && query.error?.status !== 404));
  const gone = report === undefined && query.error?.status === 404;

  return (
    <div>
      <BackLink onClick={goBack}>← Routines</BackLink>
      <RefreshIndicator show={query.isFetching && !query.isLoading} />

      {query.isLoading && (
        <Card>
          <Skeleton width={180} height={20} style={{ marginBottom: 12 }} />
          <Skeleton width={240} height={14} />
        </Card>
      )}

      {unavailable && (
        <EmptyState
          icon={IconClipboardList}
          title="The report needs a connection the first time."
          body="You can still start the routine and log it."
        />
      )}

      {gone && <EmptyState icon={IconClipboardList} title="This routine is gone." body="It may have been deleted." />}

      {report && (
        <ReportBody
          report={report}
          notice={
            <HistoryWindowNotice
              plan={account?.plan}
              historyWindow={historyWindow}
              lead={`Runs here cover ${windowLabel(historyWindow?.windowStart)}.`}
            />
          }
        />
      )}
    </div>
  );
}

function ReportBody({ report, notice }) {
  const done = timesDoneLabel(report.timesDone);
  const average = formatRunLength(report.averageSeconds);
  // Everybody else with this routine (a trainer's clients, the family). Absent from an older server.
  const others = report.others ?? [];
  const nobody = !done && others.every((o) => !o.lastDoneAt);
  return (
    <div className="routine-report">
      <h1 className="routine-report-title">{report.name}</h1>

      {nobody && (
        <EmptyState
          icon={IconClipboardList}
          title={others.length > 0 ? 'Nobody has done this yet.' : 'Not done yet.'}
          body="Start it from Routines, and each time you do it shows here."
        />
      )}
      <Others others={others} />
      {done && (
        <>
          <Card as="section" aria-label="Summary">
            <dl className="routine-report-stats">
              <div>
                <dt>Times done</dt>
                <dd>{report.timesDone}</dd>
              </div>
              <div>
                <dt>Last done</dt>
                <dd>{formatDate(report.lastDoneAt)}</dd>
              </div>
              <div>
                <dt>Who</dt>
                <dd>{report.people?.length ? report.people.join(', ') : '—'}</dd>
              </div>
              <div>
                <dt>Average length</dt>
                <dd>{average ?? '—'}</dd>
              </div>
            </dl>
          </Card>

          {notice}

          {report.runs.length > 0 && (
            <section className="routine-report-section" aria-labelledby="routine-report-steps">
              <SectionLabel as="h2" id="routine-report-steps">
                Each step over time
              </SectionLabel>
              <div className="routine-report-list">
                {report.steps.map((step) => (
                  <Card key={`${step.stepId ?? 'ex'}-${step.exerciseId}`} as="section" aria-label={step.exerciseName}>
                    <div className="routine-report-step-name">{step.exerciseName}</div>
                    {step.insteadOf && <div className="routine-report-muted">Instead of {step.insteadOf}</div>}
                    {step.points.length === 0 ? (
                      <div className="routine-report-muted">Not logged yet</div>
                    ) : (
                      <ol className="routine-report-points">
                        {step.points.map((p) => (
                          <li key={p.startedAt}>
                            <span className="routine-report-muted">{formatDate(p.startedAt)}</span>
                            <span>
                              {formatSetSpaced(p)}
                              {p.sets > 1 ? ` · ${p.sets} sets` : ''}
                            </span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </Card>
                ))}
              </div>
            </section>
          )}

          {report.runs.length > 0 && (
            <section className="routine-report-section" aria-labelledby="routine-report-runs">
              <SectionLabel as="h2" id="routine-report-runs">
                Recent runs
              </SectionLabel>
              <Card>
                <ol className="routine-report-points">
                  {report.runs.map((run) => (
                    <li key={run.startedAt}>
                      <span className="routine-report-muted">{formatDate(run.startedAt)}</span>
                      <span>
                        {[formatRunLength(run.seconds), `${run.sets} ${run.sets === 1 ? 'set' : 'sets'}`]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </li>
                  ))}
                </ol>
              </Card>
            </section>
          )}
        </>
      )}
    </div>
  );
}

// Who else has this routine and when each last did it. "Not done yet" on the trainer's own page was
// true of the trainer and read as true of everyone (Duet, 2026-12-25).
function Others({ others }) {
  if (others.length === 0) return null;
  return (
    <section className="routine-report-others" aria-labelledby="routine-report-others">
      <SectionLabel as="h2" id="routine-report-others">
        Who has it
      </SectionLabel>
      <Card size="dense">
        <ul className="routine-report-points">
          {others.map((o) => (
            <li key={o.personId}>
              <span className="routine-report-person">{o.name}</span>
              <span className="routine-report-muted">{othersLine(o)}</span>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}

function othersLine({ lastDoneAt, exercisesDone, exercises }) {
  if (!lastDoneAt) return 'Not done yet';
  const day = formatDateLabel(toLocalDateStr(lastDoneAt));
  return exercisesDone == null ? day : `${day} · ${exercisesDone} of ${exercises} exercises`;
}
