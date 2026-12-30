// The name of an account-menu screen about people, right under its back link: Clients, Check-ins, Body weight,
// Family. The tabs have none, since the tab bar names them, and the pages about the login have theirs in their bar
// (PageTopbar.jsx).
//
// It is the page's <h1>, so AppShell leaves out its hidden one there (screenTitle.js#showsItsTitle).
export default function PageTitle({ children }) {
  return <h1 className="page-title">{children}</h1>;
}
