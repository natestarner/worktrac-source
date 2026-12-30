import Card from '../shared/Card';
import SectionLabel from '../shared/SectionLabel';
import TypeLine from '../routines/TypeLine';
import { planOf } from '../../utils/programPlan';
import { count, doneText, lengthText, placeText, programWho } from '../../utils/programWords';
import ProgramBar from './ProgramBar';
import { useOpenProgram } from './programRoutes';

// Programs on the Routines tab, above the routines: one card each, where they are in it and what's next. The one
// being done comes first, then the rest as the server sends them (newest first).
export default function ProgramsSection({ programs, active }) {
  const open = useOpenProgram('routines');
  const rows = active ? [active, ...programs.filter((p) => p !== active)] : programs;
  return (
    <section className="programs-section" aria-label="Programs">
      <SectionLabel>Programs</SectionLabel>
      {rows.map((program) => (
        <ProgramCard key={program.id} program={program} doing={program === active} onOpen={() => open(program.id)} />
      ))}
    </section>
  );
}

function ProgramCard({ program, doing, onOpen }) {
  const plan = planOf(program);
  const place = plan.current && `Week ${plan.current.number} of ${plan.weeks.length}`;
  return (
    <Card className="routine-card program-card">
      <TypeLine tags={[doing && place ? place : count(plan.weeks.length, 'week')]} others={[programWho(program)]} />
      <h3 className="routine-card-name">
        <button type="button" className="routine-card-open" onClick={onOpen}>{program.name}</button>
      </h3>
      {program.mine && <ProgramBar plan={plan} />}
      <div className="routine-card-foot">
        <div className="routine-card-foot-text">
          <div className="routine-card-facts">{program.mine ? doneText(plan) : lengthText(program)}</div>
          <div className="routine-card-last">{placeText(program, plan, doing)}</div>
        </div>
        {/* Named for where it goes, and quiet: Start is on the program's page and on Log (Nate, 2026-12-30). */}
        <button type="button" className="routine-card-start routine-card-start--quiet program-card-see pressable" onClick={onOpen} aria-label={`See program: ${program.name}`}>
          See program
        </button>
      </div>
    </Card>
  );
}
