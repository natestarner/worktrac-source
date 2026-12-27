import TypeLine from './TypeLine';

// The dark brand cover at the top of a shared link's page (Duet loop 4; Duet loop 5, N12, option 3), a routine's
// and a program's: cream drawing tiles, what it is and who it is by, the name, and one plain facts line with its
// first fact in amber.
export default function SharedCover({ logo = null, drawings, tags, sharedBy, name, facts }) {
  const byHuddle = (sharedBy ?? '').trim().toLowerCase() === 'huddle';
  return (
    <div className="shared-cover">
      {logo}
      {drawings && (
        <div className="shared-cover-drawings" aria-hidden="true">
          {drawings}
        </div>
      )}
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
