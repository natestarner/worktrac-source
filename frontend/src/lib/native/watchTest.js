// ⚠️ A TEST, Huddle Lower only, removed before this branch merges. See ios/App/App/WatchTestInbox.swift.
import { registerPlugin } from '@capacitor/core';
import { getAuthToken } from '../../api/client';
import { getApiUrl } from '../../config';
import { CLIENT_ID } from '../appBuild';
import { getCorrelationId } from '../correlationId';
import { isNativeApp, nativePlatform } from './platform';

let test = null;
const plugin = () => (test ??= registerPlugin('WatchTest'));

export const canRunWatchTest = () => isNativeApp() && nativePlatform() === 'ios';

/** Hands native code what it needs to save a set with the page frozen. Returns what went wrong, or null. */
export async function setUpWatchTest({ personId, exerciseId }) {
  const token = getAuthToken();
  if (!token) return 'Signed out';
  try {
    await plugin().setUp({
      url: getApiUrl(`/api/people/${personId}/live-sets`),
      token,
      exerciseId,
      client: CLIENT_ID,
      correlationId: getCorrelationId(),
    });
    return null;
  } catch (error) {
    return error?.message ?? String(error);
  }
}

export function clearWatchTest() {
  plugin().clear().catch((error) => console.warn('Watch test:', error));
}

export async function watchTestResults() {
  try {
    const { results, watchAppInstalled } = await plugin().results();
    return { sets: JSON.parse(results), watchAppInstalled };
  } catch (error) {
    console.warn('Watch test:', error);
    return { sets: [], watchAppInstalled: false };
  }
}
