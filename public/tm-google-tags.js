(function () {
  'use strict';
  var script = document.currentScript;
  var id = String(script && (script.dataset.googleTagId || script.dataset.gtmId) || '').toUpperCase();
  var loaded = false;
  var configured = false;
  var allowed = false;
  var scheduled = false;
  var fallbackTimer = 0;
  var interactionEvents = ['pointerdown', 'keydown', 'touchstart', 'scroll'];
  if (!/^(G|GT|AW|GTM)-[A-Z0-9]+$/.test(id)) return;

  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
  var gtag = window.gtag;
  gtag('consent', 'default', {
    ad_storage: 'denied',
    analytics_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    functionality_storage: 'granted',
    security_storage: 'granted',
    wait_for_update: 500
  });

  function load() {
    scheduled = false;
    if (loaded || !allowed) return;
    loaded = true;
    var tag = document.createElement('script');
    tag.async = true;
    if (/^GTM-/.test(id)) {
      window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
      tag.src = 'https://www.googletagmanager.com/gtm.js?id=' + encodeURIComponent(id);
    } else {
      tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(id);
    }
    document.head.appendChild(tag);
  }

  function update(value, consentChanged) {
    value = value || {};
    allowed = value.analytics === true || value.marketing === true;
    gtag('consent', 'update', {
      analytics_storage: value.analytics ? 'granted' : 'denied',
      ad_storage: value.marketing ? 'granted' : 'denied',
      ad_user_data: value.marketing ? 'granted' : 'denied',
      ad_personalization: value.marketing ? 'granted' : 'denied'
    });
    if (allowed && !configured && !/^GTM-/.test(id)) {
      configured = true;
      gtag('js', new Date());
      var config = { send_page_view: true };
      // Keep payment credentials out of both the receipt view and the next page.
      // Leave the actual URL for payment verification and all landing tags intact.
      var receipt = '/platba-dokoncena';
      var onReceipt = typeof location !== 'undefined' && location.pathname.replace(/\/$/, '') === receipt;
      if (onReceipt) config.page_location = location.origin + receipt;
      if (document.referrer) {
        try {
          var previous = new URL(document.referrer);
          if (previous.origin === location.origin && previous.pathname.replace(/\/$/, '') === receipt) {
            config.page_referrer = previous.origin + receipt;
          }
          var host = previous.hostname;
          if (onReceipt && (host === 'checkout.gopay.com' || host === 'gate.gopay.cz' || host === 'gate.gopay.com')) {
            config.ignore_referrer = true;
          }
        } catch (_) {}
      }
      gtag('config', id, config);
    }
    window.tmGoogleAnalyticsConsent = value.analytics === true;
    if (consentChanged && allowed) start();
  }

  window.addEventListener('tm:cookies', function (event) { update(event.detail, true); });
  try { update(JSON.parse(window.localStorage.getItem('tm_cookie_consent_v10') || 'null'), false); } catch (_) {}

  // Do not let Google Tag extend the first-render/interactive window. Start it
  // on the customer's first interaction, or use a bounded fallback for a
  // visitor who only reads the page. Calls made before loading stay queued in
  // dataLayer and are replayed by gtag.js/GTM.
  function removeInteractionListeners() {
    interactionEvents.forEach(function (eventName) {
      window.removeEventListener(eventName, start);
    });
  }

  window.tmLoadGoogleTagForPurchase = function () {
    if (loaded || window.tmGoogleAnalyticsConsent !== true) return;
    if (fallbackTimer) window.clearTimeout(fallbackTimer);
    removeInteractionListeners();
    load();
  };

  function start() {
    if (scheduled || loaded || !allowed) return;
    scheduled = true;
    if (fallbackTimer) window.clearTimeout(fallbackTimer);
    removeInteractionListeners();

    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(load, { timeout: 2000 });
    } else {
      window.setTimeout(load, 0);
    }
  }

  function armFallback() {
    fallbackTimer = window.setTimeout(start, 8000);
  }

  function scheduleLoad() {
    interactionEvents.forEach(function (eventName) {
      window.addEventListener(eventName, start, { once: true, passive: true });
    });

    if (document.readyState === 'complete') armFallback();
    else window.addEventListener('load', armFallback, { once: true });
  }

  // No Google script is requested unless an optional consent was granted.
  scheduleLoad();
})();
