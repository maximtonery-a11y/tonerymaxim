import { statutoryClaimConfirmation } from "./consumer-defects-copy.ts";
import { join } from "node:path";
import { readdir } from "node:fs/promises";
import { sendMail } from "./mail";
import { TM_DATA_ROOT, readSignedJson, writeSignedJson } from './secure-persistence';

export type CustomerCareKind = "reklamacia" | "odstupenie";

const STORE_DIR = join(TM_DATA_ROOT, 'customer-care');

function clean(value: unknown, max = 2000): string {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

export function sanitizeCustomerCarePayload(input: Record<string, unknown>) {
  return {
    orderNumber: clean(input.orderNumber, 80),
    email: clean(input.email, 180).toLowerCase(),
    name: clean(input.name, 180),
    phone: clean(input.phone, 80),
    product: clean(input.product, 500),
    reason: clean(input.reason, 300),
    message: clean(input.message, 3000),
    iban: clean(input.iban, 80),
    address: clean(input.address, 800),
    products: clean(input.products, 2000),
    receivedAt: clean(input.receivedAt, 80),
  };
}

export function validateCustomerCarePayload(kind: CustomerCareKind, payload: ReturnType<typeof sanitizeCustomerCarePayload>) {
  if (!payload.orderNumber) return "Vyplňte číslo objednávky.";
  if (!/^\S+@\S+\.\S+$/.test(payload.email)) return "Vyplňte platný e-mail.";
  if (!payload.name) return "Vyplňte meno a priezvisko.";

  if (kind === "reklamacia") {
    if (!payload.product) return "Vyplňte reklamovaný produkt.";
    if (!payload.reason) return "Vyberte dôvod reklamácie.";
    if (!payload.message) return "Popíšte problém s produktom.";
  }

  if (kind === "odstupenie") {
    if (!payload.address) return "Vyplňte adresu kupujúceho.";
    if (!payload.products) return "Vyplňte produkty, ktorých sa odstúpenie týka.";
  }

  return "";
}

export function createCaseNumber(kind: CustomerCareKind) {
  const prefix = kind === "reklamacia" ? "R" : "O";
  const now = new Date();
  const stamp = now.toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
  const random = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}${stamp}-${random}`;
}

export async function saveCustomerCareCase(kind: CustomerCareKind, payload: ReturnType<typeof sanitizeCustomerCarePayload>, requestMeta: Record<string, string> = {}) {
  const caseNumber = createCaseNumber(kind);
  const record = {
    kind,
    caseNumber,
    status: "received",
    delivery: { customer: false, admin: false, attempts: 0 },
    createdAt: new Date().toISOString(),
    payload,
    requestMeta,
  };
  await writeSignedJson(join(STORE_DIR, `${caseNumber}.json`), record);
  return record;
}

export function customerCareAdminEmail() {
  return "info@tonerymaxim.sk";
}

export function buildCustomerCareText(kind: CustomerCareKind, caseNumber: string, payload: ReturnType<typeof sanitizeCustomerCarePayload>) {
  const title = kind === "reklamacia" ? "Reklamácia" : "Odstúpenie od zmluvy";
  const rows = [
    `${title}: ${caseNumber}`,
    `Objednávka: ${payload.orderNumber}`,
    `Meno: ${payload.name}`,
    `E-mail: ${payload.email}`,
    `Telefón: ${payload.phone || "-"}`,
    payload.product ? `Produkt: ${payload.product}` : "",
    payload.reason ? `Dôvod: ${payload.reason}` : "",
    payload.products ? `Produkty: ${payload.products}` : "",
    payload.iban ? `IBAN: ${payload.iban}` : "",
    payload.address ? `Adresa: ${payload.address}` : "",
    payload.receivedAt ? `Dátum prevzatia: ${payload.receivedAt}` : "",
    payload.message ? `Popis: ${payload.message}` : "",
  ].filter(Boolean);
  return rows.join("\n");
}

export function buildCustomerCareHtml(kind: CustomerCareKind, caseNumber: string, payload: ReturnType<typeof sanitizeCustomerCarePayload>) {
  const title = kind === "reklamacia" ? "Reklamácia bola prijatá" : "Odstúpenie od zmluvy bolo prijaté";
  const label = kind === "reklamacia" ? "Reklamácia" : "Odstúpenie";
  const row = (name: string, value: string) => value ? `<tr><td style="padding:8px 0;color:#64748b;border-bottom:1px solid #e6edf5">${escapeHtml(name)}</td><td style="padding:8px 0;text-align:right;border-bottom:1px solid #e6edf5"><strong>${escapeHtml(value)}</strong></td></tr>` : "";
  return `
  <div style="font-family:Arial,sans-serif;line-height:1.55;color:#061735;max-width:680px;margin:0 auto;padding:24px">
    <div style="font-size:13px;color:#1d6cf2;font-weight:800;margin-bottom:8px">ToneryMAXIM.sk</div>
    <h1 style="font-size:26px;margin:0 0 12px">${escapeHtml(title)}</h1>
    <p>Dobrý deň, ${escapeHtml(payload.name)},</p>
    <p>vaše podanie sme prijali a budeme ho spracovávať čo najskôr.</p>
    <table style="width:100%;border-collapse:collapse;margin:18px 0">
      ${row("Číslo prípadu", caseNumber)}
      ${row("Typ", label)}
      ${row("Objednávka", payload.orderNumber)}
      ${row("Produkt", payload.product)}
      ${row("Dôvod", payload.reason)}
      ${row("IBAN", payload.iban)}
    </table>
    <p style="color:#64748b">Ak potrebujete doplniť fotografie alebo dokumenty, odpovedzte na tento e-mail.</p>
    <p>ToneryMAXIM.sk<br><a href="mailto:info@tonerymaxim.sk">info@tonerymaxim.sk</a><br><a href="tel:+421917859206">+421917859206</a></p>
  </div>`;
}

export function escapeHtml(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

type CareRecord = Awaited<ReturnType<typeof saveCustomerCareCase>>;
const inflight = new Set<string>();

/** Saved first; delivery is attempted independently for each recipient. */
export async function deliverCustomerCareCase(record: CareRecord): Promise<{ customer: boolean; admin: boolean }> {
  if (inflight.has(record.caseNumber)) return { customer: Boolean(record.delivery?.customer), admin: Boolean(record.delivery?.admin) };
  inflight.add(record.caseNumber);
  try {
    const file = join(STORE_DIR, record.caseNumber + ".json");
    const persisted = await readSignedJson<CareRecord>(file);
    if (!persisted) throw new Error("Customer care record missing or invalid");
    const state = persisted.delivery || { customer: false, admin: false, attempts: 0 };
    const submissionDate = new Intl.DateTimeFormat("sk-SK", { dateStyle: "medium", timeStyle: "medium", timeZone: "Europe/Bratislava" }).format(new Date(persisted.createdAt));
    const content = buildCustomerCareText(persisted.kind, persisted.caseNumber, persisted.payload) + (persisted.kind === "reklamacia" ? "\n\n" + statutoryClaimConfirmation(persisted.createdAt) : "");
    const text = `${content}\nDátum a čas doručenia podania: ${submissionDate}\n`;
    const html = buildCustomerCareHtml(persisted.kind, persisted.caseNumber, persisted.payload)
      + `<div style="font-family:Arial,sans-serif;max-width:680px;margin:0 auto;padding:0 24px 24px"><p><strong>Dátum a čas prijatia:</strong> ${escapeHtml(submissionDate)}</p><h2 style="font-size:17px">Obsah podania</h2><pre style="white-space:pre-wrap;font:13px/1.6 Arial,sans-serif;background:#f5f8fd;padding:14px;border-radius:12px">${escapeHtml(content)}</pre></div>`;
    const label = persisted.kind === "reklamacia" ? "Reklamácia" : "Odstúpenie";
    const tasks: Array<Promise<void>> = [];
    if (!state.customer) tasks.push(sendMail({ to: persisted.payload.email, subject: `${label} ${persisted.caseNumber} bolo prijaté | ToneryMAXIM.sk`, text, html }).then(() => { state.customer = true; }).catch(e => console.error("[TM care] customer delivery failed", persisted.caseNumber, String(e?.message || e))));
    if (!state.admin) tasks.push(sendMail({ to: customerCareAdminEmail(), subject: `Nové podanie ${label} ${persisted.caseNumber}`, text, html, replyTo: persisted.payload.email }).then(() => { state.admin = true; }).catch(e => console.error("[TM care] admin delivery failed", persisted.caseNumber, String(e?.message || e))));
    await Promise.all(tasks);
    state.attempts += 1;
    persisted.delivery = state;
    await writeSignedJson(file, persisted);
    return { customer: state.customer, admin: state.admin };
  } finally {
    inflight.delete(record.caseNumber);
  }
}

let careWorkerStarted = false;
export function ensureCustomerCareDeliveryWorkerStarted(): void {
  if (careWorkerStarted) return;
  careWorkerStarted = true;
  const scan = async () => {
    // Claims have their own outbox. A failure cannot stop legacy withdrawals.
    if (process.env.TM_DISABLE_BACKGROUND_WORKERS !== '1') {
      void import('./online-claims').then(({ retryOnlineClaims }) => retryOnlineClaims())
        .catch(() => console.error('[TM claims] outbox scan pending'));
    }
    let names: string[] = [];
    try { names = await readdir(STORE_DIR); } catch (e: any) { if (e?.code !== "ENOENT") console.error("[TM care] scan failed", e); return; }
    for (const name of names.filter(n => /^[RO][0-9A-Z-]+\.json$/.test(n)).slice(-1000)) {
      const record = await readSignedJson<CareRecord>(join(STORE_DIR, name));
      if (!record || !record.delivery || (record.delivery.customer && record.delivery.admin)) continue;
      try { await deliverCustomerCareCase(record); } catch (e) { console.error("[TM care] retry failed", name, e); }
    }
  };
  setTimeout(() => { void scan(); }, 10_000).unref?.();
  setInterval(() => { void scan(); }, 15 * 60_000).unref?.();
}
