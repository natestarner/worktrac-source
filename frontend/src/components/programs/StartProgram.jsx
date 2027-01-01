import { useState } from 'react';
import { planOf } from '../../utils/programPlan';
import Button from '../shared/Button';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import StartFor from './StartFor';
import { useProgramActions } from './useProgramActions';

// What stands where Start would, for a program this person isn't doing: on its own page and on the page of a workout in
// it (`named`, where "it" would be the workout). Stopped partway they carry on; its own page offers its beginning too.
export default function StartProgram({ program, personId, named = false }) {
  const actions = useProgramActions(personId, program);
  const [asking, setAsking] = useState(false);
  const partway = program.mine && !planOf(program).finished;
  const ask = () => setAsking(true);
  return (
    <>
      {partway ? (
        <OfflineDisabledWrap explain message="Starting a program needs a connection.">
          <Button variant="primary" style={{ flex: 1 }} onClick={() => actions.start({ trainingDays: program.mine.trainingDays })}>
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
            if (await actions.start(request)) setAsking(false);
          }}
        />
      )}
    </>
  );
}
