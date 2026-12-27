import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { onlineManager } from '@tanstack/react-query';
import {
  confirmEmail as apiConfirmEmail,
  login as apiLogin,
  me as apiMe,
  register as apiRegister,
  requestPasswordReset as apiRequestPasswordReset,
  resendCode as apiResendCode,
  resendResetCode as apiResendResetCode,
  resetPassword as apiResetPassword,
  startSession as apiStartSession,
} from '../api/auth';
import { changePassword as apiChangePassword } from '../api/password';
import { confirmEmailChange as apiConfirmEmailChange } from '../api/emailChange';
import { acceptInvite as apiAcceptInvite, previewInvite as apiPreviewInvite } from '../api/logins';
import {
  disconnectSignInMethod as apiDisconnectSignInMethod,
  setInitialPassword as apiSetInitialPassword,
  signInWithIdToken as apiSignInWithIdToken,
} from '../api/socialSignIn';
import { getAuthToken, isOfflineError, setAuthToken, setUnauthorizedHandler } from '../api/client';
import { clearProgramReminders, clearVoiceRoutines, clearWatch, clearWidgets, forgetPushRegistration } from '../lib/native';
import { queryClient, resetQueryCache, clearOutboxMutations, flushOutbox } from '../lib/queryClient';
import { awaitNextLoginsOutbox, clearOutbox, getOutboxScope, restoreOutbox, setOutboxScope } from '../lib/outboxPersistence';
import { showQueuedChanges } from '../lib/offlineSetEdits';
import { clearAuthSnapshot, loadAuthSnapshot, saveAuthSnapshot } from '../lib/authSnapshot';
import { requestPersistentStorage } from '../lib/durableStorage';
import { markOnboardingPending } from '../lib/onboardingPending';

const AuthContext = createContext(null);

// `membership` is what this login may do in this household -- see useAccountAccess. It flows in
// with the rest of /me's response (state spreads ...data), so it needs no plumbing of its own; the
// null defaults here just mean a consumer never reads `undefined` on a signed-out render.
//
// `people` is the VISIBLE people, filtered server-side by PersonService.list. There is deliberately
// no client-side visibility filter to go with it: one filter, on the server, is what makes it
// impossible for a screen to forget.
const EMPTY = { status: 'loading', user: null, account: null, membership: null, people: [], offline: false, bootStalled: false };
const SIGNED_OUT = { status: 'unauthenticated', user: null, account: null, membership: null, people: [], offline: false, bootStalled: false };

// Backoff for retrying /me at boot when the server/DB is unreachable and there's no snapshot to
// fall back to (see the boot effect below) -- capped, doubling delay, same shape as the durable
// outbox's own retryDelay (queryClient.js).
export const RECONNECT_RETRY_BASE_MS = 2000;
export const RECONNECT_RETRY_MAX_MS = 30000;

// How many consecutive unreachable-server /me attempts the boot may make before it stops showing
// a bare skeleton and says something. This bounds the VISIBILITY of the wait, not the retry: the
// retry keeps going for as long as the app is open, so a backend that eventually answers still
// heals the screen on its own with no interaction.
//
// It exists because "token present, no snapshot, server unreachable" used to be a terminal state
// with no exit. ProtectedRoute renders AppShellSkeleton for `status === 'loading'`, this branch
// never leaves `loading`, and a reload lands in exactly the same state -- so the person sat on a
// fake loading screen indefinitely and only clearing site data recovered it (measured: 81s and
// still going). That is precisely the "spinner over a request that will never succeed" outcome
// .claude/rules/resilience.md forbids.
//
// Three attempts, not one: a lower cold start is ~35s end to end and api/client.js aborts at 15s,
// so attempts 1-2 failing is the ORDINARY scale-to-zero path, not a fault. Stalling earlier would
// fire on every cold boot; this fires only once the wait is genuinely unexplained.
export const BOOT_STALL_AFTER_ATTEMPTS = 3;

