---
paths:
  - "frontend/src/App.*"
  - "frontend/src/App*.test.jsx"
  - "frontend/src/main.jsx"
  - "frontend/src/context/A*"
  - "frontend/src/**/AppShell*"
  - "frontend/src/**/ProtectedRoute*"
  - "frontend/src/**/*ErrorBoundary*"
  - "frontend/src/**/CriticalErrorFallback*"
  - "frontend/src/**/NoActivePersonScreen*"
  - "frontend/src/lib/*Failure*"
  - "frontend/src/lib/lastClientError*"
  - "frontend/public/boot-watchdog.js"
---

# Frontend boot, sign-in state and error boundaries

Full story and tests: `docs/architecture/frontend-reference.md`, "State that must survive a
teardown", "`lastTab`…", "Three error boundaries" and "Boot chrome".

## Sign-in state

- **`hydrated` means "the slice for THIS account and LOGIN is in state"**, in `AppStateContext` and
  `ProtectedRoute`. A plain boolean lets one frame through early, onto another person's state or a
  blank screen.
- **With nothing persisted, `AppShell` opens on the VIEWER's person** (`selfPersonId`), then the
  primary. A null `selfPersonId` falls through to the primary, never to nobody. This is every
  member's first sign-in.
- Background `apiMe()` answers are dropped if the token changed meanwhile
  (`docs/incidents/2026-07-31-stale-me-clobbers-freshlogin.md`).
- `/me` is re-asked on reconnect and when the app returns after `IDENTITY_STALE_AFTER_MS`
  (`reconcileIdentity`).
- **`/me` renews the session**: callers adopt `renewedToken` through `takeRenewal`, AFTER their own
  token check, never inside `apiMe()`, and never into the snapshot or state.

## Three error boundaries

| Boundary | Wraps | Catches |
|---|---|---|
| **Boot** (`App.jsx`, outermost) | the providers and everything under them | a throw while restoring persisted state |
| Route (`App.jsx`, inside the providers) | `<Routes>` | a throw outside any tab |
| Tab (`AppShell.jsx`, `resetKey={pathname}`) | the tab panel | a throw in one tab, keeping navigation |

- **Don't move the boot boundary inside the providers, or merge it with the route boundary.** It has
  no `resetKey`.
- **It must not depend on what it protects**: no hooks or context in `ErrorBoundary` or
  `CriticalErrorFallback`.
- Boot and route use `CriticalErrorFallback`, whose main action is a real `<a href="/login">`: signing
  in resets the cache, "Try again" doesn't. The tab boundary keeps the plain default.
- `componentDidCatch` stashes the error (`lib/lastClientError.js`) so Contact Us can offer it. Nothing
  is sent on its own.

## An empty `#root` is a failure

The watchdog shows "Huddle couldn't load" after 7 seconds empty.

- **Never `return null` on a routed path** when nothing else is on screen.
- `NoActivePersonScreen` shows the skeleton while `people.length > 0`, else a card with an action.
- A blank frame can persist itself: `RECONCILE_PEOPLE` nulls `activePersonId` on an empty list
  (`docs/incidents/2026-09-02-cold-backend-login-strands-the-device.md`).

**`boot-watchdog.js`** is a plain script outside the bundle. Its diagnostics (`painted`, `marks`) run
in their own `try/catch` and can never prevent the fallback. Breadcrumbs are optional calls
(`window.__huddleBootMark?.()`), never imports.

## Boot chrome

`AppShellSkeleton`'s header is unmounted when `AppShell` arrives, so **any control in the skeleton is
inert** (`<Header booting/>`) unless it survives the swap
(`docs/incidents/2026-08-13-e2e-parallel-flakiness.md`).
