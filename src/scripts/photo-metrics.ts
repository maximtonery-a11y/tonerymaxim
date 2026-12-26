import type { Method, Step } from '../lib/photo-metrics';

const pending = 'tm_photo_next';
type Attempt = { id: string; method: Method; until: number; rated?: boolean };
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
    const { id, method } = current;
    void fetch('/api/photo-metrics', {
      method: 'POST',
      mode: 'same-origin',
      keepalive: true,
      referrerPolicy: 'origin',
      headers: { 'Content-Type': 'application/json', 'X-TM-Analytics-Consent': '1' },
      body: JSON.stringify({ id, method, step }),
    }).catch(() => {});
  } catch {
    /* Search must not depend on metrics. */
  }
}

export function trackSearch(method: Method, retry = false) {
  try {
    if (!allowed()) {
      current = undefined;
      return;
    }
    const resume = retry && restore();
    forgetSearch();
    if (resume && resume.method === method) {
      current = resume;
      return;
    }
    current = { id: crypto.randomUUID(), method, until: Date.now() + 30 * 60_000 };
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

function feedback(host: HTMLElement) {
  const attempt = current;
  if (!attempt || attempt.rated || !allowed()) return;
  const box = document.createElement('div');
  box.setAttribute('role', 'group');
  box.style.cssText =
    'display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:8px;margin:12px auto;font:500 15px/1.3 system-ui;color:#113e68';
  box.append('Sedí výsledok?');
  for (const [label, step] of [
    ['Áno', 'yes'],
    ['Nie', 'no'],
  ] as const) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.style.cssText =
      'width:auto;min-width:52px;min-height:44px;margin:0;padding:6px 12px;border:1px solid #abc8de;border-radius:8px;background:#fff;color:#113e68;font:inherit;cursor:pointer';
    b.addEventListener('click', () => {
      if (current === attempt && !attempt.rated && attempt.until >= Date.now() && allowed()) {
        metric(step);
        attempt.rated = true;
        box.textContent = 'Ďakujeme za odpoveď.';
      } else box.remove();
    });
    box.append(b);
  }
  host.append(box);
}

function bindLinks(host: HTMLElement) {
  const attempt = current;
  for (const a of host.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    a.addEventListener('click', (event) => {
      if (attempt !== current || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (a.pathname.startsWith('/produkt/')) metric('click');
      followPhoto(a.href);
    });
  }
}

export function trackList(host: HTMLElement, supply: boolean) {
  if (!current || !allowed()) return;
  if (!host.querySelector('a')) {
    metric('empty');
    return;
  }
  bindLinks(host);
  metric(supply ? 'offers' : 'choice');
  if (supply) feedback(host);
}

// Only increases of an offered product's quantity count. No basket contents leave the browser.
function watchCart(offered: Set<string>) {
  type Item = { url?: string; slug?: string; qty: number };
  const quantities = (items: Item[]) =>
    new Map(items.map((item) => [path(item.url || '/produkt/' + item.slug), Number(item.qty)]));
  let before = quantities(JSON.parse(localStorage.getItem('tm_cart_v1') || '[]'));
  window.addEventListener('tm:cart-synced', (e) => {
    const { source, cart } = (e as CustomEvent).detail || {};
    if (!Array.isArray(cart)) return;
    const after = quantities(cart);
    if (source === 'storefront' && [...offered].some((p) => (after.get(p) || 0) > (before.get(p) || 0)))
      metric('cart');
    before = after;
  });
}

export function photoArrival() {
  try {
    if (!allowed() || !(current = restore())) return;
    const list = document.querySelector<HTMLElement>('#produkty .seo-catalog-list');
    const product = document.querySelector<HTMLElement>('main[data-product-slug]');
    if (list) {
      const urls = Array.from(list.querySelectorAll<HTMLAnchorElement>('h2 a[href^="/produkt/"]'), (a) =>
        path(a.href),
      );
      if (!urls.length) {
        metric('empty');
        return;
      }
      metric('offers');
      bindLinks(list);
      const heading = document.querySelector<HTMLElement>('#produkty .seo-section-heading');
      if (heading) feedback(heading);
      watchCart(new Set(urls));
    } else if (product) {
      watchCart(new Set([path(location.href)]));
    } else metric('empty');
  } catch {
    /* Metrics are optional, including on storage-restricted devices. */
  }
}
