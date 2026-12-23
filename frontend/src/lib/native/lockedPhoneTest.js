// ⚠️ A TEST, Huddle Lower only, removed before this branch merges. See ios/App/App/LockedPhoneTestPlugin.swift.
import { registerPlugin } from '@capacitor/core';
import { isNativeApp, nativePlatform } from './platform';

let test = null;
const plugin = () => (test ??= registerPlugin('LockedPhoneTest'));

export const canRunLockedPhoneTest = () => isNativeApp() && nativePlatform() === 'ios';

export async function startLockedPhoneTest() {
  try {
    const { session } = await plugin().start();
    return session;
  } catch (error) {
    return error?.message ?? String(error);
  }
}
export function beatLockedPhoneTest() {
  plugin().beat().catch(() => {});
}
export function stopLockedPhoneTest() {
  plugin().stop().catch(() => {});
}
export async function lockedPhoneTestResults() {
  try {
    const { results } = await plugin().results();
    return JSON.parse(results);
  } catch {
    return []; // a test's readout: nothing to show
  }
}
