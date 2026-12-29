import type { APIRoute } from 'astro';
import { timingSafeEqual } from 'node:crypto';
import { storefrontAnalyticsReport } from '../../../lib/tm-analytics-report.ts';
import { readAuxiliaryAnalytics } from '../../../lib/tm-analytics-auxiliary.ts';
import {
  analyticsForDate,
  bratislavaDate,
  buildVisits,
  readAnalyticsEvents,
  summarizeTrafficForDate,
  visitTrafficChannel,
  type TMVisit,
} from '../../../lib/tm-analytics';

export const prerender = false;

function env(name: string): string {
  return String(
    process.env[name] ??
      (import.meta.env as Record<string, string | undefined>)[name] ??
      '',
  ).trim();
}

function authorized(request: Request): boolean {
  const configured = env('TM_ANALYTICS_ADMIN_KEY') || env('ADMIN_API_SECRET');
  if (!configured) return false;
  const url = new URL(request.url);
  const supplied = url.searchParams.get('key') || request.headers.get('x-tm-admin-key') || '';
  const a = Buffer.from(configured);
  const b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store, max-age=0',
      'x-content-type-options': 'nosniff',
    },
  });
}

function cleanDate(value: string | null): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value || '')
    ? String(value)
    : bratislavaDate(new Date().toISOString());
}

function publicVisit(visit: TMVisit) {
  return {
    sessionId: visit.sessionId,
    visitorId: visit.visitorId,
    owner: visit.owner,
    startedAt: visit.startedAt,
    lastSeenAt: visit.lastSeenAt,
    durationMs: visit.durationMs,
    activeMs: visit.activeMs,
    pageviews: visit.pageviews,
    device: visit.device,
    source: visit.source,
    trafficChannel: visitTrafficChannel(visit),
    referrer: visit.referrer,
    userAgent: visit.userAgent,
    browser: visit.browser,
    os: visit.os,
    country: visit.country,
    region: visit.region,
    city: visit.city,
    language: visit.language,
    viewport: visit.viewport,
    landingPage: visit.landingPage,
    exitPage: visit.exitPage,
    returning: visit.returning,
    googleQuery: visit.googleQuery,
    campaign: visit.campaign,
    clicks: visit.clicks,
    maxScroll: visit.maxScroll,
    cartAdds: visit.cartAdds,
    cartRemoves: visit.cartRemoves,
    checkoutStarted: visit.checkoutStarted,
    orderCompleted: visit.orderCompleted,
    orderNumber: visit.orderNumber,
    orderValue: visit.orderValue,
    shipping: visit.shipping,
    payment: visit.payment,
    pages: visit.pages,
    searches: visit.searches,
    products: visit.products,
    events: visit.events.map((event) => ({
      type: event.type,
      ts: event.ts,
      path: event.path,
      title: event.title || '',
      durationMs: event.durationMs || 0,
      activeMs: event.activeMs || 0,
      search: event.search || '',
      product: event.product || '',
      value: event.value,
      meta: event.meta,
    })),
  };
}

export const GET: APIRoute = async ({ request }) => {
  if (!authorized(request)) return json({ ok: false, error: 'Unauthorized' }, 401);

  try {
    const url = new URL(request.url);
    const date = cleanDate(url.searchParams.get('date'));
    const includeOwner = url.searchParams.get('includeOwner') !== '0';
    const events = await readAnalyticsEvents(10000);
    const allVisits = buildVisits(events);
    // Summary mode is explicitly requested, owner tests excluded by default.
    // No raw visits, IDs, queries or customer data returned on this path.
    if (url.searchParams.get('view') === 'summary') {
      const reportIncludeOwner = url.searchParams.get('includeOwner') === '1';
      return json({
        ok:true, generatedAt:new Date().toISOString(),
        trafficSummary:summarizeTrafficForDate(allVisits,date,reportIncludeOwner),
        report:storefrontAnalyticsReport(allVisits,date,reportIncludeOwner),
        auxiliary:await readAuxiliaryAnalytics(date,reportIncludeOwner),
      });
    }
    const selected = analyticsForDate(events, date, includeOwner);

    const dailyCounts = new Map<string, { total: number; owner: number }>();
    for (const visit of allVisits) {
      const day = bratislavaDate(visit.startedAt);
      const value = dailyCounts.get(day) || { total: 0, owner: 0 };
      value.total += 1;
      if (visit.owner) value.owner += 1;
      dailyCounts.set(day, value);
    }

    const today = bratislavaDate(new Date().toISOString());
    const todaySummary = analyticsForDate(events, today, includeOwner);

    return json({
      ok: true,
      generatedAt: new Date().toISOString(),
      date,
      today,
      includeOwner,
      online: selected.online.map(publicVisit),
      onlineCount: selected.onlineVisits,
      todayCount: todaySummary.totalVisits,
      selectedCount: selected.totalVisits,
      trafficSummary: {
        ...summarizeTrafficForDate(allVisits, date, includeOwner),
        // Bounded reader can omit older events by byte or record limit.
        readCoverage: 'bounded_recent_events_not_complete_click_log',
      },
      visits: selected.visits.map(publicVisit),
      dailyCounts: Array.from(dailyCounts.entries())
        .map(([day, counts]) => ({ day, ...counts }))
        .sort((a, b) => a.day.localeCompare(b.day)),
    });
  } catch (error) {
    console.error('[TM Analytics admin API]', error);
    return json({ ok: false, error: 'Analytické dáta sa nepodarilo načítať.' }, 500);
  }
};
