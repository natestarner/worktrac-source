# Local development: isolated per-worktree stacks

## The model

This project's workflow puts each logical change in its own git worktree under
`.claude/worktrees/<branch>/` (see `CLAUDE.md` → "Development Workflow"). Multiple worktrees —
and therefore multiple Claude sessions or developers — commonly work at the same time. Local
dev is designed so each worktree gets its **own fully isolated stack** with zero collision:

- **One shared SQL Server container, one database per worktree.** All worktrees share a
  single `worktrac-sqlserver` container (host port 1434) — that's deliberate: running a
  separate SQL Server *container* per worktree is exactly what exhausted the host's async-I/O
  budget and crashed every instance when backend test parallelism was first attempted (see
  `backend/src/test/resources/junit-platform.properties`'s history). Isolation instead comes
  from each worktree using its own **database** (`worktrac_<slug>`) on that one shared server.
  The primary `main` worktree keeps the original database name `worktrac`.
- **Backend + frontend run on the host, on ports derived per worktree.** Not containerized —
  native Spring Boot / Vite processes give the best hot-reload experience on Windows and avoid
  the file-watching lag that Docker bind-mounts have over WSL2. The primary `main` worktree
  keeps the historical ports (backend `:8080`, frontend `:3000`); every other worktree is
  assigned the next free ports starting from `8081`/`3001` the first time it starts its stack,
  and reuses the same ports on every later run (persisted in a gitignored `.env.worktree` in
  that worktree's own directory).

## One-command interface

Everything is driven through `scripts/*.sh` (portable `bash`, work the same in Git Bash or
WSL), fronted by two Claude Code skills:

| Action | Skill | Underlying script |
|---|---|---|
| Start this worktree's stack | `/run-local` | `bash scripts/up.sh` |
| Stop this worktree's stack | `/stop-local` | `bash scripts/down.sh` |
| Check what's running | — | `bash scripts/status.sh` |
| Sanity-check the environment | — | `bash scripts/doctor.sh` |
| Reset just this worktree's database | — | `bash scripts/db-reset.sh` |

All of these are worktree-scoped automatically: run any of them from within a given worktree
and they only ever touch that worktree's own ports, processes, and database — never another
worktree's.

## How it works

1. `scripts/worktree-env.sh` (sourced by every other script) figures out which worktree you're
   in from the current git branch, and either loads or allocates `BACKEND_PORT`,
   `FRONTEND_PORT`, and `DB_NAME`, then exports the environment variables the app already reads
   for these (`SPRING_DATASOURCE_URL`, `SERVER_PORT`, `CORS_ALLOWED_ORIGINS`,
   `APP_EMAIL_APP_URL`, and the frontend's `FRONTEND_PORT`/`VITE_BACKEND_ORIGIN`).
2. `scripts/db.sh` ensures the shared `worktrac-sqlserver` container is running (starting the
   existing one, or — on a brand-new machine with no such container yet — creating it from
   `compose.yaml`), then creates this worktree's database if it doesn't already exist. Flyway
   migrates it on the backend's next boot, same as it always has.
3. `scripts/up.sh` stops anything already bound to this worktree's own ports (safe to re-run),
   then starts the backend (`mvn spring-boot:run -Dspring-boot.run.profiles=local`) and
   frontend (`npm run dev`) with the derived env vars, logging to `.dev-logs/` **inside this
   worktree** (not the old shared `/c/tmp` location, which is exactly what caused sibling
   sessions to overwrite each other's logs before).

## Opening it from your phone (Tailscale)

Since 2026-12-04 every worktree's stack can be opened from a phone on the same tailnet, at
**`http://nate-alienware:<FRONTEND_PORT>`** (fallback **`http://100.118.31.23:<FRONTEND_PORT>`**).
`up.sh`, `status.sh` and `doctor.sh` print both. The names come from `worktree-env.sh`
(`DEV_TAILSCALE_HOST`, `DEV_TAILSCALE_IP`); set them in the environment to use another machine.

Why one port is enough, and what had to change for it:

- **The dev server listens on every interface** (`vite.config.js`: `server.host: true`, the same
  as `vite --host`), and `server.allowedHosts` lists the Tailscale name (and `.ts.net`, the full
  MagicDNS name). Vite refuses any other `Host` header; IP addresses always pass. This also opens
  the dev server to the LAN, and to any other network the laptop joins; Windows Firewall's rule for
  `node` is what decides who actually reaches it.
- **The app never calls the backend directly.** Local `public/config.json` has `apiUrl: ""`, so
  every call is relative (`/api/...`) and goes through Vite's proxy to `localhost:<BACKEND_PORT>`.
  The backend stays bound to the laptop; the phone never needs its port.
- **CORS lists every origin the app is opened from.** The proxy rewrites `Host` but passes the
  browser's `Origin` through, and a write (POST/PUT/DELETE; a GET carries no `Origin`) from an
  origin not in `CORS_ALLOWED_ORIGINS` is a bare 403. `worktree-env.sh` lists localhost, the
  Tailscale name and the Tailscale IP, each on this worktree's frontend port.
- **No cookies are involved.** Sign-in is a Bearer token kept in the page's `localStorage`, so it
  belongs to the origin: signing in at `localhost:<port>` does not sign you in at
  `nate-alienware:<port>`, and the reverse. Use one of them.
- **Links the backend builds point at the phone URL**: the "open the app" link in emails
  (`APP_EMAIL_APP_URL`) and Stripe's return after checkout (`STRIPE_RETURN_URL`). The AI connector's
  addresses stay on localhost: an AI app's servers can't reach a tailnet anyway.
- **Plain http, so not a "secure context".** The browser withholds a few APIs off localhost:
  `crypto.randomUUID` (the app falls back, `utils/id.js`), the clipboard (Paste code and Copy hide
  themselves), and service workers (`vite dev` registers none anyway). Apple and Google sign-in
  need their real registered hosts, so use email and password on the phone.
- **e2e stays on localhost** (`e2e.sh` sets `E2E_BASE_URL=http://localhost:<FRONTEND_PORT>`).
  Nothing in the suite depends on Tailscale being up.

## Running tests

- `mvn verify` (backend) and `npm test` (frontend) don't need the dev stack running — see
  `backend/src/test/java/.../support/AbstractIntegrationTest.java` for how backend integration
  tests get their own isolated database via Testcontainers, independent of your local stack.
- `bash scripts/e2e.sh` runs Playwright e2e against **this worktree's own** running stack
  (`E2E_BASE_URL=http://localhost:<FRONTEND_PORT>`) — see the e2e section of
  `.claude/skills/deploy-to-lower/local-e2e.md` for the full flow.

## One-time host setup (optional, for backend test parallelism)

Once backend test class parallelism is re-enabled (see `junit-platform.properties`), running
several Testcontainers-backed JVM forks at once benefits from more `fs.aio-max-nr` headroom in
the Docker Desktop WSL2 VM. This is optional — the single shared local dev database above
doesn't need it, only concurrent backend test runs do:

```bash
wsl.exe -d docker-desktop -- sh -c 'echo "fs.aio-max-nr = 1048576" >> /etc/sysctl.conf && sysctl -p'
```

`bash scripts/doctor.sh` reports the current value and warns if it looks low.

## Troubleshooting

- **"Port already in use" / stack came up on the wrong port:** run `bash scripts/status.sh` to
  see what's actually listening on this worktree's expected ports, then `bash scripts/down.sh`
  before retrying.
- **Lost track of which ports a worktree uses:** check `.env.worktree` in that worktree's own
  directory, or just run `bash scripts/status.sh` from inside it.
- **Need a clean database for this worktree:** `bash scripts/db-reset.sh` — drops and
  recreates only this worktree's database; Flyway rebuilds it from the migrations on the
  backend's next start.
- **Concurrent sessions stepping on each other:** see `CLAUDE.md` → "Concurrent Sessions" — with
  this isolation model in place, port/database collisions between worktrees should no longer
  happen; if they do, check `.env.worktree` in each worktree for a genuine slug collision
  (very unlikely — slugs are derived from branch names, and one worktree = one branch).
