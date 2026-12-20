export const HEUREKA_PROFILE_URL = "https://obchody.heureka.sk/tonerymaxim-sk/recenze/";
export const HEUREKA_PROFILE_ALTERNATIVE = HEUREKA_PROFILE_URL + "overene";
export const PROFILE_MAX_AGE = 7 * 24 * 60 * 60_000;

export type HeurekaProfile = {
  source: typeof HEUREKA_PROFILE_URL;
  count: number;
  rating: number;
  recommendation: number;
  verifiedAt: string;
};

// A dated public observation, NOT a live value. Only a bounded cold-start
// fallback until the actual profile can be fetched; never a product rating.
export const VERIFIED_PROFILE_SNAPSHOT: HeurekaProfile = {
  source: HEUREKA_PROFILE_URL,
  count: 1327,
  rating: 4.8,
  recommendation: 100,
  verifiedAt: "2026-12-20T12:05:40.000Z",
};

export function validProfile(value: unknown, now = Date.now()): value is HeurekaProfile {
  if (!value || typeof value !== "object") return false;
  const p = value as HeurekaProfile;
  const time = Date.parse(p.verifiedAt);
  return p.source === HEUREKA_PROFILE_URL && Number.isInteger(p.count) && p.count > 0
    && Number.isFinite(p.rating) && p.rating > 0 && p.rating <= 5
    && Number.isInteger(p.recommendation) && p.recommendation >= 0 && p.recommendation <= 100
    && Number.isFinite(time) && time <= now && now - time < PROFILE_MAX_AGE;
}

export function newestProfile(values: unknown[], now = Date.now()): HeurekaProfile | null {
  return values.filter((x): x is HeurekaProfile => validProfile(x, now))
    .sort((a, b) => Date.parse(b.verifiedAt) - Date.parse(a.verifiedAt))[0] ?? null;
}

export function parseHeurekaProfile(html: string, now = Date.now()): HeurekaProfile | null {
  const text = String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;|&#xA0;/gi, " ")
    .replace(/\s+/g, " ").trim();
  // Require the shop's labelled count and overall satisfaction, not a random
  // individual review score. Incomplete pages cannot erase a complete snapshot.
  const count = html.replace(/&nbsp;|&#160;|&#xA0;/gi, " ")
    .match(/\bRecenzie\s*<span\b[^>]*>\s*([0-9][0-9\s]*)\s*<\/span>/i);
  const rating = text.match(/(?:^|\s)([0-5](?:[,.][0-9])?)\s+celková\s+spokojnosť/i);
  const recommendation = html.match(/class="[^"]*\bc-shop-detail-recommendation__percentage\b[^"]*"[^>]*>\s*([0-9]{1,3})\s*<\//i)
    || text.match(/([0-9]{1,3})\s*%\s+zákazníkov\s+odpor/i);
  const value = {
    source: HEUREKA_PROFILE_URL,
    count: Number(count?.[1].replace(/\s/g, "")),
    rating: Number(rating?.[1].replace(",", ".")),
    recommendation: recommendation ? Number(recommendation[1]) : 0,
    verifiedAt: new Date(now).toISOString(),
  };
  return validProfile(value, now) ? value : null;
}