// How old a confirmed identity may be before coming back to the app re-asks /me (see
// reconcileIdentity). Long enough that glancing at another app mid-set costs nothing -- /me is the
// hottest endpoint the server has -- and short enough that anything changed elsewhere is on screen
// by the next time someone actually picks the phone up.
export const IDENTITY_STALE_AFTER_MS = 5 * 60 * 1000;

// Records which account currently owns whatever's sitting in the live outbox. If a DIFFERENT
// account is becoming active than the one the outbox pointer says owns it (a shared device: A's
// session expired and B logs in before A returns), evict the in-memory outbox mutations so they
// can never be replayed under B's session/token -- A's own persisted copy (keyed by A's account id,
// see outboxPersistence.js) is untouched and waits for A to log back in. The common case (the SAME
// account re-authenticating after a 401, with no page reload in between) is a no-op here: the
// queued writes never left the mutation cache, so there's nothing to adopt.
//
// Order matters: the pointer is flipped to the NEW account BEFORE evicting the old mutations.
// Evicting fires the outbox's mutation-cache subscription (attachOutboxPersistence), which
// immediately re-persists "now empty" -- if the pointer still said the OLD account at that moment,
// that persist would delete the old account's own still-valid IndexedDB copy. Flipping first makes
// that persist a harmless no-op against the NEW account's (legitimately empty) key instead.
// Returns whether an actual switch happened, so the caller knows whether it's worth also calling
// restoreOutbox for the newly-adopted account's own persisted writes.
//
// ⚠️ SCOPED BY (account, LOGIN), not by account alone. Two members of the SAME household can now
// sign in on one device, and under an account-only comparison this saw no change between them --
// so it did not evict, and member B inherited member A's queued writes. B's token would then
// replay them onto A's data, where the person guards refuse them: A's work, stuck as dead writes
// in B's outbox, gone from A's screen.
function adoptOutboxScope(accountId, userId) {
  const prior = getOutboxScope();
  const switched =
    Boolean(prior?.accountId)
    && accountId != null
    && (String(prior.accountId) !== String(accountId)
      // A null prior userId is a pre-member-logins device on its first authenticated load after the
      // upgrade. That is NOT a switch -- it is the same login gaining an id -- and treating it as
      // one would evict the writes the migration exists to preserve.
      || (prior.userId != null && userId != null && String(prior.userId) !== String(userId)));
  setOutboxScope({ accountId, userId });
  if (switched) {
    // They leave one at a time, and the pointer already names the new login: with two or more waiting, the
    // ones not gone yet were saved over the new login's own queue.
    awaitNextLoginsOutbox();
    clearOutboxMutations();
  }
  return switched;
}

// After adoptOutboxScope, always: also on a switch found while opening, where the new login's queue was
// never read and their next write was saved over it.
async function bringBackOutbox(switched) {
  if (switched) {
    await restoreOutbox(queryClient);
    showQueuedChanges(queryClient);
  }
  flushOutbox();
}

