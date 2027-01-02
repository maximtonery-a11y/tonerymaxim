// The storefront no longer schedules or sends invitations. Only checkout
// provenance, objections and the restricted order adapter live here.
import { createHmac } from "node:crypto";
import { mkdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { persistenceSecret, TM_DATA_ROOT } from "./secure-persistence.ts";
import {
  address,
  isShipped,
  validEmail,
  type Purchase,
} from "./review-policy.ts";
import { authSecret } from "./runtime-secret.ts";
import { normalizeOrderStatus } from "./order-statuses.ts";

export type ReviewChoice = { at: string; declined: boolean };
const proof = (s: string) =>
  createHmac("sha256", persistenceSecret())
    .update("reviews/v2|" + s)
    .digest("hex");
function blockPath(email: string) {
  return join(
    TM_DATA_ROOT,
    "review-preferences",
    "products",
    "blocked",
    proof(email.trim().toLowerCase()),
  );
}
export async function rememberReviewObjection(email: string) {
  try {
    if (validEmail(email))
      await mkdir(blockPath(email), { recursive: true, mode: 0o700 });
  } catch {
    console.error("Product review objection store unavailable");
  }
}
export async function exists(file: string) {
  try {
    await stat(file);
    return true;
  } catch (e: any) {
    if (e.code === "ENOENT") return false;
    throw e;
  }
}
// Same pseudonymous buyer identity as the signed reservation. Retain the
// objection independently of the review worker and even after order expiry.
export function reviewBuyer(email: string) {
  return createHmac("sha256", authSecret()).update("review-lock|buyer:" + email.trim().toLowerCase()).digest("hex");
}
function buyerBlockPath(buyer: string) {
  if (!/^[a-f0-9]{64}$/.test(buyer)) throw Error("Invalid review buyer");
  return join(TM_DATA_ROOT, "review-preferences", "products", "buyer-blocked", buyer);
}
export async function rememberReviewBuyerObjection(buyer: string) {
  await mkdir(buyerBlockPath(buyer), { recursive: true, mode: 0o700 });
  return await exists(buyerBlockPath(buyer));
}
function manualBlockPath(email: string) {
  return join(TM_DATA_ROOT, "review-preferences", "products", "manual-blocked", proof(email.trim().toLowerCase()));
}
export async function rememberManualReviewObjection(email: string) {
  const normalized=email.trim().toLowerCase();if(!validEmail(normalized))throw Error("Invalid email");
  await mkdir(manualBlockPath(normalized), {recursive:true,mode:0o700});
  return await exists(manualBlockPath(normalized));
}
export async function reviewObjectionInfo(email: string) {
  const legacy=createHmac("sha256",persistenceSecret()).update("tm-product-review-recipient-v1|"+email.trim().toLowerCase()).digest("hex");
  const sources: {source:string,at:number|null}[]=[];
  for(const [source,path] of [["Pokladňa",blockPath(email)],["E-mailová pozvánka",buyerBlockPath(reviewBuyer(email))],["Ručná námietka",manualBlockPath(email)],["Staršia evidencia",join(TM_DATA_ROOT,"review-preferences","products","blocked",legacy+".json")]]){
    try{const item=await stat(path);sources.push({source,at:item.birthtimeMs>0?item.birthtimeMs:null});}catch(e:any){if(e.code!=="ENOENT")throw e;}
  }
  return {blocked:sources.length>0,sources};
}
export async function reviewBlocked(email: string) {return (await reviewObjectionInfo(email)).blocked;}
// Checkout entries also persist in Woo even if filesystem writing fails.
export function recordedDecline(row: Purchase, email: string) {
  if(address(row)!==email.trim().toLowerCase())return false;
  const one=(key:string)=>{const values=row.meta_data?.filter(m=>m.key===key);return values?.length===1?String(values[0].value):"";};
  const at=one("tm_reviews_v2_at");return one("tm_reviews_v2_declined")==="1"&&Number.isFinite(Date.parse(at))&&one("tm_reviews_v2_proof")===proof([address(row),at,"1"].join("|"));
}
export function reviewMeta(choice: ReviewChoice | undefined, email: string) {
  if (!choice || !validEmail(email)) return [];
  const value = choice.declined ? "1" : "0";
  const time = choice.at;
  return [
    { key: "tm_reviews_v2_declined", value },
    { key: "tm_reviews_v2_at", value: time },
    {
      key: "tm_reviews_v2_proof",
      value: proof([email.trim().toLowerCase(), time, value].join("|")),
    },
  ];
}
export const keys =
  "tm_reviews_v2_declined,tm_reviews_v2_at,tm_reviews_v2_proof,_tm_email_queue_last_sent_status,_tm_email_queue_last_sent_at,_tm_email_queue_observed_status";
export function orderState(row: Purchase) {
  const one = (key: string) => {
    const matches = row.meta_data?.filter((m) => m.key === key);
    return matches?.length === 1 ? String(matches[0].value) : "";
  };
  const at = one("tm_reviews_v2_at");
  const choiceAt = Date.parse(at);
  const status = normalizeOrderStatus(row.status);
  const last = normalizeOrderStatus(one("_tm_email_queue_last_sent_status"));
  const observed = normalizeOrderStatus(one("_tm_email_queue_observed_status"));

  const terminal = [
    "tm-returned",
    "returned",
    "vratene",
    "vratena",
    "cancelled",
    "failed",
    "refunded",
    "trash",
  ];
  const stop =
    !!row.refunds?.length ||
    [status, last, observed].some((s) => terminal.includes(s));
  const eligible =
    Number.isFinite(choiceAt) &&
    validEmail(address(row)) &&
    one("tm_reviews_v2_declined") === "0" &&
    one("tm_reviews_v2_proof") === proof([address(row), at, "0"].join("|"));
  const shippedAt = isShipped(last)
    ? Date.parse(one("_tm_email_queue_last_sent_at"))
    : NaN;
  return {
    id: row.id,
    choiceAt,
    status:
      stop || !eligible
        ? "stop"
        : isShipped(status)
          ? "shipped"
          : status === "completed"
            ? "completed"
            : "other",
    shippedAt:
      shippedAt >= choiceAt && shippedAt <= Date.now() ? shippedAt : null,
  };
}


