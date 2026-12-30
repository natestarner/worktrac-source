import { updateRoutine } from '../../api/routines';
import { draftFromRoutine, routineRequest, setDraftFamily } from './routineDraft';

// Puts a routine on everyone's list, or takes it off again: the builder's Family switch, saved without opening the
// builder. For one just added (ShareAfterAdding) and one started for two or more people (SharedRoutinePage's Start).
// Answers with the routine as saved.
export function shareWithEveryone(personId, routine, { family = true, defaultUnit, exerciseOf }) {
  return updateRoutine(personId, routine.id, routineRequest(setDraftFamily(draftFromRoutine(routine), family), defaultUnit, exerciseOf));
}
