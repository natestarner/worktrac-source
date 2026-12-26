// What became of the last few "Rest's up" alerts, kept on this phone. The alert happens on a locked phone,
// where there is nothing to look at when it doesn't come (Nate, 2026-12-26: silent for reasons nobody
// could see). Huddle Lower shows it under App settings > About; nothing is sent anywhere.
import { getApiUrl } from '../../config';
import { isNativeApp } from './platform';

const KEY = 'huddle-rest-alert-log';
const KEPT = 12;

export function readRestAlertLog() {
  try {
    const lines = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(lines) ? lines : [];
  } catch {
    // Storage off or unreadable: there is only less to show.
    return [];
  }
}

export function logRestAlert(text) {
  if (!isNativeApp()) return;
  try {
    localStorage.setItem(KEY, JSON.stringify([...readRestAlertLog(), { at: Date.now(), text }].slice(-KEPT)));
  } catch {
    // As above. An alert never depends on this.
  }
}

// Huddle Lower only: it talks to api.dev.
export const showsRestAlertLog = () => isNativeApp() && getApiUrl('/').includes('//api.dev.');
