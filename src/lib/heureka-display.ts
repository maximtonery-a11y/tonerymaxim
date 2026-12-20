import type { HeurekaStats } from "./heureka-reviews";
import { PROFILE_MAX_AGE } from "./heureka-profile.ts";

export function heurekaDisplay(data: HeurekaStats | null, now = Date.now()) {
  const timestamp = Date.parse(data?.profileVerifiedAt || "");
  const profile = Number(data?.averageRating) > 0 && Number(data?.reviewCount) > 0
    && Number.isFinite(timestamp) && timestamp <= now && now - timestamp < PROFILE_MAX_AGE;
  const rating = profile ? data!.averageRating : data?.exportSample?.rating;
  const count = profile ? data?.reviewCount : data?.exportSample?.count;
  const number = count ? count.toLocaleString("sk-SK") : "";
  const sample = Boolean(!profile && rating);
  const stale = profile && (data?.profileStatus !== "live" || now - timestamp >= 30 * 60_000);
  const date = stale ? new Intl.DateTimeFormat("sk-SK", {timeZone: "Europe/Bratislava", day: "numeric", month: "numeric", year: "numeric"}).format(timestamp) : "";
  return {
    score: rating ? rating.toLocaleString("sk-SK", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "/5" : "Heureka",
    detail: sample ? "Heureka · vzorka " + number + " recenzií" : stale ? number + " recenzií · stav " + date : number ? "Recenzie obchodu (" + number + ")" : "Recenzie obchodu",
    stars: rating ? "★".repeat(Math.round(rating)) + "☆".repeat(5 - Math.round(rating)) : "",
    recommendation: profile && data?.recommendationPercent ? data.recommendationPercent + " % odporúča" : "",
  };
}
