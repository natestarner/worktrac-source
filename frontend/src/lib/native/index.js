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
  noteRestAlerts,
  scheduleRestNotifications,
  scheduleStepAlerts,
  cancelStepAlerts,
  askForReminders,
  clearProgramReminders,
  hasReminders,
  listenForReminderTaps,
  remindersAllowed,
  scheduleProgramReminders,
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
export { endLiveActivity, setLiveActivityCards, showLiveActivity } from './liveActivity';
export { clearWatch, forgetWatchSets, listenForWatch, openOnWatch, publishToWatch } from './watch';
export { askForWorkoutAccess, endWorkoutSession, keepWorkoutSession } from './workoutSession';
export { askForHealthAccess, healthAccess, saveToHealth } from './health';
export { clearWidgets, hasWidgets, setWidgetWeeks } from './widgets';
export { canSpeak, isSpeaking, prepareSpeech, primeSpeech, speak, stopSpeaking } from './speech';
export { sendPageView } from './pageViews';
export { keepFocusedFieldVisible } from './keyboard';
export { clearVoiceRoutines, listenForVoiceStarts, setVoiceRoutines, showSiriSetup, voiceStartAppName } from './shortcuts';
export { requestAppReview, appReviewUrl } from './review';
export {
  availableSignInProviders,
  googleUsesRenderedButton,
  prepareSignIn,
  renderGoogleButton,
  signInWithProvider,
} from './socialSignIn';
export { readRestAlertLog, showsRestAlertLog } from './restAlertLog';