// Turns a freshly-issued token into a verified identity, or leaves the device exactly as it was.
// The single choke point for both credential paths (login and confirmEmail), because both used to
// get this ordering wrong in the same way.
//
// The old order was: resetQueryCache() -> clearAuthSnapshot() -> setAuthToken(token) -> await
// apiMe(). Every teardown ran BEFORE the app had anything to put back, and the token was persisted
// before /me had confirmed a single thing. That is fine right up until /me doesn't answer -- and
// against a scale-to-zero backend it routinely doesn't: lower runs min-replicas=0, a measured cold
// start is ~35s, and api/client.js aborts at 15s, so the first /me after a scale-to-zero reliably
// loses that race even though the credentials were accepted.
//
// What that left on the device was the worst possible combination: a VALID token, NO auth snapshot
// and NO persisted query cache. The boot effect above reads exactly that state as "keep retrying
// /me forever" (it can't tell a stranded token from a live session whose server is briefly down),
// so every later reload sat on the boot skeleton with nothing cached to render and no way out.
// Only clearing site data recovered it. See
// docs/incidents/2026-09-02-cold-backend-login-strands-the-device.md.
//
// So: acquire first, tear down second. Nothing the device is currently relying on is discarded
// until `data` is in hand, and a failed attempt restores the token it found. The window in which
// the app holds a token it hasn't verified is now bounded by this function rather than by whether
// the network cooperates.
// /me hands back a fresh 30-day session token once the one it was asked with is a day old (the
// server's renewal, AuthService#renewalFor), so someone who keeps using the app is never signed out
// at day 30. Adopted ONLY by a caller that has already checked the answer still belongs to the
// current token -- swapping inside apiMe() would trip those very checks and drop the answer. The
// token is stripped from what's returned: the auth snapshot and state hold no token, by design.
function takeRenewal(data, tokenAtCall) {
  if (!data || typeof data !== 'object') return data;
  const { renewedToken, ...rest } = data;
  if (renewedToken && tokenAtCall && getAuthToken() === tokenAtCall) setAuthToken(renewedToken);
  return rest;
}

async function verifyNewSession(token) {
  const priorToken = getAuthToken();
  setAuthToken(token);
  let data;
  try {
    data = takeRenewal(await apiMe(), token);
  } catch (error) {
    // A definitive 4xx means api/client.js has already cleared the token and run the unauthorized
    // handler -- putting it back would resurrect a session the server just rejected. Everything
    // else (abort, timeout, 5xx, cold start) is "couldn't reach the server", which says nothing
    // about this token, so undo our own write and let the caller surface the failure.
    if (isOfflineError(error)) setAuthToken(priorToken);
    throw error;
  }
  // Only now is discarding safe. The QUERY cache still has to go -- account-shared keys (catalog,
  // tags) carry no accountId, so a second household on this device must never read the first's --
  // but a sign-in that never completed must not cost the CURRENT session its offline copy.
  // Deliberately does NOT touch the outbox (see resetQueryCache's own comment); adoptOutboxScope
  // at each call site handles that, same household or not.
  resetQueryCache();
  clearVoiceRoutines();
  clearWatch();
  clearWidgets();
  clearProgramReminders();
  clearAuthSnapshot();
  return data;
}

