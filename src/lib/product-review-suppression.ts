import { stat } from "node:fs/promises";
import { join } from "node:path";
import { TM_DATA_ROOT, persistenceSecret, readSignedJson, writeSignedJson } from "./secure-persistence.ts";
import { PRODUCT_REVIEW_CONSENT_VERSION, parseProductReviewConsent, recipientHash, unsubscribeRecipient } from "./product-review-consent.ts";

const root = join(TM_DATA_ROOT, "review-preferences", "products");
let writeFailed = false;
type Readiness = {
  version: string; verifiedAt: string; legalReviewCompleted: true;
  historicalObjectionsImported: true; soleSenderVerified: true; deliveryTestPassed: true;
};
async function readOptional<T>(path: string): Promise<T | null> {
  try { await stat(path); } catch (e: any) { if (e?.code === "ENOENT") return null; throw e; }
  const value = await readSignedJson<T>(path);
  if (!value) throw new Error("Unreadable review preference");
  return value;
}
export async function productReviewInvitationsReady() {
  if (process.env.TM_PRODUCT_REVIEW_INVITATIONS_ENABLED !== "1" ||
      process.env.TM_REVIEW_INVITATIONS === "0" || writeFailed) return false;
  try {
    const ready = await readOptional<Readiness>(join(root, "readiness.json"));
    const time = Date.parse(ready?.verifiedAt || "");
    return !!ready && ready.version === PRODUCT_REVIEW_CONSENT_VERSION &&
      Number.isFinite(time) && time <= Date.now() &&
      ready.legalReviewCompleted === true && ready.historicalObjectionsImported === true &&
      ready.soleSenderVerified === true && ready.deliveryTestPassed === true &&
      (await stat(join(root, "blocked"))).isDirectory();
  } catch { return false; }
}
export function validUnsubscribe(token: string) {
  return unsubscribeRecipient(token, persistenceSecret());
}
export async function recordProductReviewUnsubscribe(token: string) {
  const hash = validUnsubscribe(token);
  if (!hash) return false;
  try {
    const path = join(root, "blocked", hash + ".json");
    if (!(await readOptional(path))) await writeSignedJson(path, { refused: true, recordedAt: new Date().toISOString() });
    return true;
  } catch (e) { writeFailed = true; throw e; }
}
export async function productReviewSuppressed(email: string) {
  if (!(await productReviewInvitationsReady())) return true;
  try {
    if (await readOptional(join(root, "blocked", recipientHash(email, persistenceSecret()) + ".json"))) return true;
    const newsletter = await readOptional<{ version: number; records: Array<{email:string;status:string}> }>(join(TM_DATA_ROOT, "newsletter", "subscribers.json"));
    if (!newsletter) return false;
    if (newsletter.version !== 1 || !Array.isArray(newsletter.records)) return true;
    return newsletter.records.some(r => r.email.trim().toLowerCase() === email.trim().toLowerCase() && r.status === "unsubscribed");
  } catch { return true; }
}

export async function captureProductReviewConsent(raw: unknown, email: string) {
  if ((raw as {granted?:unknown} | null)?.granted !== true) return undefined;
  try {
    if (!(await productReviewInvitationsReady())) return undefined;
    return parseProductReviewConsent(raw, email, persistenceSecret());
  } catch { return undefined; } // A preference failure must not block checkout.
}
