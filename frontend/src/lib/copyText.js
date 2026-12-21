// Copy text to the clipboard, wherever the page runs. The Clipboard API needs a secure context, so it
// is missing over plain http (a phone opening the local stack by its Tailscale address) and in some
// older WebViews; there the text is copied the old way, by selecting it in a hidden field and asking
// the browser to copy (document.execCommand), which works without one. Resolves true when either way
// copied, false when neither could (the caller then tells the person to select the text themselves).
// Not a connectivity check: a capability of the page, fixed for its life.
export async function copyText(text) {
  if (typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Refused (no permission, the page not focused): try the old way below.
    }
  }
  return copyBySelecting(text);
}

function copyBySelecting(text) {
  if (typeof document === 'undefined' || typeof document.execCommand !== 'function') return false;
  const field = document.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  // Off screen but still selectable; 16px so iOS doesn't zoom if it ever takes focus.
  field.style.cssText = 'position:fixed;top:0;left:-9999px;opacity:0;font-size:16px;';
  const focused = document.activeElement;
  document.body.appendChild(field);
  try {
    field.select();
    field.setSelectionRange(0, text.length);
    return document.execCommand('copy') === true;
  } catch {
    // Some browsers throw rather than answer false.
    return false;
  } finally {
    field.remove();
    if (focused && typeof focused.focus === 'function') focused.focus();
  }
}
