// The name of an account-menu screen, right under its back link: App settings, Profile, Plan & billing,
// Clients, Check-ins, Contact us. The tabs have none, since the tab bar names them.
//
// It is the page's <h1>, so AppShell leaves out its hidden one there (screenTitle.js#showsItsTitle). A
// page inside one of these (a setting's own) is an <h2> under that hidden heading: `as`.
export default function PageTitle({ as: Tag = 'h1', children }) {
  return <Tag className="page-title">{children}</Tag>;
}
