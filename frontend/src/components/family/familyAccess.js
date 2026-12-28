import { planIncludes } from '../../utils/planFeatures';

// Who gets the Family page (Nate, 2026-12-27): a Free or Plus household of two or more, on a sign-in that can
// see everyone. The menu item and the page itself both ask here, so a link can't open what the menu hides.
//
//   - Not Pro. A trainer's clients are not a family, and a "Clients" page would be its own design. ROSTER is
//     what makes an account a trainer's (planFeatures.js). An unknown plan NAME is a newer tier, so it is left
//     out too; NO plan at all is a sign-in from before plans existed, which is a household.
//   - Not where members can't see each other (`membersSeeEveryone === false`): the page would be one person's.
//   - Not for one person: there is nothing to put together.
//
// `people` is already only the people this sign-in can see (useAccountAccess#visiblePeople), so the page never
// shows anything that sign-in couldn't open by tapping each name.
export function showsFamily(account, people) {
  if ((people?.length ?? 0) < 2) return false;
  if (account?.membersSeeEveryone === false) return false;
  return account?.plan == null || !planIncludes(account.plan, 'ROSTER');
}
