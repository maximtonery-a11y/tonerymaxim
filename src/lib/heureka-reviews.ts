import { readFile, mkdir, writeFile, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import { portableStoragePath, TM_CACHE_ROOT } from "./runtime-paths.ts";
import { HEUREKA_PROFILE_URL, HEUREKA_PROFILE_ALTERNATIVE, HEUREKA_WIDGET_URL, VERIFIED_PROFILE_SNAPSHOT, newestProfile, parseHeurekaProfile, parseHeurekaWidget, validProfile, type HeurekaProfile } from "./heureka-profile.ts";

type HeurekaReview = {
  author: string;
  summary: string;
  pros: string;
  cons: string;
  rating: number;
  recommends: boolean | null;
  createdAt: string;
};

export type HeurekaStats = {
  ok: boolean;
  source: "heureka" | "unavailable";
  recommendationPercent: number;
  averageRating: number;
  reviewCount: number;
  exportSample: { rating: number; count: number } | null;
  reviews: HeurekaReview[];
  updatedAt: string;
  profileVerifiedAt: string | null;
  profileStatus: "live" | "cached" | "unavailable";
  profileDiagnostic: string;
  profileSource?: "heureka-widget" | "heureka-profile" | null;
};

let lastResult: HeurekaStats | null = null;
let lastProfile = newestProfile([VERIFIED_PROFILE_SNAPSHOT]);
let diskLoaded = false;
const profileDir = join(portableStoragePath(process.env.TM_PERSISTENT_DATA_DIR) || TM_CACHE_ROOT, "heureka");
const profileFile = join(profileDir, "public-profile.json");

async function loadStoredProfile() {
  if (diskLoaded) return;
  diskLoaded = true;
  try {
    const value = JSON.parse(await readFile(profileFile, "utf8"));
    lastProfile = newestProfile([lastProfile, value]);
  } catch { /* Missing/unreadable aggregate-only cache is not fatal. */ }
}

async function saveProfile(profile: HeurekaProfile) {
  const temp = profileFile + "." + process.pid + "." + Date.now() + ".tmp";
  try {
    await mkdir(profileDir, { recursive: true, mode: 0o700 });
    await writeFile(temp, JSON.stringify(profile), { mode: 0o600 });
    await rename(temp, profileFile);
  } catch { await unlink(temp).catch(() => {}); }
}

function profileFields(profile: HeurekaProfile | null, status: HeurekaStats["profileStatus"], diagnostic: string) {
  return {
    recommendationPercent: profile?.recommendation ?? 0,
    averageRating: profile?.rating ?? 0,
    reviewCount: profile?.count ?? 0,
    profileVerifiedAt: profile?.verifiedAt ?? null,
    profileStatus: profile ? status : "unavailable" as const,
    profileDiagnostic: diagnostic,
    profileSource: profile ? (profile.retrievedFrom === "widget" ? "heureka-widget" as const : "heureka-profile" as const) : null,
  };
}

function cachedResult(): HeurekaStats | null {
  const profile = validProfile(lastProfile) ? lastProfile : null;
  if (lastResult) {
    // Even when both remote requests fail, a dated public rating must expire.
    if (!profile && lastResult.profileVerifiedAt) return {
      ...lastResult, ...profileFields(null, "unavailable", "profile-expired"),
    };
    return lastResult;
  }
  return profile ? {
    ok: true, source: "heureka", ...profileFields(profile, "cached", "awaiting-refresh"),
    reviews: [], exportSample: null, updatedAt: profile.verifiedAt,
  } : null;
}
let pending: Promise<HeurekaStats> | null = null;
let nextRefresh = 0;

function env(name: string) {
  return String(process.env[name] || import.meta.env?.[name] || "").trim();
}

function getHeurekaKey() {
  return env("HEUREKA_SECRET_KEY");
}

function decodeXml(value: string) {
  return String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/\s+/g, " ")
    .trim();
}

function htmlText(value: string) {
  return decodeXml(String(value || "").replace(/<[^>]+>/g, " "));
}

