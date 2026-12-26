# The AI connector: Claude, ChatGPT and Grok reading a household's training

Plus households can connect Claude, ChatGPT or Grok to Huddle and ask about their training. The AI app
talks to Huddle's MCP server at `https://api.huddle.fitness/mcp`, signed in through OAuth 2.1, and
reads through nine read-only tools: eight over the household's training and `get_help`, Huddle's
own help. Decided with Nate on 2026-12-01; the plan and its review are
the "Huddle AI Connector Plan" doc (decisions table at its top). Invariants a change must not break:
`.claude/rules/ai-connector.md`.

## What a person sees

1. In Claude (Settings → Connectors → Add custom connector), ChatGPT or Grok (grok.com →
   Connectors → New Connector → Custom), they add Huddle by its address. Once the Claude and ChatGPT
   directory listings are approved they find it there instead; Grok has no directory.
2. The AI app sends them to `app.huddle.fitness/connect`. Signed out, they sign in with the app's
   ordinary sign-in (password, Apple, Google) and come straight back (`lib/afterSignIn.js`).
3. The consent page names the app and the domain it will return to, and lists the people they can
   share, with only "you" ticked. They confirm "I'm 18 or older" (unticked to start, for every login and
   every app; `approve` refuses without it; nothing is stored, and connections made before 2.4 were
   never asked). **Allow** sends them back to the AI app with a one-time code.
4. App Settings → **Connected AI apps** lists their connections (whose training each reads, last
   used, requests today and this month) with **Disconnect**. The owner sees every connection in the
   household. Anyone included in somebody else's connection is told so there.
5. The login that pressed **Allow** gets an email: "Claude was connected to your Huddle login",
   naming whose training it can read, when (UTC), how to stop it, and, if it wasn't them, to reset
   their password (below).

## The decisions, and why

| Decision | Why |
|---|---|
| Inside the existing Spring Boot API, not a separate service | The tools are thin wrappers over services the app already uses with its own `AccountAccess`, so every guard (visibility, coach-only check-ins, the Free window) applies unchanged. One thing to deploy and monitor. |
| Named AI apps only (Claude and ChatGPT in v1, Grok added 2026-12-03) | Open registration needs a hand-written metadata fetcher (an SSRF surface) and a look-alike-app defence. Registration is open in form (the apps register dynamically) but refuses any callback that is not one of theirs or a loopback address (`AiClientRegistry`). Each named app is added by hand ("Adding an AI app", below), so the consent page can name it with certainty and needs no "unverified" label. Opening registration to ANY app would be the step that needs that label. |
| Our own small OAuth server, not Spring Authorization Server | Checked in its 7.2.0 source: its authorize endpoint needs an authenticated server session (Huddle has none and runs several replicas without sticky sessions), it rejects the `http://localhost` callbacks Claude Code uses, and its token store is unhashed. Bending it would have meant replacing its sign-in step, callback validation, storage and responses, plus adding Spring Session. What we wrote is four endpoints of plain, tested code; the cryptography is Nimbus (signing) and Spring Security's resource server (checking). |
| Sign-in and consent in the web app | Reuses the existing password / Apple / Google sign-in instead of building a second one on the API domain. The authorize request waits in the database, so no server session exists anywhere. |
| Stateless MCP (Spring AI 2.1, `protocol: STATELESS`) | No session id and nothing kept between calls, so any replica answers any call. |
| You share exactly the people you can log for | One rule, the app's own (`PersonService.mayWrite`): owner anyone, trusted login anyone but the owner, member only themselves. Asked on every call, so demoting a trusted login drops people at once. Pro shares only the trainer in v1 (`PlanFeature.AI_HOUSEHOLD_SHARING`, the one Plus feature Pro lacks). |
| Stats in Java over the existing whole-person load, not a new SQL builder | `query_training_stats` folds the same load `StatsService` uses (`StatsCostTest` guards its cost) with the same pounds and Epley maths, so numbers match the app and the AI never shapes a query. |
| Refusals are tool results, not HTTP errors | A 401 makes the AI app ask the person to sign in again over something signing in cannot fix (a lapsed plan, a busy minute). Wording carries no upgrade pitch: ChatGPT forbids selling inside ChatGPT. |
| A lapsed plan pauses, never ends | The connection stays; tools answer "This Huddle household's plan doesn't include AI connections." Resubscribing resumes it with no reconnect. |

## How it fits together

