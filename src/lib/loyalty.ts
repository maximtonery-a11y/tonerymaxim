import { getCustomerMeta, getWooCustomerById, getWooCustomerOrders, parseJsonMeta, updateWooCustomer, wooRequest } from "./woo-client";
import { isLoyaltyCreditStatus } from "./order-statuses";
import { earnedPaperPacks } from "./loyalty-rules";
import { tmOrderNumber } from './order-display';
import { getAccountOrderNumbers } from "./account-orders";
import { mkdir, writeFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { TM_DATA_ROOT, readSignedJson, writeSignedJson } from "./secure-persistence";
import { reviewBuyer } from "./review-invitations";
import type { WooCustomer, WooOrder } from "./woo-client";
export { earnedPaperPacks } from "./loyalty-rules";

export const LOYALTY_META_POINTS = "tm_loyalty_points";
export const LOYALTY_META_HISTORY = "tm_loyalty_history";
export const LOYALTY_META_CREDITED = "tm_loyalty_credited_orders";
export const LOYALTY_META_USED = "tm_loyalty_used_orders";
export const LOYALTY_META_LIFETIME = "tm_loyalty_lifetime_points";
export const LOYALTY_META_PAPER_CLAIMED = "tm_loyalty_paper_claimed_packs";
export const LOYALTY_META_PAPER_ORDERS = "tm_loyalty_paper_reward_orders";
export const LOYALTY_PAPER_PRODUCT_SKU = "9999999999999";
export const LOYALTY_PAPER_REWARD_SKU = "TM-LOYALTY-PAPER-REWARD";
export const LOYALTY_PAPER_PRICE = 0.01;
const paperRewardClaimLocks = new Map<number, Promise<void>>();
const pointsLocks = new Map<number, Promise<void>>();
async function withPointsLock<T>(customerId: number, run: () => Promise<T>): Promise<T> {
  const previous = pointsLocks.get(customerId) || Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>(resolve => { release = resolve; });
  pointsLocks.set(customerId, current);
  await previous.catch(() => {});
  try { return await run(); }
  finally { release(); if (pointsLocks.get(customerId) === current) pointsLocks.delete(customerId); }
}
export const REVIEW_REWARD_POINTS = 50;
const reviewPointsTitle = "Odmena za hodnotenie produktov";
export type ReviewReward = "credited" | "pending";
// One permanent claim per order, even after restart or an uncertain Woo reply.
// A failed/partial write must be reconciled, never incremented a second time.
type RewardClaim = { customerId: number; buyer: string; state: "ready" | "attempted" | "credited"; points?: number; lifetime?: number };
const claimsDir = join(TM_DATA_ROOT, "review-reward-claims");
const pendingDir = (customerId: number) => join(TM_DATA_ROOT, "review-reward-pending", String(customerId));
export async function creditReviewReward(customerId: number, orderId: number, email: string): Promise<ReviewReward> {
  if (![customerId, orderId].every(n => Number.isSafeInteger(n) && n > 0)) return "pending";
  const buyer = reviewBuyer(email);
  return withPointsLock(customerId, async () => {
    try {
      await mkdir(claimsDir, { recursive: true, mode: 0o700 });
      const path = join(claimsDir, String(orderId) + ".json");
      // Record the entitlement before any Woo request. A ready claim can be
      // retried safely; a damaged or attempted claim cannot be incremented.
      try {
        await writeFile(path, "reserved", { flag: "wx", mode: 0o600 });
        await writeSignedJson<RewardClaim>(path, { customerId, buyer, state: "ready" });
      } catch (e: any) { if (e.code !== "EEXIST") throw e; }
      const claim = await readSignedJson<RewardClaim>(path);
      if (claim?.customerId !== customerId || claim.buyer !== buyer) return "pending";
      if (claim.state !== "credited") {
        await mkdir(pendingDir(customerId), { recursive: true, mode: 0o700 });
        await writeSignedJson(join(pendingDir(customerId), orderId + ".json"), { orderId });
      }
      return await applyReviewReward(customerId, orderId, claim);
    } catch { console.warn("Review reward requires reconciliation"); return "pending"; }
  });
}
async function applyReviewReward(customerId: number, orderId: number, claim: RewardClaim): Promise<ReviewReward> {
  const path = join(claimsDir, orderId + ".json"), pending = join(pendingDir(customerId), orderId + ".json");
  const marker = "review:" + orderId;
  const customer = await wooRequest<WooCustomer>(`/customers/${customerId}`, { cache: "no-store" });
  if (customer?.id !== customerId || !customer.email || reviewBuyer(customer.email) !== claim.buyer) return "pending";
  const rawCredits = getCustomerMeta(customer, LOYALTY_META_CREDITED);
  const rawHistory = getCustomerMeta(customer, LOYALTY_META_HISTORY);
  const credited = rawCredits == null || rawCredits === "" ? [] : parseJsonMeta<string[] | null>(rawCredits, null);
  const history = rawHistory == null || rawHistory === "" ? [] : parseJsonMeta<LoyaltyHistoryItem[] | null>(rawHistory, null);
  const points = Number(getCustomerMeta(customer, LOYALTY_META_POINTS) ?? 0);
  const storedLifetime = Number(getCustomerMeta(customer, LOYALTY_META_LIFETIME) ?? 0);
  if (!Array.isArray(credited) || !Array.isArray(history) || ![points, storedLifetime].every(n => Number.isSafeInteger(n) && n >= 0)) return "pending";
  const hasMarker = credited.map(String).includes(marker);
  const confirm = async (target: RewardClaim) => {
    await writeSignedJson(path, { ...target, state: "credited" });
    await rm(pending, { force: true });
    return "credited" as const;
  };
  if (claim.state === "credited") {
    if (!hasMarker) return "pending";
    await rm(pending, { force: true });
    return "credited";
  }
  if (claim.state === "attempted") {
    return hasMarker && points === claim.points && storedLifetime === claim.lifetime && history.some(h => h.title === reviewPointsTitle && h.orderId === orderId && h.points === REVIEW_REWARD_POINTS) ? confirm(claim) : "pending";
  }
  if (claim.state !== "ready" || hasMarker) return "pending";
  const lifetime = Math.max(storedLifetime, history.reduce((sum,h) => sum + Math.max(0,Number(h?.points || 0)),0)) + REVIEW_REWARD_POINTS;
  const target = points + REVIEW_REWARD_POINTS;
  if (![target,lifetime].every(Number.isSafeInteger)) return "pending";
  // Permanent, atomic attempt fence across processes. If Woo commits partially
  // or the connection is lost, no second credit is issued without reconciliation.
  try { await writeFile(path + ".attempt", "1", { flag: "wx", mode: 0o600 }); }
  catch (e: any) { if (e.code === "EEXIST") return "pending"; throw e; }
  const plan: RewardClaim = { ...claim, state: "attempted", points: target, lifetime };
  await writeSignedJson(path, plan);
  const item: LoyaltyHistoryItem = { date: todaySk(), title: reviewPointsTitle, points: REVIEW_REWARD_POINTS, orderId };
  const updated = await updateWooCustomer(customerId, { meta_data: [
    { key: LOYALTY_META_POINTS, value: String(target) },
    { key: LOYALTY_META_HISTORY, value: JSON.stringify([item, ...history].slice(0,100)) },
    { key: LOYALTY_META_CREDITED, value: JSON.stringify([...credited, marker]) },
    { key: LOYALTY_META_LIFETIME, value: String(lifetime) },
  ] });
  const verifyCredits = parseJsonMeta<string[]>(getCustomerMeta(updated, LOYALTY_META_CREDITED), []);
  const verifyHistory = parseJsonMeta<LoyaltyHistoryItem[]>(getCustomerMeta(updated, LOYALTY_META_HISTORY), []);
  if (updated?.id !== customerId || Number(getCustomerMeta(updated, LOYALTY_META_POINTS)) !== target || Number(getCustomerMeta(updated, LOYALTY_META_LIFETIME)) !== lifetime || !verifyCredits.includes(marker) || !verifyHistory.some(h => h.title === reviewPointsTitle && h.orderId === orderId && h.points === REVIEW_REWARD_POINTS)) return "pending";
  return confirm(plan);
}
// Check unresolved receipts only from the account's explicit loyalty view, not
// while a guest/customer is placing an order. No customer contacts are retained.
async function reconcileReviewRewards(customerId: number) {
  const folder = pendingDir(customerId);
  const names = await readdir(folder).catch((e:any)=> { if(e.code==="ENOENT") return []; throw e; });
  for (const name of names.filter(n=>/^[1-9]\d{0,14}\.json$/.test(n)).slice(0,5)) {
    try {
      const orderId = Number(name.slice(0,-5));
      const index = await readSignedJson<{orderId:number}>(join(folder,name));
      const claim = await readSignedJson<RewardClaim>(join(claimsDir,name));
      if(index?.orderId===orderId && claim?.customerId===customerId) await withPointsLock(customerId,async()=>{
        const current = await readSignedJson<RewardClaim>(join(claimsDir,name));
        if(current?.customerId===customerId) await applyReviewReward(customerId,orderId,current);
      });
    } catch { console.warn("Review reward requires reconciliation"); }
  }
}


export type LoyaltyHistoryItem = {
  date: string;
  title: string;
  points: number;
  orderId?: number;
};

function todaySk() {
  return new Date().toLocaleDateString("sk-SK");
}

function moneyNumber(value: unknown) {
  const number = Number(String(value ?? "0").replace(/\s/g, "").replace("€", "").replace(",", "."));
  return Number.isFinite(number) ? Math.round(number * 100) / 100 : 0;
}

export function pointsFromGross(total: unknown) {
  return Math.max(0, Math.floor(moneyNumber(total)));
}

export function loyaltyDiscountFromPoints(points: number) {
  const value = Number(points || 0);
  if (!Number.isFinite(value) || value < 20) return 0;
  return Math.floor(value) / 100;
}

async function accountHistoryTitles(customerId: number, history: LoyaltyHistoryItem[], orders: WooOrder[]) {
  const entries = history.map(item => {
    const label = /^(Objednávka|Použitá zľava pri objednávke)(?:\s+#(\S+))?$/i.exec(item.title);
    return { item, label: label?.[1], orderId: Number(item.orderId || label?.[2]) };
  });
  const numbers = await getAccountOrderNumbers(customerId, entries.filter(entry => entry.label).map(entry => entry.orderId), orders);
  return entries.map(({ item, label, orderId }) => {
    if (!label) return item;
    const number = numbers.get(orderId);
    return { ...item, title: number ? `${label} #${number}` : label };
  });
}

export async function syncCustomerLoyaltyPoints(customerId: number, showAccountHistory = false) {
  return withPointsLock(customerId, () => syncCustomerLoyaltyPointsUnlocked(customerId, showAccountHistory));
}
async function syncCustomerLoyaltyPointsUnlocked(customerId: number, showAccountHistory = false) {
  const customer = await getWooCustomerById(customerId);
  if (!customer) return { points: 0, lifetimePoints: 0, claimedPacks: 0, history: [] as LoyaltyHistoryItem[], creditedOrders: [] as string[] };

  const currentPoints = Number(getCustomerMeta(customer, LOYALTY_META_POINTS) || 0);
  const history = parseJsonMeta<LoyaltyHistoryItem[]>(getCustomerMeta(customer, LOYALTY_META_HISTORY), []);
  const creditedOrders = parseJsonMeta<string[]>(getCustomerMeta(customer, LOYALTY_META_CREDITED), []);
  const storedLifetime = Number(getCustomerMeta(customer, LOYALTY_META_LIFETIME) || 0);
  const claimedPacks = Math.max(0, Math.floor(Number(getCustomerMeta(customer, LOYALTY_META_PAPER_CLAIMED) || 0)));
  const historyLifetime = history.reduce((sum, item) => sum + Math.max(0, Number(item?.points || 0)), 0);
  const creditedSet = new Set((creditedOrders || []).map(String));
  const orders = await getWooCustomerOrders(customerId, 100, showAccountHistory ? undefined : "id,status,total,meta_data");

  let points = Number.isFinite(currentPoints) ? currentPoints : 0;
  let lifetimePoints = Math.max(Number.isFinite(storedLifetime) ? storedLifetime : 0, historyLifetime);
  let changed = lifetimePoints > (Number.isFinite(storedLifetime) ? storedLifetime : 0);

  for (const order of orders) {
    const id = String(order.id || "");
    if (!id || creditedSet.has(id) || !isLoyaltyCreditStatus(order.status)) continue;
    const add = pointsFromGross(order.total);
    if (add <= 0) continue;
    points += add;
    lifetimePoints += add;
    creditedSet.add(id);
    const number = tmOrderNumber(order);
    history.unshift({
      date: todaySk(),
      title: number ? `Objednávka #${number}` : "Objednávka",
      points: add,
      orderId: Number(order.id),
    });
    changed = true;
  }

  if (changed) {
    await updateWooCustomer(customerId, {
      meta_data: [
        { key: LOYALTY_META_POINTS, value: String(points) },
        { key: LOYALTY_META_HISTORY, value: JSON.stringify(history.slice(0, 100)) },
        { key: LOYALTY_META_CREDITED, value: JSON.stringify([...creditedSet]) },
        { key: LOYALTY_META_LIFETIME, value: String(lifetimePoints) },
      ],
    });
  }

  const recentHistory = history.slice(0, 100);
  return { points, lifetimePoints, claimedPacks, history: showAccountHistory ? await accountHistoryTitles(customerId, recentHistory, orders) : recentHistory, creditedOrders: [...creditedSet] };
}

export async function getCustomerLoyalty(customerId: number, { showAccountHistory = false } = {}) {
  if (showAccountHistory) await reconcileReviewRewards(customerId).catch(() => console.warn("Review reward reconciliation unavailable"));
  const synced = await syncCustomerLoyaltyPoints(customerId, showAccountHistory);
  const paper = earnedPaperPacks(synced.lifetimePoints);
  return {
    ...synced,
    discountValue: loyaltyDiscountFromPoints(synced.points),
    paperReward: {
      ...paper,
      claimedPacks: synced.claimedPacks,
      availablePacks: Math.max(0, paper.earnedPacks - synced.claimedPacks),
      sku: LOYALTY_PAPER_REWARD_SKU,
      price: LOYALTY_PAPER_PRICE,
      name: "Vernostná odmena – Kancelársky papier A4, 80 g, 500 hárkov",
    },
  };
}

async function claimPaperRewardUnlocked(customerId: number, orderId: number | string, packs: number) {
  const requested = Math.max(0, Math.floor(Number(packs) || 0));
  if (!customerId || !orderId || requested < 1) return { claimed: 0 };
  const loyalty = await getCustomerLoyalty(customerId);
  const customer = await getWooCustomerById(customerId);
  if (!customer) return { claimed: 0 };
  const orders = parseJsonMeta<Array<{ orderId: string; packs: number }>>(getCustomerMeta(customer, LOYALTY_META_PAPER_ORDERS), []);
  const key = String(orderId);
  const existing = orders.find((item) => String(item?.orderId) === key);
  if (existing) return { claimed: Math.max(0, Math.floor(Number(existing.packs) || 0)), alreadyClaimed: true };
  const claimed = Math.min(requested, loyalty.paperReward.availablePacks);
  if (claimed < 1) return { claimed: 0 };
  const claimedPacks = loyalty.paperReward.claimedPacks + claimed;
  await updateWooCustomer(customerId, { meta_data: [
    { key: LOYALTY_META_PAPER_CLAIMED, value: String(claimedPacks) },
    { key: LOYALTY_META_PAPER_ORDERS, value: JSON.stringify([{ orderId: key, packs: claimed }, ...orders].slice(0, 100)) },
  ] });
  return { claimed, alreadyClaimed: false };
}

export async function claimPaperReward(customerId: number, orderId: number | string, packs: number) {
  const key = Math.max(0, Math.floor(Number(customerId) || 0));
  if (!key) return { claimed: 0 };

  const previous = paperRewardClaimLocks.get(key) || Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => { release = resolve; });
  paperRewardClaimLocks.set(key, current);

  await previous.catch(() => {});
  try {
    return await claimPaperRewardUnlocked(key, orderId, packs);
  } finally {
    release();
    if (paperRewardClaimLocks.get(key) === current) paperRewardClaimLocks.delete(key);
  }
}

export async function reserveLoyaltyDiscount(customerId: number, orderId: number | string, requestedEuro: unknown) {
  return withPointsLock(customerId, () => reserveLoyaltyDiscountUnlocked(customerId, orderId, requestedEuro));
}
async function reserveLoyaltyDiscountUnlocked(customerId: number, orderId: number | string, requestedEuro: unknown) {
  const requested = Math.max(0, Math.round(moneyNumber(requestedEuro) * 100) / 100);
  if (!customerId || requested < 0.2) return { discount: 0, pointsUsed: 0 };

  const synced = await syncCustomerLoyaltyPointsUnlocked(customerId);
  const maxDiscount = loyaltyDiscountFromPoints(synced.points);
  const discount = Math.round(Math.min(requested, maxDiscount) * 100) / 100;
  if (discount < 0.2) return { discount: 0, pointsUsed: 0 };

  const pointsUsed = Math.min(synced.points, Math.round(discount * 100));
  const remaining = Math.max(0, synced.points - pointsUsed);
  const history = [
    {
      date: todaySk(),
      title: `Použitá zľava pri objednávke #${orderId}`,
      points: -pointsUsed,
      orderId: Number(orderId) || undefined,
    },
    ...(synced.history || []),
  ];

  await updateWooCustomer(customerId, {
    meta_data: [
      { key: LOYALTY_META_POINTS, value: String(remaining) },
      { key: LOYALTY_META_HISTORY, value: JSON.stringify(history.slice(0, 100)) },
    ],
  });

  return { discount, pointsUsed };
}

