import { readCartExit, updateCartExit, getExitPreview } from './cart-exit-state.js';

const root = document.querySelector('[data-cart-exit]');
if (root) {
  const dialog = root.querySelector('dialog');
  const mouseAvailable = matchMedia('(any-hover: hover) and (any-pointer: fine)');
  const money = new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR' });
  let displayed, pending, sideTimer;
  let interiorX, interiorY, interiorAt = -Infinity;

  function blocked() {
    return document.hidden || document.querySelector('[data-checkout-form][aria-busy="true"],[data-dpd-modal]:not([hidden]),[data-gls-modal]:not([hidden]),[data-add-cart-drawer]:not([hidden]),.tm-cookie-consent.tm-cookie-is-open');
  }
  function track(event, measured) {
    if (measured && window.tmGoogleAnalyticsConsent === true) window.gtag?.('event', event, { transport_type:'beacon' });
  }
  function ownTrack(event, meta = {}) {
    try { window.tmTrackAnalytics?.(event, { meta }); } catch {}
  }
  function fill(quote) {
    root.querySelector('[data-exit-saving]').textContent = money.format(quote.saving);
    const types = [quote.compatible && '10 % na kompatibilné produkty', quote.renovated && '5 % na renovované produkty'].filter(Boolean);
    root.querySelector('[data-exit-description]').textContent = 'Zľava ' + types.join(' a ') + '. Za tovar po zľave zaplatíte ' + money.format(quote.goods) + '.';
  }
  function cancelPending() {
    clearTimeout(sideTimer);
    pending = null;
  }
  function dismiss() {
    displayed = undefined;
    if (dialog.open) dialog.close();
  }
  function checkPending() {
    if (!pending) return;
    const now = performance.now(), state = readCartExit();
    if (blocked() || now > pending.expires || state?.id !== pending.cartId || state.seen) {
      cancelPending();
      return;
    }
    const preview = getExitPreview();
    if (now < pending.earliest || !preview) return;
    cancelPending();
    const {assignment, quote} = preview;
    if (assignment.cartId !== state.id || assignment.enabled === false || assignment.until * 1000 <= Date.now()) return;
    const measured = window.tmGoogleAnalyticsConsent === true && typeof window.gtag === 'function';
    if (!updateCartExit(state.id, { seen:Date.now(), measured, ticket:assignment.ticket, until:assignment.until })) return;
    track('cart_exit_v1_' + assignment.arm, measured);
    if (assignment.arm === 'control') ownTrack('cart_exit_v1_control');
    if (assignment.arm === 'offer') {
      displayed = state.id;
      fill(quote);
      dialog.showModal();
      ownTrack('cart_exit_v1_offer');
    }
  }

  // A side exit needs a recent outward movement from well inside the page. A quick
  // excursion to the scrollbar or across a window boundary must not spend the offer.
  const sideDistance = 80, sidePauseMs = 250;
  document.addEventListener('pointermove', event => {
    if (event.pointerType === 'mouse' && event.clientX >= sideDistance && event.clientX <= window.innerWidth - sideDistance) {
      interiorX = event.clientX;
      interiorY = event.clientY;
      interiorAt = performance.now();
    }
  }, { passive:true });
  document.addEventListener('pointerout', event => {
    if (event.relatedTarget || event.pointerType !== 'mouse' || event.buttons || !mouseAvailable.matches) return;
    const {clientX:x, clientY:y} = event;
    const top = y <= 2 && x > 0 && x < window.innerWidth;
    const dx = Math.abs(x - interiorX);
    const side = (x < 0 || x >= window.innerWidth) && y > 2 && y < window.innerHeight &&
      performance.now() - interiorAt <= 700 && dx >= sideDistance && dx > 1.5 * Math.abs(y - interiorY);
    if ((!top && !side) || blocked()) return;
    const state = readCartExit();
    if (!state?.id || state.seen) return;
    cancelPending();
    const now = performance.now();
    pending = { cartId:state.id, earliest:now + (side ? sidePauseMs : 0), expires:now + 1500 };
    if (side) sideTimer = setTimeout(checkPending, sidePauseMs + 1);
    else checkPending();
  });
  document.addEventListener('pointerover', cancelPending);
  window.addEventListener('blur', cancelPending);
  window.addEventListener('pagehide', cancelPending);
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancelPending(); });
  window.addEventListener('tm:exit-preview', () => {
    if (!displayed) { checkPending(); return; }
    const current = getExitPreview();
    if (current?.assignment.cartId !== displayed || readCartExit()?.accepted) dismiss();
    else fill(current.quote);
  });
  root.addEventListener('click', event => {
    if (event.target.closest('[data-exit-dismiss]')) { if (displayed && dialog.open) ownTrack('cart_exit_v1_dismiss', { reason:'button' }); dismiss(); return; }
    if (!event.target.closest('[data-exit-accept]') || !displayed) return;
    const preview = getExitPreview(), state = readCartExit();
    if (state?.id !== displayed || preview?.assignment.cartId !== displayed || preview.assignment.arm !== 'offer' || state.until * 1000 <= Date.now()) { dismiss(); return; }
    if (!updateCartExit(displayed, {accepted:true})) { dismiss(); return; }
    track('cart_exit_v1_accept', state.measured);
    ownTrack('cart_exit_v1_accept');
    dismiss();
    window.dispatchEvent(new Event('tm:exit-accepted'));
    if (location.pathname.replace(/\/$/, '') === '/kosik') location.assign('/pokladna');
  });
  dialog.addEventListener('cancel', () => { if (displayed && dialog.open) ownTrack('cart_exit_v1_dismiss', { reason:'escape' }); });
  dialog.addEventListener('close', () => { if (!dialog.open) displayed = undefined; });
}
