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