```
AI app ──POST /oauth/register──────────► AiOAuthController ─► AiClientRegistry (callbacks: Claude, ChatGPT, Grok, loopback)
AI app ──GET /oauth/authorize──────────► AiOAuthService.authorize ─► ai_authorization_requests (10 min)
       ◄─302 app.huddle.fitness/connect?request=KEY
Browser ─/connect─► ConnectPage ─POST /api/ai-connect/requests/{lookup,approve}─► AiConnectController
                                                         └► ai_connections + ai_connection_people, code (60 s)
       ◄─302 callback?code=…&state=…&iss=…
AI app ──POST /oauth/token (code + PKCE)─► access JWT (ES256, 1 h) + refresh token (rotating, 90 days idle)
AI app ──POST /mcp (Bearer)─► AiConnectSecurityConfig chain ─► AiCallerFilter (connection + AccountAccess, every call)
                            ─► Spring AI stateless server ─► HuddleMcpTools ─► AiToolGuard (switch, plan, limits) ─► services
```

| Piece | File |
|---|---|
| Settings, the switch | `aiconnect/AiConnectProperties` (`app.ai-connect.*`) |
| Tokens | `AiTokenSigner` (mint, JWKS, the /mcp decoder), `AiSecrets` (random values, SHA-256, PKCE) |
| OAuth | `AiOAuthController` (public endpoints), `AiOAuthService` (the rules), `AiClientRegistry` |
| Storage | `AiConnectStore` (plain SQL; V121-V126) |
| /mcp security | `AiConnectSecurityConfig` (its own filter chain + Origin check), `AiCallerFilter`, `AiConnectEntryPoint` |
| Tools | `HuddleMcpTools`, `AiStatsQuery`, `AiToolArgs`, `AiToolGuard`, `AiSharing` |
| Limits and counts | `ratelimit/AiConnectRateLimiter`, `AiUsageMeter` |
| Settings list, Disconnect | `AiConnectionsService`, `AiConnectController` |
| Clean-up | `AiConnectCleanup` (hourly, ShedLock) |
| Web app | `routes/ConnectPage.jsx`, `components/settings/AiConnectionsSection.jsx`, `api/aiConnect.js`, `lib/afterSignIn.js` |

## Security rules (each pinned by `AiConnectFlowTest`)

- PKCE S256 only; a code works once within 60 seconds; a code presented twice ends the connection.
- The callback must match a registered one exactly (loopback on any port) and is checked again at
  the token endpoint.
- Refresh tokens rotate on every use. A used one presented again is handled three ways:
  - **within 30 seconds** (`refresh-reuse-leeway`): two parallel refreshes, and the loser gets its own
    new pair;
  - **within an hour** (`lost-refresh-grace`) **and the token it was swapped for has never been
    used**: the client lost its new token, so it gets a fresh pair and the connection stays. Logged
    as `AI connection N kept: ...`;
  - **otherwise** the connection ends (`token_reuse`), as RFC 9700 4.14.2 describes: once the
    replacement has been used, two parties hold the chain and we cannot tell which is real.

  The middle case is a deliberate departure from the strict reading. Claude on lower (2026-12-02)
  refreshed at 11:36, never used the new token, and sent the previous one again at 11:42; the strict
  rule ended the connection, and the person found Settings saying "Not connected" with no idea why.
  Providers soften the same rule with a time window (Okta's rotation grace, up to 60 s; Auth0's reuse
  interval); a window long enough for this would also hand a stolen token that long whatever the
  real client was doing. Asking whether the replacement was used keeps theft detection whenever the
  real client has moved on, and the hour bounds the one case it gives up: a thief who uses a stolen
  token before the real client next refreshes. Count the `kept` lines before widening it.
- Every secret (request key, code, refresh token) is stored as a SHA-256 hash only.
- Access tokens are ES256 with a key of their own, `typ: at+jwt`, issuer and `/mcp` audience
  checked. App session tokens (HS256) cannot pass the /mcp chain and AI tokens cannot pass the app's
  filter.
- Every /mcp call re-reads the connection row and re-resolves `AccountAccess`, so Disconnect, a
  removed login and a password change (the token version no longer matches) take effect on the
  next call, on every replica.
- A desktop app (loopback callback) names itself, so its name always carries "(on this computer)"
  on the consent page and in Settings; it can never pass as Claude, ChatGPT or Grok.