export function AuthProvider({ children }) {
  const navigate = useNavigate();
  const [state, setState] = useState(EMPTY);
  // When the server last confirmed this identity (any /me that landed), so coming back to the app
  // re-asks only once it is IDENTITY_STALE_AFTER_MS old. 0 = never this page: an offline boot from
  // the snapshot re-asks on the first return. And whether a reconcile is already on the wire.
  const identityConfirmedAtRef = useRef(0);
  const reconcilingRef = useRef(false);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      resetQueryCache();
      clearVoiceRoutines();
      clearWatch();
      clearWidgets();
      clearProgramReminders();
      clearAuthSnapshot();
      // Deliberately does NOT clear the outbox (hardening #4): a token can expire mid-offline, and a
      // queued write must survive the forced logout so it replays after the user logs back in as the
      // same household -- never silently discarded. Only an explicit user logout clears it (see
      // logout() below). This now actually holds: resetQueryCache() only clears the QUERY cache, not
      // the mutation cache, and the outbox account pointer (outboxPersistence.js) is untouched here
      // too -- previously resetQueryCache's queryClient.clear() silently wiped the outbox anyway.
      setState(SIGNED_OUT);
      navigate('/login');
    });
  }, [navigate]);

  useEffect(() => {
    const tokenAtStart = getAuthToken();
    if (!tokenAtStart) {
      clearAuthSnapshot();
      setState(SIGNED_OUT);
      return undefined;
    }

    let cancelled = false;
    let retryTimer = null;

    // This effect only runs once per app mount ([] deps) -- it is NOT re-run or cancelled by a
    // later logout()/login() the way AppStateContext's hydrate effect is (that one's deps track
    // `status`, so it re-runs and cancels itself). A slow /me from this boot attempt can therefore
    // still be in flight when the user logs out and back in again (confirmed live: a page reload's
    // boot /me was still pending when the subsequent login's own request fired ~200ms later under
    // real network latency). If that stale response is then applied unconditionally, it silently
    // overwrites the newer login's state -- including login()'s `freshLogin` flag, which
    // AppStateContext depends on to reset every person's last-open tab (see the "logging out and
    // back in resets every person's tab" e2e regression this was caught by). Comparing the current
    // token against the one this attempt started with detects exactly that case.
    function isStale() {
      return cancelled || getAuthToken() !== tokenAtStart;
    }

    function attemptMe(nextDelayMs, attempt = 1) {
      apiMe()
        .then((answer) => {
          if (isStale()) return;
          const data = takeRenewal(answer, tokenAtStart);
          // A verified live session -- record the identity so a later cold start with no network
          // can still boot into the app, and mark durable storage so the offline cache isn't
          // evicted.
          identityConfirmedAtRef.current = Date.now();
          saveAuthSnapshot(data);
          bringBackOutbox(adoptOutboxScope(data.account?.id, data.user?.id));
          requestPersistentStorage();
          setState({ status: 'authenticated', offline: false, ...data });
        })
        .catch((error) => {
          if (isStale()) return;
          // Distinguish "session is actually invalid" from "we just couldn't reach the server".
          // A 4xx (esp. 401) is the server's real answer -> sign out. A network/offline/5xx
          // failure with a valid saved token + a last-known identity -> boot the app OFFLINE from
          // the snapshot, so a valid session works with no connectivity instead of bouncing to
          // /login.
          const snapshot = loadAuthSnapshot();
          if (isOfflineError(error) && snapshot) {
            bringBackOutbox(adoptOutboxScope(snapshot.account?.id, snapshot.user?.id));
            requestPersistentStorage();
            setState({ status: 'authenticated', offline: true, ...snapshot });
          } else if (isOfflineError(error)) {
            // Offline-type failure (unreachable server, DB down, timeout) but no snapshot to fall
            // back to -- this token may be perfectly valid; the server just hasn't answered yet
            // (e.g. a brand-new device, or one that's never completed a first successful boot).
            // Signing out here would discard a live session over what's very likely a transient
            // outage. Stay on the loading skeleton (ProtectedRoute treats `loading` the same as
            // the initial boot -- never /login) and keep retrying with backoff instead; a genuine
            // invalid-session 4xx still falls to the branch below on any attempt.
            //
            // Retrying forever is right; showing a bare skeleton forever is not. Once the wait
            // stops being explainable as an ordinary cold start, flag it so ProtectedRoute can
            // offer a way out (see BOOT_STALL_AFTER_ATTEMPTS). The token is deliberately NOT
            // cleared and the retry below is deliberately NOT stopped: this is a change to what
            // the person can SEE and DO, never to what the app is still trying.
            if (attempt >= BOOT_STALL_AFTER_ATTEMPTS) {
              setState((s) => (s.status === 'loading' && !s.bootStalled ? { ...s, bootStalled: true } : s));
            }
            retryTimer = setTimeout(() => {
              if (!isStale()) attemptMe(Math.min(nextDelayMs * 2, RECONNECT_RETRY_MAX_MS), attempt + 1);
            }, nextDelayMs);
          } else {
            // A genuine sign-out (a real 4xx -- the token itself is invalid) must clear the token
            // too, not just the snapshot -- otherwise it rides on the next login POST, and if the
            // backend also rejects THAT (same invalid/stale token), client.js's 401 handler tears
            // the fresh session right back down. Mirrors the unauthorized handler below.
            setAuthToken(null);
            clearAuthSnapshot();
            setState(SIGNED_OUT);
          }
        });
    }

    attemptMe(RECONNECT_RETRY_BASE_MS);
    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, []);

  // Silently reconcile the identity against the server -- plan, people, membership, the minimum
  // supported app build -- and drop the `offline` flag. Two moments ask for it:
  //   - connectivity returns (after an offline boot, or any outage), and
  //   - the app or tab is visible again after IDENTITY_STALE_AFTER_MS without a confirmed /me.
  // The second is what keeps an App Store app current: iOS resumes a suspended process without
  // reloading it, sometimes days later, and nothing else re-asks /me between boots. So a person
  // added on the iPad, a plan changed on the web or an "update the app" minimum never reached the
  // phone until iOS happened to kill it. A browser tab gets the same refresh on return; it needed it
  // less only because tabs reload more. Every QUERY already refetches on focus (TanStack); /me is
  // not a query, which is why it had to be asked for.
  //
  // A failure is harmless -- the cached identity stands until the next moment -- except a definitive
  // 401, which api/client.js turns into a sign-out, correctly: the token itself is no longer valid.
  // Asked only while online: offline it can only fail, and coming back online asks anyway.
  useEffect(() => {
    function reconcileIdentity() {
      if (reconcilingRef.current || !onlineManager.isOnline() || !getAuthToken()) return;
      reconcilingRef.current = true;
      // Same staleness class as the boot effect above: these listeners live for the whole app
      // session, so this apiMe() call can still be in flight when a logout+login happens meanwhile.
      const tokenAtCall = getAuthToken();
      apiMe()
        .then((answer) => {
          if (getAuthToken() !== tokenAtCall) return; // a newer login/logout happened meanwhile
          const data = takeRenewal(answer, tokenAtCall);
          identityConfirmedAtRef.current = Date.now();
          saveAuthSnapshot(data);
          // Spread the previous state first so an in-flight `freshLogin` flag (see login()/
          // confirmEmail() below) isn't silently clobbered back to falsy if this reconcile happens
          // to fire in the same tick as a fresh login.
          setState((s) => (s.status === 'authenticated' ? { ...s, offline: false, ...data } : s));
        })
        .catch(() => {
          // Still unreachable (server down while network is up) -- keep the cached identity.
        })
        .finally(() => {
          reconcilingRef.current = false;
        });
    }
    function onVisible() {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - identityConfirmedAtRef.current < IDENTITY_STALE_AFTER_MS) return;
      reconcileIdentity();
    }
    const unsubscribe = onlineManager.subscribe((online) => {
      if (online) reconcileIdentity();
    });
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // Everything that turns a freshly-minted token into a live session, in the one order that is
  // correct. FOUR callers reach it -- an ordinary login, finishing a multi-household login,
  // switching household, and confirming a registration -- and the whole reason it is a function
  // rather than four copies is that the ordering below is load-bearing at every step and drifts
  // silently when duplicated. It already had begun to: confirmEmail carried its own copy, which is
  // how it would have quietly missed the outbox re-scoping this phase depends on.
  //
  // `afterSnapshot` exists for the ONE thing that legitimately differs -- arming the first-run
  // welcome modal, which only confirmEmail may do (see its own comment for why). A hook is a
  // smaller seam than a second copy of six ordered steps.
  const establishSession = useCallback(async (token, { afterSnapshot } = {}) => {
    const data = await verifyNewSession(token);
    identityConfirmedAtRef.current = Date.now();
    saveAuthSnapshot(data);
    afterSnapshot?.(data);
    const switchedAccount = adoptOutboxScope(data.account?.id, data.user?.id);
    // Only restore when the scope actually changed -- the same login's queued writes never left
    // the live mutation cache across a mere 401, and restoring again would duplicate them.
    //
    // On a household SWITCH this is the whole story: the outgoing household's queued writes stay
    // on their own IndexedDB key (adoptOutboxScope flips the pointer before evicting), so they are
    // suspended rather than lost, and switching back restores them here.
    await bringBackOutbox(switchedAccount);
    requestPersistentStorage();
    // freshLogin distinguishes an explicit, credentials-based sign-in from a silent boot/reconnect
    // reconciliation -- AppStateContext reads it to reset every person's last-open tab back to Log,
    // since resuming wherever the previous user left off is only correct on a mid-session reload.
    // A household switch counts: it is a deliberate move to a different household's data.
    setState({ status: 'authenticated', offline: false, freshLogin: true, ...data });
  }, []);

  /**
   * Returns null once signed in, or `{ accounts, selectionToken }` when the credential belongs
   * to two or more households and one has to be chosen first.
   *
   * The caller branches on the return value rather than on a status field, mirroring the server's
   * `token == null`. One nullable that already had to be read beats a second vocabulary both sides
   * must agree on.
   */
  const login = useCallback(async (email, password) => {
    const response = await apiLogin({ email, password });
    if (!response.token) {
      // Nothing has been signed in and nothing has been torn down -- deliberately. Whatever session
      // this device already had is still intact and still usable until a household is picked, so an
      // abandoned picker costs nothing.
      return { accounts: response.accounts ?? [], selectionToken: response.selectionToken };
    }
    await establishSession(response.token);
    return null;
  }, [establishSession]);

  /**
   * Finishes an invitation.
   *
   * ⚠️ Returns EXACTLY what `login` returns, and that is the whole design: null once signed in, or
   * `{ accounts, selectionToken }` when this credential now belongs to two or more households
   * and one has to be chosen first. Accepting an invitation as somebody who already had a
   * household leaves them with two, so the screen they need next is the household picker they
   * would have seen on their very next sign-in anyway -- not a toast, not a confirmation page, and
   * not an automatic jump into a household nobody asked to be moved to.
   *
   * The server says which by returning `token == null`, the same nullable `login` already had to
   * read. A brand-new address still has exactly one membership and is signed straight in.
   *
   * Goes through establishSession like every other way into a session -- the outbox re-scoping in
   * particular is not optional here: this device may well be the OWNER's, with the owner's queued
   * writes still in memory, and a member must never inherit them.
   */
  const acceptInvite = useCallback(async ({ inviteId, token, password }) => {
    const response = await apiAcceptInvite({ inviteId, token, password });
    if (!response.token) {
      // Nothing has been torn down. The membership IS attached at this point -- that part is done
      // and durable -- but whatever session this device already had is still intact and still
      // usable, so abandoning the picker costs nothing but a trip through the account menu later.
      return { accounts: response.accounts ?? [], selectionToken: response.selectionToken };
    }
    await establishSession(response.token);
    return null;
  }, [establishSession]);

  /** What the /join screen needs before it can ask the right question. Reads nothing, changes nothing. */
  const previewInvite = useCallback(({ inviteId, token }) => {
    return apiPreviewInvite({ inviteId, token });
  }, []);

  /** Finishes a login that needed a household chosen. */
  const chooseAccount = useCallback(async (accountId, selectionToken) => {
    const { token } = await apiStartSession({ accountId, selectionToken });
    await establishSession(token);
  }, [establishSession]);

  /**
   * Moves an already-signed-in person to another of their households.
   *
   * Deliberately the SAME sequence as a login rather than a lighter "just swap the token" path:
   * every teardown in `establishSession` -- the query-cache reset, the snapshot rewrite, the outbox
   * re-scope -- exists because the app is about to render a different household's data, which is
   * exactly as true here as it is at sign-in. `resetQueryCache` in particular is not optional:
   * account-shared keys (catalog, tags) carry no accountId, so without it household B renders
   * household A's exercise list.
   */
  const switchAccount = useCallback(async (accountId) => {
    const { token } = await apiStartSession({ accountId });
    await establishSession(token);
  }, [establishSession]);

  /**
   * Changes this login's own password, then re-establishes the session from the token that comes
   * back.
   *
   * ⚠️ The `establishSession` call is NOT optional bookkeeping. Changing a password bumps
   * token_version server-side, which invalidates every token this user holds -- including the one
   * that just made this request. Storing the response's token any other way, or not storing it at
   * all, signs the person out on their next request as a direct result of having succeeded.
   *
   * It is the same sequence as a login rather than a lighter "swap the token" path for the reason
   * switchAccount gives: establishSession is the one way into a session, and a fifth private copy
   * of its six ordered steps is exactly how confirmEmail nearly missed the outbox re-scoping.
   *
   * Note this is NOT freshLogin-neutral -- establishSession sets freshLogin, so every person's
   * last-open tab resets to Log. Accepted rather than worked around: adding a flag to suppress it
   * would be a second way through this function, and the cost is one tab reset on a rare action.
   */
  const changeOwnPassword = useCallback(async ({ currentPassword, newPassword }) => {
    const { token } = await apiChangePassword({ currentPassword, newPassword });
    await establishSession(token);
  }, [establishSession]);

  /**
   * Confirms a change of this login's email with the code mailed to the new address, then
   * re-establishes the session from the token that comes back. Same rule as changeOwnPassword: the
   * change bumps token_version, so the response's token MUST go through establishSession, and it is
   * also what puts the new address into `user` and the auth snapshot.
   */
  const confirmEmailChange = useCallback(async ({ code }) => {
    const { token } = await apiConfirmEmailChange({ code });
    await establishSession(token);
  }, [establishSession]);

  /**
   * Signs in (or up) with an Apple / Google ID token. Returns EXACTLY what `login` returns -- null
   * once signed in, or `{ accounts, selectionToken }` for the household picker -- and throws the
   * server's ApiError otherwise. A 409 with `code === 'SIGN_UP_REQUIRED'` means a new person: the
   * caller asks their name and calls again with the SAME token and nonce plus `personName`.
   *
   * Through establishSession like every other way into a session. When `personName` is sent and
   * a session comes back, the account was created by this very request -- the one other path with
   * confirmEmail's guarantee -- so it arms the first-run welcome the same way.
   */
  /**
   * Local development only: signs in as a seeded test account with one click (/dev-login). Returns
   * EXACTLY what `login` returns. The guard is a build-time constant, so production and native
   * builds compile this to a throw and drop the dev-login module entirely; the backend route behind
   * it exists only under the API's `local` profile anyway.
   */
  const signInWithDevAccount = useCallback(async (email) => {
    // An `if (DEV)` block rather than an early throw: Rollup drops a block whose condition is the
    // constant `false`, import and all, where code after a throw is left to the minifier.
    if (import.meta.env.DEV) {
      const { devLogin } = await import('../api/devLogin');
      const response = await devLogin(email);
      if (!response.token) {
        return { accounts: response.accounts ?? [], selectionToken: response.selectionToken };
      }
      await establishSession(response.token);
      return null;
    }
    throw new Error('Dev sign-in exists only in local development.');
  }, [establishSession]);

  const signInWithIdToken = useCallback(async (provider, { idToken, nonce, personName, accountName }) => {
    const response = await apiSignInWithIdToken(provider, { idToken, nonce, personName, accountName });
    if (!response.token) {
      return { accounts: response.accounts ?? [], selectionToken: response.selectionToken };
    }
    await establishSession(response.token, personName
      ? { afterSnapshot: (data) => markOnboardingPending(data.account?.id) }
      : undefined);
    return null;
  }, [establishSession]);

  /**
   * Disconnects an Apple / Google sign-in from this login. Like a password change it bumps
   * token_version server-side and answers with a REPLACEMENT session, which MUST go through
   * establishSession or the next request signs the person out as a result of succeeding.
   */
  const disconnectSignInMethod = useCallback(async (provider) => {
    const { token } = await apiDisconnectSignInMethod(provider);
    await establishSession(token);
  }, [establishSession]);

  /** Sets the first password on an Apple / Google login (proved with a provider). Same rule. */
  const setFirstPassword = useCallback(async ({ newPassword, reconfirmation }) => {
    const { token } = await apiSetInitialPassword({ newPassword, reconfirmation });
    await establishSession(token);
  }, [establishSession]);

  // Starts the pending registration (sends a verification code) -- no account exists yet, so
  // this does not log the user in. That happens in confirmEmail below, once the code checks
  // out and the account is actually created.
  const register = useCallback(async (payload) => {
    return apiRegister(payload);
  }, []);

  const confirmEmail = useCallback(async ({ email, code }) => {
    const { token } = await apiConfirmEmail({ email, code });
    // Same sequence as every other way into a session -- see establishSession. A brand-new account
    // has no queued writes of its own, but a PREVIOUS household's outbox may still be sitting in
    // memory on this shared device, which is why the re-scoping matters here too.
    await establishSession(token, {
      // Arms the first-run welcome modal for this account. Here, and NOT in login(): this is the
      // only path where the account is provably created in this same request -- confirmEmail is
      // what turns a pending registration into a real account, so an account reaching this line
      // has just been created, full stop. login() runs on every ordinary sign-in an account will
      // ever do, including years later, so it can never carry that guarantee.
      afterSnapshot: (data) => markOnboardingPending(data.account?.id),
    });
  }, [establishSession]);

  const resendCode = useCallback(async ({ email }) => {
    return apiResendCode({ email });
  }, []);

  // Does not log the user in -- reset requires re-entering the new password at /login
  // afterward, same as any other password change.
  const requestPasswordReset = useCallback(async ({ email }) => {
    return apiRequestPasswordReset({ email });
  }, []);

  const resetPassword = useCallback(async ({ email, code, password }) => {
    return apiResetPassword({ email, code, password });
  }, []);

  const resendResetCode = useCallback(async ({ email }) => {
    return apiResendResetCode({ email });
  }, []);

  const logout = useCallback(() => {
    // This device stops getting the login's family-routine invitations (phase 6). First, while the
    // token is still set: the request carries it. A no-op on the web.
    forgetPushRegistration();
    setAuthToken(null);
    resetQueryCache();
    // Siri stops offering this household's routines. A no-op on the web.
    clearVoiceRoutines();
    clearWatch();
    clearWidgets();
    clearProgramReminders();
    clearAuthSnapshot();
    // Explicit logout DISCARDS queued writes (a different household may log in next). UserMenu warns
    // first when the outbox is non-empty, so this is a confirmed choice, not silent data loss. Both
    // the in-memory mutations and their persisted IndexedDB copy must be cleared explicitly --
    // resetQueryCache() no longer does this as a side effect (see its own comment).
    clearOutboxMutations();
    clearOutbox();
    setState(SIGNED_OUT);
  }, []);

  // /api/auth/me returns account+people together; used both after adding/removing a
  // person and after changing the account's default unit in Admin. Keep the offline-boot snapshot
  // in step so a later cold start reflects the latest people/account too.
  const refreshPeople = useCallback(async () => {
    const tokenAtCall = getAuthToken();
    const data = takeRenewal(await apiMe(), tokenAtCall);
    identityConfirmedAtRef.current = Date.now();
    saveAuthSnapshot(data);
    setState((s) => ({ ...s, account: data.account, people: data.people }));
  }, []);

  const isAdmin = state.user?.role === 'ADMIN';

  return (
    <AuthContext.Provider
      value={{
        ...state,
        isAdmin,
        login,
        chooseAccount,
        acceptInvite,
        previewInvite,
        switchAccount,
        changeOwnPassword,
        confirmEmailChange,
        signInWithIdToken,
        signInWithDevAccount,
        disconnectSignInMethod,
        setFirstPassword,
        register,
        confirmEmail,
        resendCode,
        requestPasswordReset,
        resetPassword,
        resendResetCode,
        logout,
        refreshPeople,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
