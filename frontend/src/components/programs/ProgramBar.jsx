// How far through a program somebody is, from programPlan.js#planOf.
export default function ProgramBar({ plan }) {
  return (
    <div className="program-bar" role="progressbar" aria-label="Workouts done" aria-valuemin={0} aria-valuemax={plan.total} aria-valuenow={plan.done}>
      <span style={{ width: `${plan.total ? (plan.done / plan.total) * 100 : 0}%` }} />
    </div>
  );
}
