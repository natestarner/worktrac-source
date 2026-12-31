import HuddleMark from '../shared/HuddleMark';

// The small line above a routine's name, on its card, its page, a shared link and Explore: its tags, then who
// it is for or from (`others`). The first tag says what kind of workout it is and stands out; the rest are quiet.
//
// On a card (`fit`) it is one line and three things at most: the others keep their place, the tags take what is
// left (always one), and "+2" counts the ones not shown. A long tag of someone's own ends in "…". With two
// others beside the tag (Family and From Huddle), a small phone or large text moves the last to a second line
// rather than cutting the workout type short. Everywhere else it shows every tag and wraps.
//
// Whose it is has their picture before it: Huddle's mark today, the only creator with one (Nate, 2026-12-30).
const FROM_HUDDLE = 'From Huddle';

export default function TypeLine({ tags = [], others = [], fit = false, className = '' }) {
  const rest = others.filter(Boolean);
  if (tags.length === 0 && rest.length === 0) return null;
  const shown = fit ? tags.slice(0, Math.max(1, Math.min(2, 3 - rest.length))) : tags;
  const more = tags.length - shown.length;
  const oneLine = fit && rest.length < 2;
  const head = (
    <>
      {shown.map((tag, i) => (
        <span key={tag} className={i === 0 ? 'type-line-type' : 'type-line-tag'}>
          {tag}
        </span>
      ))}
      {more > 0 && (
        <span className="type-line-more">
          <span aria-hidden="true">+{more}</span>
          <span className="sr-only">and {more} more {more === 1 ? 'tag' : 'tags'}</span>
        </span>
      )}
    </>
  );
  return (
    <p className={['type-line', oneLine ? 'type-line--one' : 'type-line--wrap', className].filter(Boolean).join(' ')}>
      {fit && !oneLine && tags.length > 0 ? <span className="type-line-lead">{head}</span> : head}
      {rest.map((other) => (
        <span key={other} className="type-line-other">
          {other === FROM_HUDDLE && <HuddleMark size={16} className="type-line-mark" />}
          {other}
        </span>
      ))}
    </p>
  );
}
