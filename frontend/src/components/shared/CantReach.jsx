import HuddleMark from './HuddleMark';

// The whole page when Huddle can't be reached or can't go on: the mark standing still (Nate, 2026-12-31: no
// animation), what happened, and what to do. No hooks and nothing from the app around it, because
// CriticalErrorFallback shows it when that may be broken.
export default function CantReach({ title, body, children }) {
  return (
    <div className="cant-reach" role="alert">
      <HuddleMark size={104} />
      <h1 className="cant-reach-title">{title}</h1>
      <p className="cant-reach-body">{body}</p>
      <div className="cant-reach-actions">{children}</div>
    </div>
  );
}
