import { readCartExit, updateCartExit, getExitPreview } from './cart-exit-state.js';

const root = document.querySelector('[data-cart-exit]');
if (root) {
  const dialog = root.querySelector('dialog'), banner = root.querySelector('.exit-return');
  const routes = new Set(['/', '/tonery', '/produkty', '/atramentove-naplne', '/opticke-valce', '/komponenty-do-tlaciarni', '/kalendare']);
  const money = new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR' });
  let destination, displayed, returning = false;
  const mouseAvailable = matchMedia('(any-hover: hover) and (any-pointer: fine)');
  let pendingMouseExit;
  function blocked() {
    return document.querySelector('[data-checkout-form][aria-busy="true"],[data-dpd-modal]:not([hidden]),[data-gls-modal]:not([hidden]),.tm-cookie-consent.tm-cookie-is-open');
  }
  function track(event, measured) {
    if (measured && window.tmGoogleAnalyticsConsent === true) window.gtag?.('event', event, { transport_type:'beacon' });
  }
  function fill(quote) {
    root.querySelectorAll('[data-exit-saving]').forEach(node => node.textContent = money.format(quote.saving));
    const types = [quote.compatible && '10 % na kompatibilné produkty', quote.renovated && '5 % na renovované produkty'].filter(Boolean);
    root.querySelectorAll('[data-exit-description]').forEach(node => node.textContent = 'Zľava ' + types.join(' a ') + '. Za tovar po zľave zaplatíte ' + money.format(quote.goods) + '.');
  }
  function eligible() {
    const preview = getExitPreview(), state = readCartExit();
    return preview && preview.assignment.enabled !== false && state?.id === preview.assignment.cartId && !state.seen && preview.assignment.until * 1000 > Date.now() && !blocked() ? preview : null;
  }
  function enroll(trigger, link = null) {
    const preview = eligible();
    if (!preview) return false;
    const {assignment, quote} = preview;
    const measured = window.tmGoogleAnalyticsConsent === true && typeof window.gtag === 'function';
    if (!updateCartExit(assignment.cartId, { seen:Date.now(), measured, ticket:assignment.ticket, until:assignment.until })) return false;
    returning = false;
    track('cart_exit_v1_' + assignment.arm, measured);
    if (assignment.arm !== 'offer') return false;
    displayed = assignment.cartId;
    destination = link?.href;
    fill(quote);
    if (trigger === 'return') {
      banner.hidden = false;
    } else {
      let dismissLabel = 'Zostať na stránke bez zľavy';
      if (link) dismissLabel = new URL(link.href).pathname === '/' ? 'Prejsť na úvodnú stránku bez zľavy' : 'Pokračovať bez zľavy';
      root.querySelector('[data-exit-destination]').textContent = dismissLabel;
      dialog.showModal();
    }
    return true;
  }
  function dismiss(follow) {
    if (dialog.open) dialog.close();
    banner.hidden = true;
    const url = destination;
    displayed = destination = undefined;
    if (follow && url) location.assign(url);
  }
  document.addEventListener('click', event => {
    const link = event.target.closest?.('a[href]');
    if (!link || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
        link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
    const url = new URL(link.href);
    if (url.origin === location.origin && routes.has(url.pathname.replace(/\/$/, '') || '/') && !url.hash && enroll('link', link)) event.preventDefault();
  });
  // The page can see the mouse leave its top edge, before a tab or browser control is clicked.
  function cancelMouseExit() { pendingMouseExit = null; }
  document.addEventListener('pointerout', event => {
    if (event.relatedTarget || event.pointerType !== 'mouse' || event.buttons || !mouseAvailable.matches ||
        event.clientY > 2 || event.clientX <= 0 || event.clientX >= window.innerWidth ||
        document.hidden || blocked()) return;
    const state = readCartExit();
    if (!state?.id || state.seen) return;
    if (getExitPreview()) enroll('mouse');
    else pendingMouseExit = { cartId:state.id, expires:performance.now() + 1500 };
  });
  document.addEventListener('pointerover', cancelMouseExit);
  window.addEventListener('blur', cancelMouseExit);
  root.addEventListener('click', event => {
    if (event.target.closest('[data-exit-dismiss]')) { dismiss(true); return; }
    if (!event.target.closest('[data-exit-accept]') || !displayed) return;
    const preview = getExitPreview(), state = readCartExit();
    if (state?.id !== displayed || preview?.assignment.cartId !== displayed || preview.assignment.arm !== 'offer' || state.until * 1000 <= Date.now()) { dismiss(false); return; }
    if (!updateCartExit(displayed, {accepted:true})) { dismiss(false); return; }
    track('cart_exit_v1_accept', state.measured);
    dismiss(false);
    window.dispatchEvent(new Event('tm:exit-accepted'));
    if (location.pathname.replace(/\/$/, '') === '/kosik') location.assign('/pokladna');
  });
  dialog.addEventListener('cancel', event => { event.preventDefault(); dismiss(true); });
  function onPreview() {
    if (displayed) {
      const current = getExitPreview();
      if (current?.assignment.cartId !== displayed || readCartExit()?.accepted) dismiss(false);
      else fill(current.quote);
    } else if (returning && eligible()) enroll('return');
    else if (pendingMouseExit && eligible()) {
      if (!document.hidden && performance.now() <= pendingMouseExit.expires && readCartExit()?.id === pendingMouseExit.cartId) enroll('mouse');
      cancelMouseExit();
    }
  }
  window.addEventListener('tm:exit-preview', onPreview);
  window.addEventListener('pagehide', () => {
    cancelMouseExit();
    const state = readCartExit();
    if (state && !state.seen) updateCartExit(state.id, {awayAt:Date.now()});
  });
  let hiddenInThisDocument = false;
  document.addEventListener('visibilitychange', () => {
    const state = readCartExit();
    if (!state || state.seen) return;
    if (document.hidden) {
      cancelMouseExit();
      hiddenInThisDocument = true;
      updateCartExit(state.id, {awayAt:Date.now()});
    } else if (hiddenInThisDocument) {
      hiddenInThisDocument = false;
      // Switching back from a banking app or another tab is ordinary use.
      updateCartExit(state.id, {awayAt:0});
    }
  });
  function checkReturn() {
    const state = readCartExit();
    if (state?.awayAt && !state.seen) {
      returning = Date.now() - state.awayAt >= 30 * 60 * 1000;
      updateCartExit(state.id, {awayAt:0});
    }
    onPreview();
  }
  checkReturn();
  window.addEventListener('pageshow', checkReturn);
  window.addEventListener('tm:cookies', () => setTimeout(onPreview, 0));
}
