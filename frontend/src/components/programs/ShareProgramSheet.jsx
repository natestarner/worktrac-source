import { useQueryClient } from '@tanstack/react-query';
import { shareProgram, stopSharingProgram } from '../../api/shared';
import { refreshProgramLists } from '../../hooks/usePrograms';
import { useSharedProgram } from '../../hooks/useSharedProgram';
import { count } from '../../utils/programWords';
import ShareLinkSheet, { SharePreview, WithVideos } from '../routines/ShareLinkSheet';
import { programFacts, programFromShared } from './sharedProgram';

// Share a program by link: a routine's own sheet (ShareLinkSheet).
// `withVideos`: whether an exercise in it has a how-to video of the household's own.
export default function ShareProgramSheet({ program, personId, withVideos, onClose }) {
  const queryClient = useQueryClient();
  return (
    <ShareLinkSheet
      name={program.name}
      thing="program"
      onShare={async () => {
        const link = await shareProgram(personId, program.id);
        refreshProgramLists(queryClient);
        return link;
      }}
      onStop={async () => {
        await stopSharingProgram(personId, program.id);
        refreshProgramLists(queryClient);
      }}
      onClose={onClose}
      preview={(code) => <ProgramPreview code={code} />}
      visibility={
        <WithVideos when={withVideos}>
          Anyone with the link sees this program, its routines, and their sets, reps and notes. Not your history or weights, or who is doing it.
        </WithVideos>
      }
    />
  );
}

// Read from the link itself, so what is listed is what goes: every routine in it, once each.
function ProgramPreview({ code }) {
  const { program: shared } = useSharedProgram(code);
  if (!shared) return null;
  const opened = programFromShared(shared);
  const facts = programFacts(opened);
  return (
    <SharePreview name={shared.name} sharedBy={shared.sharedBy}>
      <div className="share-preview-meta">{[facts.lead, ...facts.rest].join(' · ')}</div>
      {shared.note && <p className="share-preview-note">{shared.note}</p>}
      <ul className="share-preview-routines">
        {opened.routines.map((routine) => (
          <li key={routine.id}>
            <span>{routine.name}</span>
            <span className="share-preview-meta">{count(new Set(routine.exercises.map((s) => s.exerciseId)).size, 'exercise')}</span>
          </li>
        ))}
      </ul>
    </SharePreview>
  );
}