- A refresh must carry the app's `client_id` (OAuth 2.1 4.3).
- **An approved connection emails the login that approved it** (`AiAppConnectedEvent` →
  `EmailService.sendAiAppConnected`, through the email outbox as `email.ai-app-connected`). A stolen
  session can approve a connection, and from then on an app outside the household reads the
  children's training with no sign anywhere but the Settings list; this email is how the login's
  holder finds out, the way Google and GitHub tell you a third-party app got in.
  - Published inside `approve`'s transaction after every check, so a denied, refused, expired or
    rolled-back request sends nothing (`aDeniedRefusedOrExpiredRequestEmailsNobody`, red when the
    email escapes the transaction). One email per approval, to the approver only: a member's
    connection is not mailed to the owner, who sees it in Settings.
  - Its remedy is a **password reset**, because that is the complete one: it bumps the login's
    token version, which signs out every device and ends every AI connection that login made
    (`aPasswordResetEndsTheConnectionsThatLoginMade`). Disconnecting in Settings alone would leave
    a stolen session free to connect again.
  - An app on the person's own computer names itself, so the heading and subject never use its
    name ("An app on your computer was connected…"); the body does, marked "(on this computer)".
  - Plain like the security notices: no device, no location, and no link but "Open Huddle".
    `AI_APP_CONNECTED_EMAIL_FAILED` is alertable. `EmailServiceAiAppConnectedTest` pins the words.
- A connection whose login leaves the household is refused on its next call, drops out of
  Settings at once, and is marked ended by the hourly clean-up.
- Free text (notes, names) goes back in labelled, length-capped fields; the server instructions tell
  the AI to treat it as data. All tools are read-only and closed-world.

## Usage limits

| Limit | Default | Env var | Where it holds |
|---|---|---|---|
| Calls per household per minute | 60 | `AI_CONNECT_CALLS_PER_MINUTE` | Per replica (protects CPU) |
| Calls per household per day | 300 (about twice a heavy household; set 2026-12-01) | `AI_CONNECT_CALLS_PER_DAY` | All replicas (database totals) |
| Calls running at once, per replica | 3 | `AI_CONNECT_CONCURRENT_CALLS` | Per replica; replicas x this stays well under Basic's ~30 |
| Rows per stats call / workouts per history page / people / exercises | 500 / 25 / 10 / 20 | — | Per call |
| Database time per call | 10 s (transaction timeout, passed to every statement) | — | Per call |
| History range per call | one year | — | Per call |
| Registrations per IP per hour | 30 | — | Per replica |
| Sign-in requests (`/oauth/authorize`) per IP per hour, and per app (`client_id`) per hour | 30 and 30 (2026-12-02) | — | Per replica |

`/oauth/register` and `/oauth/authorize` are the two endpoints that write a row with nobody signed
in, so both are capped; a refused sign-in request gets Huddle's own "Too many tries" page (429),
never a redirect to the unchecked callback. `/oauth/token` and `/oauth/revoke` are deliberately
not limited per IP: their callers are Anthropic's and OpenAI's servers, so one address stands for
every household using that app, and neither writes anything for a code or token it doesn't know.
The local profile raises both sign-in caps (like the other rate limits); `AiConnectFlowTest` sets
the per-app one back down to prove it.

Counts are kept in memory and added to `ai_usage_daily` once a minute and on shutdown
(`AiUsageMeter`), so a tool call costs no database write. Each call logs one
`ai-tool tool=… connection=… outcome=… ms=…` line; never the question or the data.

## Running it

- **The switch:** `AI_CONNECT_ENABLED=true` **and** `AI_CONNECT_SIGNING_KEY` set. Either missing and
  everything is off: discovery answers 404, the consent page is never reached, Settings hides the
  section. Switching off keeps connections (refresh still works); tools answer that AI connections
  are paused.
- **The signing key** is a private P-256 JWK, the same on every replica, from a Container App
  secret, and each environment has its own. Generate it straight into the deploy repo's GitHub
  secret, so it never touches disk or a screen (PowerShell or bash):

  ```
  node scripts/generate-ai-signing-key.mjs lower | gh secret set AI_CONNECT_SIGNING_KEY_LOWER -R natestarner/worktrac-deploy
  ```

  `infra/<env>.bicepparam` reads it as `AI_CONNECT_SIGNING_KEY` (`readEnvironmentVariable`), so the
  secret must exist BEFORE the settings that read it are merged, or that environment's deploy fails.
  Never generate one at startup outside local dev and tests (`dev-generate-key`): a key per replica
  makes tokens fail on every replica that did not mint them. Rotating it is safe: every access token
  signed with the old key gets one 401, the AI app refreshes (refresh tokens are not signed), and
  the new token carries the new key. Only one key is published at a time.
- **Per environment:** `AI_CONNECT_PUBLIC_BASE_URL` (the API origin) and `AI_CONNECT_APP_BASE_URL`
  (the web app's). Every published URL is built from these, never from the request's Host.
- **The callbacks:** `app.ai-connect.allowed-redirect-uris` carries Claude's published callback,
  two for ChatGPT and Grok's web one (`https://grok.com/connectors-oauth-exchange-code/`, trailing
  slash and all). Neither deploy environment overrides the list, so the code's defaults apply to
  both. Confirm a callback in the app's own docs before changing it; adjust with an env var
  override if one moves.
