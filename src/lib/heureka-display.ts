import type { HeurekaStats } from "./heureka-reviews";

export function heurekaDisplay(data: HeurekaStats | null) {
  const profile = Number(data?.averageRating) > 0;
  const rating = profile ? data!.averageRating : data?.exportSample?.rating;
  const count = profile ? data?.reviewCount : data?.exportSample?.count;
  const number = count ? count.toLocaleString("sk-SK") : "";
  const sample = Boolean(!profile && rating);
  return {
    score: rating ? rating.toLocaleString("sk-SK", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "/5" : "Heureka",
    detail: sample ? "Priemer z hodnotení v exporte Heureky (" + number + ")" : number ? "Recenzie obchodu (" + number + ")" : "Recenzie obchodu",
    stars: rating ? "★".repeat(Math.round(rating)) + "☆".repeat(5 - Math.round(rating)) : "",
    recommendation: data?.recommendationPercent ? data.recommendationPercent + " % odporúča" : "",
  };
}
