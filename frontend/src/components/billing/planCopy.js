// The plan vocabulary, in one place, so the billing screen, the handbook and any future upgrade
// prompt cannot drift apart about what a tier actually buys. Same "one derivation, several
// consumers" rule the Trends metric copy follows (see .claude/rules/user-facing-help.md).
//
// ⚠️ PRICES ARE A REPRESENTATION AT THE POINT OF SALE. These strings, the marketing pages and the
// Stripe prices the backend is configured with must all agree. If a price changes, all three change
// together -- e2e/marketing-tests/landing.spec.ts pins the family half and
// e2e/marketing-tests/for-trainers.spec.ts pins all eight Pro numbers.
//
// ⚠️ THIS FILE DESCRIBES; IT NEVER DECIDES. What a household is ENTITLED to comes from
// BillingPlan.features() on the server and planFeatures.js on the client. A benefit listed here and
// not granted there is a promise at the point of sale that the product does not keep -- which is
// worse than an unadvertised feature, and is exactly why export is absent from every benefit list
// below (it is free on every tier, so selling it would be false).

// The dollars in a price string: '$1,490 / year' -> 1490.
export function priceAmount(price) {
  const n = Number(String(price ?? '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

// What paying yearly saves against twelve monthly payments, from the two prices themselves (Duet
// loop 5, N15): 'Save 39%' for $29 against $3.99, 'Save 17%' for $190 against $19. Computed, never
// typed, so a price change can't leave a stale percentage beside it. Web prices only: the App Store's
// are rounded to its own price points, so the store channel shows none (PlanChooser, ProUpgradeCard).
export function yearlySavings(monthPrice, yearPrice) {
  const month = priceAmount(monthPrice);
  const year = priceAmount(yearPrice);
  if (!month || !year) return null;
  const percent = Math.round((1 - year / (month * 12)) * 100);
  return percent > 0 ? `Save ${percent}%` : null;
}

// The yearly price in monthly units, so both options compare on one axis: '$2.42 a month' for $29.
export function yearlyPerMonth(yearPrice) {
  const year = priceAmount(yearPrice);
  return year ? `$${(year / 12).toFixed(2)} a month` : null;
}

const PLUS_YEAR = '$29 / year';
const PLUS_MONTH = '$3.99 / month';

export const PRICING = {
  YEAR: {
    id: 'YEAR',
    label: 'Yearly',
    price: PLUS_YEAR,
    equivalent: yearlyPerMonth(PLUS_YEAR),
    savings: yearlySavings(PLUS_MONTH, PLUS_YEAR),
  },
  MONTH: {
    id: 'MONTH',
    label: 'Monthly',
    price: PLUS_MONTH,
    equivalent: null,
    savings: null,
  },
};

// Yearly first, and pre-selected: the marketing pricing card headlines $29/year with "or $3.99 a
// month" subordinate, and the price must not change shape between the page someone just read and
// the screen they pay on.
export const INTERVAL_ORDER = ['YEAR', 'MONTH'];

// What Plus buys. Export is deliberately NOT here -- it is free on every plan, and listing it as a
// paid benefit would be false at the point of sale.
export const PLUS_BENEFITS = [
  { id: 'history', label: 'Your whole history: every workout, for as long as you keep it' },
  // "Over any range" read as if Free had no range buttons; it has them, over 90 days (1.5 test pass).
  { id: 'records', label: 'All-time records, and Trends beyond the last 90 days' },
  { id: 'import', label: 'Import past workouts from a spreadsheet or another app' },
  { id: 'logins', label: 'A personal login for anyone in the household who wants one' },
  // PlanFeature.MANAGER_ROLE -- the "Trusted" toggle. Kept apart from "logins" so this list stays
  // one line per PlanFeature, which is how PlanFeatureMappingTest's note says to keep them aligned.
  { id: 'trusted', label: 'Trusted logins: let another adult log workouts for everyone' },
  // PlanFeature.AI_CONNECTIONS (+ AI_HOUSEHOLD_SHARING): docs/architecture/ai-connector.md.
  { id: 'ai', label: 'Ask Claude, ChatGPT or Grok about your training, sharing only who you choose' },
];

// What Pro adds ON TOP of Plus. Written as the difference rather than the whole list, because that
// is the question somebody on this screen is actually asking -- and because restating Plus's four
// lines here is how the two drift.
//
// ⚠️ "Clients can't see each other" is the SOFTENED claim, and the wording is load-bearing. What
// shipped is one account-wide switch defaulting to private, not per-client granularity; "each
// client's data is private" would promise a setting that does not exist. Same sentence as
// for-trainers.html, which has a spec pinning it.
export const PRO_ADDITIONS = [
  { id: 'private', label: "Clients can't see each other, and you can see all of them" },
  { id: 'assistants', label: 'Assistants who can log for every client, but not touch billing' },
  // ⚠️ "Assign a program", NOT "with the weights and reps you want hit": a routine copied to a client
  // carries no target numbers on screen yet (the routine builder has no target fields yet). Selling
  // the numbers before they ship was the claim taken down on 2026-11-24 -- put them back with the
  // feature, here and on pricing.html / for-trainers.html together.
  { id: 'programs', label: 'Assign a program to one client or twenty, in one step' },
  { id: 'roster', label: 'A roster that shows you who has stopped showing up' },
  // PlanFeature.CHECK_INS. Missing until the 2026-12-05 Pro test pass, though Pro sells it.
  { id: 'checkins', label: 'Check-ins: weigh-ins and notes for each client, private ones too' },
];

// Everything a Pro practice HAS, for "What Pro includes" on its own billing screen. Not Plus's list
// plus PRO_ADDITIONS: three of Plus's lines are family promises that are false or misleading for a
// trainer (logins "for anyone in the household", Trusted logins "for everyone", and AI "sharing
// only who you choose", when a Pro connection reads only the trainer's own training --
// AiSharing, ai-connector.md). Those are reworded here, and Trusted is the "assistants" line.
export const PRO_INCLUDED = [
  ...PRO_ADDITIONS,
  ...PLUS_BENEFITS.filter((b) => ['history', 'records', 'import'].includes(b.id)),
  { id: 'logins', label: 'A personal login for every client who wants one' },
  { id: 'ai', label: 'Ask Claude, ChatGPT or Grok about your own training' },
];

// ⚠️ THE BAND IS A CEILING ON ADDING, NEVER A REVOCATION. Going over it refuses the NEXT client;
// everyone already in the account keeps working. The copy must never imply otherwise -- a trainer
// reading "up to 15" as "we will cut you off at 15" is the difference between upgrading and
// churning.
//
// `clients` is the ceiling as a number so a caller can compare it against a real seat count;
// `label` is how it is said. Unlimited carries null, never a large sentinel, for the same reason
// RosterEntryDto.daysSinceLastWorkout does: a sentinel sorts correctly and then renders.
export const PRO_BANDS = [
  { id: 'STARTER', name: 'Starter', clients: 5, label: 'Up to 5 clients', month: '$19 / month', year: '$190 / year' },
  { id: 'STUDIO', name: 'Studio', clients: 15, label: 'Up to 15 clients', month: '$39 / month', year: '$390 / year' },
  { id: 'PRACTICE', name: 'Practice', clients: 40, label: 'Up to 40 clients', month: '$79 / month', year: '$790 / year' },
  { id: 'UNLIMITED', name: 'Unlimited', clients: null, label: 'No client limit', month: '$149 / month', year: '$1,490 / year' },
];

/**
 * Every tier, in the order somebody comparing them reads them.
 *
 * ⚠️ This replaced a lone `PRO_BENEFITS` list that meant PLUS. With two tiers a single list was
 * fine; with four it is how a screen ends up describing the wrong one. Ask this map for a tier's
 * copy rather than reaching for a benefits constant directly.
 *
 * `benefits` is what that tier ADDS over the one before it, which is what the billing screen and
 * the handbook both want. FREE's is empty because everything Free gets is ungated -- the same
 * reason BillingPlan.FREE.features() is empty.
 *
 * `opened` is what the screen after a checkout shows (PlusCelebration): everything the tier opens, in a few
 * words each, so nothing somebody just paid for goes unsaid (Nate, 2026-12-30: "I want them to feel like it
 * was worth it"). `opens` names the PlanFeatures behind each, and PlusCelebration.test.jsx holds the whole
 * list against planFeatures.js: a feature added to a plan fails there until it is said here. Only what the
 * plan really turns on: copying a routine to somebody is free on every plan, and programs of several weeks
 * aren't released. It lives here rather than in that component because a
 * trainer who has just paid for private clients and a roster being congratulated on unlocking
 * import is the same bug as the badge naming the wrong tier -- one map, or three surfaces free to
 * disagree. FREE has none: nobody celebrates arriving at Free.
 */
export const PLANS = {
  FREE: {
    id: 'FREE',
    name: 'Free',
    tagline: 'Start tracking together',
    blurb: 'Log workouts and add family members on a shared device. View the last 90 days of progress.',
    benefits: [],
    bands: null,
    opened: null,
  },
  PLUS: {
    id: 'PLUS',
    name: 'Plus',
    tagline: 'Full history, individual accounts',
    blurb: 'Unlock complete workout history and give every family member their own login.',
    benefits: PLUS_BENEFITS,
    bands: null,
    opened: {
      tiles: [
        { id: 'history', label: 'Your whole history', opens: ['FULL_HISTORY'] },
        { id: 'records', label: 'All-time PRs and Trends', opens: ['FULL_HISTORY'] },
        { id: 'logins', label: 'A login for each person', opens: ['MEMBER_LOGINS'] },
        { id: 'trusted', label: 'Trusted adults can log for all', opens: ['MANAGER_ROLE'] },
        {
          id: 'ai',
          label: 'Ask AI about your training',
          // The picture names them; this says it to a screen reader.
          spoken: 'With Claude, ChatGPT or Grok',
          opens: ['AI_CONNECTIONS', 'AI_HOUSEHOLD_SHARING'],
        },
        { id: 'import', label: 'Import past workouts', opens: ['DATA_IMPORT'] },
      ],
      forWhom: 'For everyone in your household.',
      forOne: 'For you, and anyone you add.',
    },
  },
  PRO: {
    id: 'PRO',
    name: 'Pro',
    tagline: 'Private coaching, full control',
    blurb: "Everything trainers need: individual client logins, with your clients' training kept private from each other.",
    benefits: PRO_ADDITIONS,
    // The whole list a Pro practice has (BillingTab's "What Pro includes"); see PRO_INCLUDED.
    included: PRO_INCLUDED,
    bands: PRO_BANDS,
    opened: {
      tiles: [
        { id: 'private', label: 'Clients kept private', opens: ['PRIVATE_MEMBERS'] },
        { id: 'client', label: 'A login for each client', opens: ['MEMBER_LOGINS'] },
        { id: 'roster', label: 'See who has gone quiet', opens: ['ROSTER'] },
        { id: 'checkins', label: 'Check-ins for each client', opens: ['CHECK_INS'] },
        { id: 'reminders', label: 'Reminders to clients', opens: ['CLIENT_REMINDERS'] },
        { id: 'assistants', label: 'Assistants can log for all', opens: ['MANAGER_ROLE'] },
      ],
      // What Plus opens for a trainer too, in the one line under the headline: somebody coming from Free bought it as well.
      also: {
        text: 'Plus your whole history, all-time PRs, imports, and AI for your own training.',
        opens: ['FULL_HISTORY', 'DATA_IMPORT', 'AI_CONNECTIONS'],
      },
    },
  },
};

// The order a comparison reads in. TEAM joins this list when it exists; until then, naming it here
// would advertise something nobody can buy.
export const PLAN_ORDER = ['FREE', 'PLUS', 'PRO'];

/**
 * The copy for a tier, or null for one this build has never heard of.
 *
 * ⚠️ Null rather than a fallback to Free. A newer server naming a tier this bundle predates is a
 * real case (`resilience.md` axis D), and describing it with the WRONG tier's benefits is worse
 * than describing it with none -- the caller can render nothing, but it cannot detect a lie.
 */
export function planCopy(plan) {
  return PLANS[plan] ?? null;
}
