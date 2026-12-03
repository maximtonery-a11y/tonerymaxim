const KEY = 'tm_cart_exit_v1';
export const exitStateKey = KEY;
export function readCartExit() {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
}
export function cartExitId() {
  const state = readCartExit();
  if (state?.id) return state.id;
  try {
    const id = crypto.randomUUID();
    localStorage.setItem(KEY, JSON.stringify({ id }));
    return id;
  } catch { return null; }
}
export function updateCartExit(id, values) {
  const current = readCartExit();
  if (!id || current?.id !== id) return null;
  try {
    const next = { ...current, ...values };
    localStorage.setItem(KEY, JSON.stringify(next));
    return next;
  } catch { return null; }
}
export function activeCartExit(assignment) {
  const state = readCartExit();
  return state?.accepted && state.id === assignment?.cartId && assignment?.arm === 'offer' &&
    state.until * 1000 > Date.now() ? state : null;
}
export function orderCartExit(assignment, discount) {
  const state = readCartExit();
  if (!state?.seen || state.id !== assignment?.cartId || state.until * 1000 <= Date.now()) return undefined;
  return { ticket: state.ticket, measured: Boolean(state.measured && window.tmGoogleAnalyticsConsent === true),
    accepted: Boolean(activeCartExit(assignment)), cents: Math.round(discount * 100) };
}

// The component reads the current price synchronously when the customer leaves.
let currentPreview;
export const getExitPreview = () => currentPreview;
export function setExitPreview(assignment, quote, ready) {
  currentPreview = ready && assignment && quote?.saving > 0 ? { assignment, quote } : null;
  if (typeof document !== 'undefined' && document.querySelector('[data-cart-exit]')) window.dispatchEvent(new Event('tm:exit-preview'));
}
