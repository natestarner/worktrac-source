// Public surface of the native adapters. Import from 'lib/native', not from the files inside it.
export { isNativeApp, nativePlatform } from './platform';
export { saveFile } from './files';
export { canShareLink, shareLink } from './shareLink';
export { openExternal, openInBrowser, externalLinkProps } from './links';
export { nativeHaptic } from './haptics';
export { isInstalledApp } from './installed';
export { keepScreenAwake, allowScreenSleep } from './keepAwake';
export {
  ensureRestNotificationPermission,
  scheduleRestNotifications,
  cancelRestNotifications,
  scheduleStepAlerts,
  cancelStepAlerts,
} from './notifications';
export { initialBillingChannel, resolveBillingChannel } from './billingChannel';
export {
  billingSourceName,
  currentStoreSubscription,
  finish,
  getProducts,
  manageSubscriptions,
  APP_STORE_SUBSCRIPTIONS_URL,
  onPurchaseIntent,
  onTransaction,
  purchase,
  requestRefund,
  restore,
  storeBillingSource,
  storeSource,
  unfinishedTransactions,
} from './purchases';
export { appPathForUrl, appReturnUrl, listenForAppLinks } from './appLinks';
export { forgetPushRegistration, listenForPushTaps, syncPushRegistration } from './push';
export { endLiveActivity, showLiveActivity } from './liveActivity';
export { canRunWatchTest, clearWatchTest, setUpWatchTest, watchTestResults } from './watchTest';
export { clearWatch, forgetWatchSets, listenForWatch, openOnWatch, publishToWatch } from './watch';
export { askForWorkoutAccess, endWorkoutSession, keepWorkoutSession } from './workoutSession';
export { sendPageView } from './pageViews';
export { keepFocusedFieldVisible } from './keyboard';
export { clearVoiceRoutines, listenForVoiceStarts, setVoiceRoutines, voiceStartAppName } from './shortcuts';
export { requestAppReview, appReviewUrl } from './review';
export {
  availableSignInProviders,
  googleUsesRenderedButton,
  prepareSignIn,
  renderGoogleButton,
  signInWithProvider,
} from './socialSignIn';