- **Lower scales to zero** and takes ~35 seconds to start, while Claude allows 10 seconds for
  discovery and token calls. Wake lower before connecting to it.

## Adding an AI app

Grok was the first app added after v1 (2026-12-03). Another (Gemini, Le Chat, ...) is the same
steps, and never "accept any https callback":

1. **Its exact callback, from its own docs.** Grok's is in X's developer docs
   (docs.x.com/tools/mcp, "Grok (web)"): `https://grok.com/connectors-oauth-exchange-code/`. Add it
   to `allowed-redirect-uris` and its web origin to `allowed-origins` (`AiConnectProperties`). An app
   that only publishes a callback per user or per session can't be added this way.
2. **A `Kind`** in `AiClientRegistry` (wire value and display name) and a host rule in `kindOf`,
   which names the app from the callback the REQUEST uses. The email's subject and the consent
   page's heading come from it.
3. **A mark** in `AiAppLogo.jsx`, from its maker's own files and unaltered. Grok's is the two
   `mark` paths of the logo grok.com serves in its header, in one colour like OpenAI's. Its maker's
   brand page (SpaceX Super Intelligence) offers only the company's SpaceX marks for download; Nate
   chose to use Grok's own mark anyway (2026-12-03).
4. **A row in Settings** (`AiConnectionsSection`'s `APPS`, its first step and its plan note), the
   handbook's `#ai` section (then regenerate `huddle-help.json`), `marketing/ai.html`, the plan
   tables (`planCopy.js`, `index.html`, `pricing.html`), `family-safety.html`, and the privacy
   policy's AI section with the maker's privacy-policy link.
5. **Tests:** `AiConnectFlowTest` registers the exact callback and refuses near misses (no trailing
   slash, another path, a subdomain, http), and the email and Settings tests name it.

Mobile apps are a separate question: Grok's iOS and Android callbacks aren't published, so Grok is
ADDED on grok.com in a browser. Once added, the connector works in Grok's iPhone app too (Nate,
2026-12-03, on lower).

## Trying it locally

`bash scripts/up.sh` turns the connector on with a made-up key and points it at this worktree's
ports. Then either:

- `claude mcp add --transport http huddle http://localhost:<BACKEND_PORT>/mcp` in Claude Code, and
  run `/mcp` to sign in; or
- the MCP Inspector (`npx @modelcontextprotocol/inspector`), Streamable HTTP, same URL.

Both use loopback callbacks, which v1 allows.

## get_help: the AI reads Huddle's own help

`get_help` answers from the handbook (`HelpTab.jsx`), the family safety page and the privacy policy,
so an AI explaining est. 1RM, PRs, volume, offline logging or what Huddle shares says exactly what
the app says. Called with nothing it lists the sections; with `search` it returns the lines that
mention the words (best three sections); with `section` one section's full text, capped at 12,000
characters. It reads memory only, so it takes no database slot (`AiToolGuard`'s `readsDatabase`).

- **The text is generated, never written.** `frontend/src/components/help/helpExport.test.jsx`
  renders the real handbook (the web build, Apple and Google on), splits the two marketing pages at
  their headings, and compares the result with `backend/src/main/resources/help/huddle-help.json`.
  A handbook or policy edit fails `frontend-ci` until the file is regenerated:
  `cd frontend && UPDATE_HELP_EXPORT=1 npx vitest run src/components/help/helpExport.test.jsx`.
- About 75 KB in 42 sections; loaded once per replica at startup (`AiHelpLibrary`).

## Changing tools

Tool names and their inputs are a public contract once the directories list them: renaming one
breaks people's saved chats and may need a new review. Add tools or optional inputs; never rename or
remove one. Keep every tool read-only until write-back (`create_routine`) ships behind its own
scope.

A description describes the tool: what it returns and what its inputs filter. It never tells the
model to start with it, use it before something, or use another tool instead. Anthropic's directory
review treats those as prompt injection, and three of the first descriptions did it ("Start here.",
"For trends over time use query_training_stats.", "Use it before explaining…"). The order the model
should call things in is the server's `instructions` (`spring.ai.mcp.server.instructions`), the part
of MCP meant for it. Description wording isn't part of the frozen contract (names and inputs are);
`HuddleMcpToolDescriptionsTest` holds the line.

## Later

- `create_routine` behind a `huddle.routines.write` scope, with a "Made with AI" label.
- Open registration (metadata documents, then dynamic registration) for any AI app, with an
  "unverified" label on the consent page. Until then, apps are added one at a time ("Adding an AI
  app").
- A person with their own login granting a named household member's AI app access to them.
- Pro clients, once a client can consent for themselves.
