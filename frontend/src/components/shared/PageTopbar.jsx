// The top of an account page: Profile, App settings and each setting, Plan & billing, Help, Contact us. The same
// bar as the routine builder's: the way out on the left, the page's name in the middle. The names and the tabs are
// hidden there (utils/screenTitle.js#isAccountPage), since these pages are about the login and not about whoever is
// picked (Nate, 2026-12-30), so this stays in view while the page scrolls.
//
// The name is the page's <h1>, so AppShell leaves out its hidden one there (screenTitle.js#showsItsTitle). A
// setting's own page is an <h2> under that hidden heading: `as`.
export default function PageTopbar({ onBack, title, as: Title = 'h1' }) {
  return (
    <div className="page-topbar">
      <button type="button" className="page-topbar-back pressable" onClick={onBack}>
        &larr; Back
      </button>
      <Title className="page-topbar-title">{title}</Title>
    </div>
  );
}
