/** A missing or malformed new-format preference never means approval. */
export const HEUREKA_PREFERENCE_VERSION = "2026-12-28-optout-v1";
export type HeurekaPreference = {
  version: typeof HEUREKA_PREFERENCE_VERSION;
  refused: boolean;
  recordedAt: string;
};
type PreferenceSource = { heurekaConsent?: boolean; heurekaPreference?: HeurekaPreference };

export function parseHeurekaPreference(raw: unknown, now = new Date()): HeurekaPreference | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const value = raw as Record<string, unknown>;
  if (value.version !== HEUREKA_PREFERENCE_VERSION || typeof value.refused !== "boolean") return undefined;
  return { version: HEUREKA_PREFERENCE_VERSION, refused: value.refused, recordedAt: now.toISOString() };
}

export function validHeurekaPreference(value: unknown): value is HeurekaPreference {
  if (!value || typeof value !== "object") return false;
  const p = value as Record<string, unknown>;
  return p.version === HEUREKA_PREFERENCE_VERSION && typeof p.refused === "boolean" &&
    typeof p.recordedAt === "string" && Number.isFinite(Date.parse(p.recordedAt));
}

export function heurekaPermission(source: PreferenceSource, optOutReady: boolean, now = Date.now()) {
  if (source.heurekaPreference !== undefined) {
    if (!validHeurekaPreference(source.heurekaPreference) || source.heurekaPreference.refused) return false;
    const age = now - Date.parse(source.heurekaPreference.recordedAt);
    return optOutReady && age >= 0 && age < 365 * 86400000;
  }
  return source.heurekaConsent === true;
}

export function mayAttemptHeureka(source: PreferenceSource) {
  return source.heurekaPreference !== undefined || source.heurekaConsent === true;
}
