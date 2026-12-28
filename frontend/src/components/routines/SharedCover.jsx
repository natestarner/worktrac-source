import CoverPicture from '../covers/CoverPicture';
import TypeLine from './TypeLine';

// The dark brand cover at the top of a shared link's page (Duet loop 4; Duet loop 5, N12, option 3), a routine's
// and a program's: cream drawing tiles, what it is and who it is by, the name, and one plain facts line with its
// first fact in amber. Its creator's photo is across the top in place of the tiles, when it has one; beside the
// words on a wide screen, in the same shape, so it is always framed as it was in the editor.
export default function SharedCover({ logo = null, cover = null, drawings, tags, sharedBy, name, facts }) {
  const byHuddle = (sharedBy ?? '').trim().toLowerCase() === 'huddle';
  return (
    <div className="shared-cover">
      {logo}
      <CoverPicture
        cover={cover}
        className="shared-cover-photo"
        fallback={drawings && (
          <div className="shared-cover-drawings" aria-hidden="true">
            {drawings}
          </div>
        )}
      />
      <div className="shared-cover-head">
        <TypeLine className="type-line--cover" tags={tags} others={[byHuddle ? 'By Huddle' : sharedBy && `Shared by ${sharedBy}`]} />
        <h1 className="routine-page-title shared-cover-title">{name}</h1>
      </div>
      <p className="shared-cover-facts">
        <span className="shared-cover-lead">{facts.lead}</span>
        {facts.rest.map((fact) => `\u00a0· ${fact}`).join('')}{/* so a wrapped line never starts with the dot */}
      </p>
    </div>
  );
}
