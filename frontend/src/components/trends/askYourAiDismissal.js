// Whether the card about asking an AI app (AskYourAi.jsx) has been put away on this device. Storage that isn't
// there (private mode) just means it can come back.
const KEY = 'huddle-ask-your-ai-dismissed';

export function isAskYourAiDismissed() {
  try {
    return localStorage.getItem(KEY) === 'true';
  } catch {
    return false;
  }
}

export function dismissAskYourAi() {
  try {
    localStorage.setItem(KEY, 'true');
  } catch {
    // Nothing to do: see above.
  }
}
