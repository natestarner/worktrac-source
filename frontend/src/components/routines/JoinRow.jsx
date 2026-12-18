import { useNavigate } from 'react-router-dom';
import ReadOnlyWrap from '../shared/ReadOnlyWrap';
import Button from '../shared/Button';
import { followPath } from '../timed/playRoutes';

// "Dad is doing this now · Join": the same follow page an invitation opens, as the person on screen.
// On the Routines tab it sits on the routine's own row; elsewhere (the Log page) `routineName` names it.
export default function JoinRow({ group, personId, routineName = null }) {
  const navigate = useNavigate();
  const who = group.starterName ?? 'Someone';
  return (
    <div className="routine-join">
      <span className="routine-join__text">{routineName ? `${who} is doing ${routineName} now` : `${who} is doing this now`}</span>
      <ReadOnlyWrap personId={personId}>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => navigate(followPath(group.groupKey, personId))}
          aria-label={`Join ${who} on their phone`}
        >
          Join
        </Button>
      </ReadOnlyWrap>
    </div>
  );
}
