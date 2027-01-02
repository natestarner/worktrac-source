# The Claude Duet build loop

Two agents and Nate. **Claude Duet** writes feature plans and tests the app as an end user (in
Edge, over the Tailscale URL). A **standing Claude Code session** ("Huddle") builds. Nate decides
anything the plan doesn't already settle. Duet's notes are a colleague's notes, not orders: the
builder pushes back wherever it knows the code better.

## Roles

- **Duet owns the user's side:** user experience, intuitiveness, a modern, high-quality look and
  feel, what others in the industry do, and what users need the app to do. It writes the plans and
  tests as an end user.
- **The builder owns the implementation:** the app's existing patterns and conventions, security,
  industry best practice, performance and scalability.
- **Healthy distrust, both ways.** The builder pushes back on any plan item that fights the
  codebase, security or performance; Duet pushes back on anything that hurts the user.
- **Nate decides** whatever the two don't settle, and says yes to every migration, every merge and
  anything headed to prod.

## Per feature

- **One at a time.** One worktree (`.claude/worktrees/<branch>`), one branch, one **draft** PR, one
  notes file `docs/duet-loop/<branch>.md` (template below). The notes file is the hand-off: a fresh
  session must be able to pick the feature up from it alone.
- **Critique before building.** Read the plan against past decisions (code comments record Nate's
  calls; `docs/incidents/`, `.claude/rules/`) and repo conventions. Ask questions first. Anything
  outside the plan is flagged, not built.
- **Hard limits.** No database migration without Nate's yes written in the plan. Never touch
  production (deploy repo's `production` branch, prod Azure, prod data).
- **Build, then check it compiles** (`bash scripts/test-backend.sh unit`, `cd frontend && npm run
  build`). **No new tests until a round passes Duet's testing**: behaviour still moving under
  test reports would make every test a rewrite. (Guards for security invariants, like the dev
  sign-in's profile gate, are the exception: they don't move with UX feedback.)
- **Seed what the plan lists** (extend `scripts/seed-local-account.mjs`; it must stay rerunnable)
  and **leave the stack running** (`/run-local`). Give Duet the Tailscale URL
  (`http://nate-alienware:<FRONTEND_PORT>`, fallback `http://100.118.31.23:<FRONTEND_PORT>`) and
  `/dev-login` on it.

## A round

For each finding in Duet's test report:

1. **Is it real?** Reproduce it. **Is it by design?** Check the plan, the rules files and the
   code comments that record a decision.
2. Fix the real ones. List the rejected ones **with the reason** (the decision or rule it hits).
3. Reply with what to retest, and record the round in the notes file.

A **clean round** is a report with no real finding left open.

**Stop and report** after 3 rounds without a clean pass, or when running low on usage.

**Report a round as soon as the required checks are green** (the compile checks above, and CI's
required jobs once a PR exists). Don't wait on the iOS simulator build unless the change touches
iOS or native code (`frontend/ios/`, `frontend/src/lib/native/`, Capacitor config or plugins).

## Waking Duet

Whenever the builder stops to wait on Duet (questions sent, a round ready, blocked), it also sends a
short note to the Claude Duet "huddle" project so Duet is woken: `resolve_project_session` for that
project, then `send_message` with one or two lines (what is waiting and where). The full message
still goes in the reply as usual. If the session has no such tools, it says so in its message, and
Nate relays. (From loop 2 on.)

## Shipping

After a clean round:

1. **Review the code.** Duet tests as a user and `main` needs no approvals, so this is the only code
   review there is. Run `/code-review` on every feature; `/resilience-review` too when writes,
   caching, connectivity or persisted state change; `/security-review` too when sign-in, billing,
   sharing links or the AI connector change. Fix what affects correctness or security, and record
   what you rejected and why in the notes file. If a fix changes what a user sees, Duet retests it.
2. Add tests to the repo's bar (`CLAUDE.md`: any new endpoint or user-facing feature needs
   coverage, including Playwright e2e; `.claude/rules/*-tests.md`). Each decision Nate made along the way
   gets a test that fails when it is undone, or a row in `docs/brand/standard.md`; list them in the PR.
3. Run the local e2e (`cd e2e && bash ../scripts/e2e.sh`) and get CI green on the PR.
   Note the commit the e2e passed on in the notes file: `/deploy-to-lower` uses that result if nothing
   changed since.
4. **Stop and ask Nate.** Nate runs `/deploy-to-lower`, which squash-merges the PR and watches the lower
   deploy to green. A yes in Duet's brief is not Nate's yes.

⚠️ **Merging to `main` is itself a lower deploy** -- `ci.yml`'s `promote-to-lower` runs on every
merge. So "merge, but don't deploy" does not exist.

## Local test accounts

`scripts/seed-local-account.mjs` (run by `/run-local`, rerunnable) creates them; `/dev-login` on the
frontend lists them with one-click sign-in. That page and its API exist only in local development:
the route is compiled into `vite dev` builds only, and `devlogin/*` is `@Profile("local")`, pinned
by `DevLoginProfileGateTest`. Lower and production are unchanged by it.

## Notes file template (`docs/duet-loop/<branch>.md`)

```markdown
# <Feature>

Branch: `<branch>` · PR: <link> · Worktree: `.claude/worktrees/<name>`
Merge approved by Nate: yes (<where>) | not yet
Migration approved by Nate: yes (<where>) | none needed

## Plan (as received)
<Duet's plan, or a link to it>

## Decisions and pushback
- <date> <question / pushback> -> <answer, who decided>

## Out of scope (flagged, not built)
- ...

## Seeded for testing
- ...

## Rounds
### Round 1 (<date>)
- Fixed: ...
- Rejected (why): ...
- Retest: ...

## Status
<where it stands, what's next>
```
