// How the admin portal names a sign-in method and a platform, shared by its tabs so each says them
// the same way. The keys are the backend's: AdminLoginDto.signInMethods and login_activity_days.platform.

const METHOD_LABELS = { PASSWORD: 'Password', APPLE: 'Apple', GOOGLE: 'Google', TEST: 'Test' };
const PLATFORM_LABELS = { IOS: 'iOS', ANDROID: 'Android', WEB: 'Web', OTHER: 'Other' };

export function methodLabel(method) {
  return METHOD_LABELS[method] ?? method;
}

export function platformLabel(platform) {
  return PLATFORM_LABELS[platform] ?? platform;
}

// The words on the sign-in and platform pills, so a search for "Apple" or "iOS" matches the
// cell and a sort of that column follows the same words.
export function householdSignInText(row) {
  const parts = [
    ['PASSWORD', row.passwordLoginCount],
    ['APPLE', row.appleLoginCount],
    ['GOOGLE', row.googleLoginCount],
  ].filter(([, count]) => count > 0);
  if (parts.length === 0) return '';
  return parts.map(([method, count]) => `${methodLabel(method)} ${count}`).join(' ');
}

export function signInMethodsText(methods) {
  if (!methods || methods.length === 0) return '';
  return methods.map((method) => methodLabel(method)).join(' ');
}

export function platformsText(platforms) {
  if (!platforms || platforms.length === 0) return '';
  return platforms.map((platform) => platformLabel(platform)).join(' ');
}
