import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { usePrograms } from '../../hooks/usePrograms';
import { useSomebodyElse } from '../../hooks/useSomebodyElse';
import { planOf } from '../../utils/programPlan';
import { startedText } from '../../utils/programWords';
import Button from '../shared/Button';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import StartFor from './StartFor';
import { useProgramActions } from './useProgramActions';

// What stands where Start would, for a program this person isn't doing: on its own page and on the page of a workout in
// it (`named`, where "it" would be the workout). Stopped partway they carry on; its own page offers its beginning too.
// `onStarted`: it is under way for this person.
export default function StartProgram({ program, personId, named = false, onStarted }) {
  const { people } = useAuth();
  const actions = useProgramActions(personId, program);
  const [asking, setAsking] = useState(false);
  const partway = program.mine && !planOf(program).finished;
  const ask = () => setAsking(true);
  const { active } = usePrograms(personId);
  const somebodyElse = useSomebodyElse(personId);
  // As the sheet that Start opens says it.
  const stops = partway && active && active.id !== program.id && !planOf(active).finished ? active.name : null;
  return (
    <>
      {stops && <p className="program-stops">This stops {stops}. It keeps {somebodyElse ? 'their' : 'your'} place.</p>}
      {partway ? (
        <OfflineDisabledWrap explain message="Starting a program needs a connection.">
          <Button variant="primary" style={{ flex: 1 }} onClick={async () => (await actions.start({ trainingDays: program.mine.trainingDays }, `You’re back in ${program.name}`)) && onStarted?.()}>
            {named ? 'Continue program' : 'Carry on'}
          </Button>
        </OfflineDisabledWrap>
      ) : (
        <OfflineDisabledWrap explain message="Starting a program needs a connection.">
          <Button variant="primary" style={{ flex: 1 }} onClick={ask}>
            {!program.mine ? 'Start program' : named ? 'Restart program' : 'Do it again'}
          </Button>
        </OfflineDisabledWrap>
      )}
      {partway && !named && (
        <OfflineDisabledWrap message="Starting a program needs a connection.">
          <Button style={{ flex: 1 }} onClick={ask}>Start again</Button>
        </OfflineDisabledWrap>
      )}
      {asking && (
        <StartFor
          program={program}
          onClose={() => setAsking(false)}
          onStart={async (request) => {
            if (!(await actions.start(request, startedText(program, request.personIds, personId, people)))) return;
            setAsking(false);
            if (request.personIds.includes(personId)) onStarted?.();
          }}
        />
      )}
    </>
  );
}
