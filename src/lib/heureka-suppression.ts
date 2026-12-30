import { createHmac } from "node:crypto";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { TM_DATA_ROOT, persistenceSecret, readSignedJson, writeSignedJson } from "./secure-persistence.ts";
import { HEUREKA_PREFERENCE_VERSION } from "./heureka-preference.ts";

// Kept in the private persistent data volume, never in the catalogue or Git.
const root = join(TM_DATA_ROOT, "review-preferences", "heureka");
let refusalWriteFailed = false;
const norm = (value: string) => value.trim().toLowerCase();
function key(email: string) {
  return createHmac("sha256", persistenceSecret()).update("tm-review-objection-v1|" + norm(email)).digest("hex");
}
async function readOptional<T>(path: string): Promise<T | null> {
  try {
    await stat(path);
  } catch (error: any) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
  const value = await readSignedJson<T>(path);
  if (!value) throw new Error("Review preference storage unreadable");
  return value;
}

// Deliberate second activation gate: must be provisioned only after review of
// the processor agreement, old objections, notice and legal basis.
type Readiness = {
  version: string;
  verifiedAt: string;
  historicalObjectionsImported: true;
  objectionHandlingVerified: true;
  legalReviewCompleted: true;
};
export async function heurekaOptOutReady(): Promise<boolean> {
  if (process.env.TM_HEUREKA_OPTOUT_ENABLED !== "1" || refusalWriteFailed) return false;
  try {
    const ready = await readOptional<Readiness>(join(root, "readiness.json"));
    if (!ready || !(await stat(join(root, "blocked"))).isDirectory()) return false;
    const time = Date.parse(ready.verifiedAt || "");
    return !!ready && ready.version === HEUREKA_PREFERENCE_VERSION &&
      Number.isFinite(time) && time <= Date.now() &&
      ready.historicalObjectionsImported === true && ready.objectionHandlingVerified === true &&
      ready.legalReviewCompleted === true;
  } catch { return false; }
}

export async function recordHeurekaRefusal(email: string, reason: "checkout" | "prior-objection") {
  const clean = norm(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) || clean.length > 254) throw new Error("Invalid review preference address");
  // Only ever write a refusal, never overwrite it with an implicit permission.
  try {
    const path = join(root, "blocked", key(clean) + ".json");
    if (await readOptional<{ refused: boolean }>(path)) return;
    await writeSignedJson(path, {
      refused: true, reason, recordedAt: new Date().toISOString(),
    });
  } catch (error) {
    // Stop review deliveries in this process until the fault is reconciled.
    refusalWriteFailed = true;
    throw error;
  }
}

export async function heurekaSuppressed(email: string): Promise<boolean> {
  // Any inaccessible/corrupt store is treated as an objection, not permission.
  if (refusalWriteFailed) return true;
  try {
    // Once provisioned, a lost or corrupted readiness/blocked store is not an empty list.
    const readiness = await readOptional<Readiness>(join(root, "readiness.json"));
    if (readiness && !(await stat(join(root, "blocked"))).isDirectory()) return true;
    const blocked = await readOptional<{ refused: boolean }>(join(root, "blocked", key(email) + ".json"));
    if (blocked) return true;
    const newsletter = await readOptional<{ version: number; records: Array<{ email: string; status: string }> }>(
      join(TM_DATA_ROOT, "newsletter", "subscribers.json"),
    );
    if (!newsletter) return false;
    if (newsletter.version !== 1 || !Array.isArray(newsletter.records)) return true;
    // Conservatively respect existing unsubscribes; never subscribe anyone.
    return newsletter.records.some(r => norm(r.email) === norm(email) && r.status === "unsubscribed");
  } catch { return true; }
}