function tag(block: string, name: string) {
  const match = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)<\\/${name}>`, "i"));
  return match ? decodeXml(match[1]) : "";
}

function toNumber(value: string) {
  const normalized = String(value || "").replace(/\s/g, "").replace(",", ".");
  const number = Number(normalized);
  return Number.isFinite(number) ? number : 0;
}

function parseReviewsXml(xml: string): HeurekaReview[] {
  const blocks = [...String(xml || "").matchAll(/<review\b[^>]*>([\s\S]*?)<\/review>/gi)].map((match) => match[1]);

  return blocks
    .map((block) => {
      const rating = toNumber(tag(block, "total_rating") || tag(block, "rating") || tag(block, "score"));
      const recommendsText = (tag(block, "recommends") || tag(block, "recommend") || "").toLowerCase();
      const recommends = recommendsText ? ["1", "true", "yes", "ano", "áno"].includes(recommendsText) : null;

      return {
        author: tag(block, "name") || tag(block, "author") || "Overený zákazník",
        summary: tag(block, "summary") || tag(block, "text") || tag(block, "description"),
        pros: tag(block, "pros"),
        cons: tag(block, "cons"),
        rating: rating > 0 ? Math.min(5, rating) : 5,
        recommends,
        createdAt: tag(block, "created") || tag(block, "unix_timestamp") || tag(block, "date"),
      } satisfies HeurekaReview;
    })
    .filter((review) => review.summary || review.pros || review.cons)
    .slice(0, 3);
}

function parsePublicReviews(html: string): HeurekaReview[] {
  const blocks = [...String(html || "").matchAll(/<li[^>]*class="[^"]*\bc-post\b[^"]*"[^>]*>([\s\S]*?)(?=<li[^>]*class="[^"]*\bc-post\b[^"]*"|$)/gi)]
    .map((match) => match[1]);

  return blocks
    .map((block) => {
      const authorMatch = block.match(/class="c-post__author"[^>]*>([\s\S]*?)<\/p>/i);
      const summaryMatch = block.match(/class="c-post__summary"[^>]*>([\s\S]*?)<\/p>/i);
      const prosMatch = block.match(/class="c-attributes-list__item"[^>]*>([\s\S]*?)<\/li>/i);
      const timeMatch = block.match(/class="c-post__publish-time"[^>]*datetime="([^"]+)"[^>]*>([\s\S]*?)<\/time>/i);
      const ratingMatch = block.match(/class="c-rating-widget"[^>]*data-rating="([0-9.]+)"/i);

      const rawAuthor = htmlText(authorMatch?.[1] || "");
      const author = rawAuthor
        .replace(/\s*-?\s*Overený nákup.*$/i, "")
        .trim() || "Overený zákazník";
      const summary = htmlText(summaryMatch?.[1] || prosMatch?.[1] || "");
      const ratingValue = toNumber(ratingMatch?.[1] || "");

      return {
        author,
        summary,
        pros: "",
        cons: "",
        rating: ratingValue > 0 ? Math.min(5, ratingValue / 2) : 5,
        recommends: /c-post__recommendation/i.test(block) ? true : null,
        createdAt: String(timeMatch?.[1] || htmlText(timeMatch?.[2] || "")),
      } satisfies HeurekaReview;
    })
    .filter((review) => review.summary)
    .slice(0, 3);
}

class HeurekaHttpError extends Error {
  readonly status: number;
  constructor(status: number) { super("Heureka HTTP error"); this.status = status; }
}

async function fetchText(url: string, timeoutMs = 8000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      ...(url === HEUREKA_WIDGET_URL ? { redirect: "error" as const } : {}),
      headers: {
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "User-Agent": "ToneryMaxim Heureka widget/1.0",
      },
    });
    if (!response.ok) throw new HeurekaHttpError(response.status);
    // Keep timeout active while the response body is downloading, too.
    return await response.text();
  } finally { clearTimeout(timeout); }
}

async function fetchPublicProfile() {
  const attempts: string[] = [];
  let html = "";
  // Prefer the official shop certificate's dedicated embed endpoint over a
  // general public review page. The export request remains independent.
  const sources = [
    { url: HEUREKA_WIDGET_URL, parse: parseHeurekaWidget, diagnostic: "verified-widget", timeout: 8000, prefix: "widget-" },
    { url: HEUREKA_PROFILE_URL, parse: parseHeurekaProfile, diagnostic: "verified-primary", timeout: 4000, prefix: "" },
    { url: HEUREKA_PROFILE_ALTERNATIVE, parse: parseHeurekaProfile, diagnostic: "verified-alternative", timeout: 4000, prefix: "" },
  ];
  for (const source of sources) {
    try {
      const responseHtml = await fetchText(source.url, source.timeout);
      if (source.url !== HEUREKA_WIDGET_URL) html = responseHtml;
      const profile = source.parse(responseHtml);
      if (profile) return { profile, html, diagnostic: source.diagnostic };
      attempts.push(source.prefix + "incomplete-profile");
    } catch (error) {
      attempts.push(source.prefix + (error instanceof HeurekaHttpError ? "http-" + error.status
        : error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError") ? "timeout" : "network-error"));
    }
  }
  return { profile: null, html, diagnostic: attempts.join(",") };
}

async function loadHeureka(): Promise<HeurekaStats> {
  const key = getHeurekaKey();
  await loadStoredProfile();
  const [xmlResult, publicResult] = await Promise.allSettled([
    key
      ? fetchText(`https://www.heureka.sk/direct/dotaznik/export-review.php?key=${encodeURIComponent(key)}`)
      : Promise.resolve(""),
    fetchPublicProfile(),
  ]);

  const xml = xmlResult.status === "fulfilled" ? xmlResult.value : "";
  const publicData = publicResult.status === "fulfilled" ? publicResult.value : { profile: null, html: "", diagnostic: "network-error" };
  const html = publicData.html;
  if (publicData.profile) {
    lastProfile = publicData.profile;
    await saveProfile(lastProfile);
  }
  const profile = validProfile(lastProfile) ? lastProfile : null;

  const xmlReviews = parseReviewsXml(xml);
  const publicReviews = parsePublicReviews(html);
  const reviews = xmlReviews.length ? xmlReviews : publicReviews;
  const ratings = [...xml.matchAll(/<review\b[^>]*>([\s\S]*?)<\/review>/gi)]
    .map(([, review]) => toNumber(tag(review, "total_rating")))
    .filter((rating) => rating >= 0.5 && rating <= 5);
  const exportSample = ratings.length
    ? { rating: ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length, count: ratings.length }
    : null;
  if (!exportSample && !profile && !reviews.length) {
    throw new Error("Heureka neposkytla overiteľné údaje.");
  }

  return {
    ok: true,
    source: "heureka",
    ...profileFields(profile, publicData.profile ? "live" : "cached", publicData.diagnostic),
    reviews,
    exportSample,
    updatedAt: new Date().toISOString(),
  };
}

// Rendering a product must never wait for a third-party request.
export function refreshHeureka(): Promise<HeurekaStats> {
  if (pending) return pending;
  if (Date.now() < nextRefresh) {
    const cached = cachedResult();
    return cached ? Promise.resolve(cached) : Promise.reject(new Error("Heureka je dočasne nedostupná."));
  }
  pending = loadHeureka().then((data) => {
    lastResult = data;
    nextRefresh = Date.now() + (data.profileStatus === "live" ? 30 : 5) * 60_000;
    return data;
  }).catch((error) => {
    nextRefresh = Date.now() + 5 * 60_000;
    const cached = cachedResult();
    if (cached) return cached;
    throw error;
  }).finally(() => { pending = null; });
  return pending;
}

export function cachedHeureka() {
  if (!pending && Date.now() >= nextRefresh) void refreshHeureka().catch(() => {});
  return cachedResult();
}
