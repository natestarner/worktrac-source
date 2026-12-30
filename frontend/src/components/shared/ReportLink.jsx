import { useLocation, useNavigate } from 'react-router-dom';

const SUPPORT = 'support@huddle.fitness';

// "Report this video", under something somebody else shared: it opens Contact us with what is being reported
// filled in (ContactTab), which is a form of its own and leaves a half-written message where it was. Somebody
// signed out on a shared link has no Contact us, so there it is an email.
//
// `about`: the lines that say what it is, which is what a report is acted on by.
export default function ReportLink({ children, subject, about, signedIn = true }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const message = `${about.join('\n')}\n\nWhat’s wrong with it: `;
  if (!signedIn) {
    const query = `subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`;
    return (
      <a className="report-link pressable" href={`mailto:${SUPPORT}?${query}`}>
        {children}
      </a>
    );
  }
  return (
    <button
      type="button"
      className="report-link pressable"
      onClick={() => navigate('/app/contact', { state: { from: pathname, report: { subject, message } } })}
    >
      {children}
    </button>
  );
}
