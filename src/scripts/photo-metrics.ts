import type { Step } from '../lib/photo-metrics';

const pending = 'tm_photo_next';
type Attempt = { id: string; until: number };
let current: Attempt | undefined;
const sent = new Set<Step>();

function allowed() {
  try {
    // The standalone scanner has no footer/CookieConsent component. Require both
    // existing shop consent records, including after a revocation in another tab.
    const consent = JSON.parse(localStorage.getItem('tm_cookie_consent_v10') || 'null');
    return (
      consent?.necessary === true &&
      consent.analytics === true &&
      typeof consent.marketing === 'boolean' &&
      /(?:^|;\s*)tm_analytics_consent=1(?:;|$)/.test(document.cookie)
    );
  } catch {
    return false;
  }
}

export function forgetSearch() {
  current = undefined;
  sent.clear();
  try {
    sessionStorage.removeItem(pending);
  } catch {
    /* storage disabled */
  }
}

export function metric(step: Step) {
  try {
    if (!current || current.until < Date.now() || !allowed() || sent.has(step)) return;
    sent.add(step);
    const { id } = current;
    void fetch('/api/photo-metrics', {
      method: 'POST',
      mode: 'same-origin',
      keepalive: true,
      referrerPolicy: 'origin',
      headers: { 'Content-Type': 'application/json', 'X-TM-Analytics-Consent': '1' },
      body: JSON.stringify({ id, step }),
    }).catch(() => {});
  } catch {
    /* Search must not depend on metrics. */
  }
}

export function trackSearch(retry = false) {
  try {
    if (!allowed()) {
      current = undefined;
      return;
    }
    const resume = retry && restore();
    forgetSearch();
    if (resume) {
      current = resume;
      return;
    }
    current = { id: crypto.randomUUID(), until: Date.now() + 30 * 60_000 };
    metric('start');
  } catch {
    current = undefined;
  }
}

const path = (url: string) => new URL(url, location.href).pathname.replace(/\/$/, '');
export function followPhoto(url: string) {
  try {
    if (current && allowed() && new URL(url, location.href).origin === location.origin)
      sessionStorage.setItem(
        pending,
        JSON.stringify({ attempt: current, target: path(url), expires: Date.now() + 60000 }),
      );
  } catch {
    /* no cross-page attribution */
  }
}
function restore(): Attempt | undefined {
  const next = JSON.parse(sessionStorage.getItem(pending) || 'null');
  sessionStorage.removeItem(pending);
  if (next?.target === path(location.href) && next.expires >= Date.now() && next.attempt?.until >= Date.now())
    return next.attempt;
}

// A list of printer names is not a product result. Confirm it only on the destination page.
export function trackList(host: HTMLElement, supply: boolean) {
  if (!current) return;
  if (supply) {
    if (host.querySelector('a[href^="/produkt/"]')) metric('offers');
    return;
  }
  for (const a of host.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    a.addEventListener('click', () => followPhoto(a.href));
  }
}

export function photoArrival() {
  try {
    if (
      allowed() &&
      (current = restore()) &&
      document.querySelector('#produkty .seo-catalog-list h2 a[href^="/produkt/"]')
    )
      metric('offers');
  } catch {
    /* No attribution if storage is unavailable. */
  }
}
