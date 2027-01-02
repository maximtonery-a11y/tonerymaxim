import { termsPdfPath, TERMS_MAXIM_VERSION, TERMS_MAXIM_V1_VERSION, TERMS_MAXIM_V2_VERSION } from "../data/vop-content.ts";
import { MAXIM_GUARANTEE_CURRENT, MAXIM_GUARANTEE_V1, MAXIM_GUARANTEE_V2, isMaximGuaranteeVersion, MAXIM_PROGRAM_LABEL } from "./maxim-guarantee-copy.ts";
import { validTmOrderNumber } from './order-display';
import { existsSync } from "node:fs";
import { checkoutGrossLines, discountedGrossLine, grossVatTotals } from './checkout-vat';
import { join } from "node:path";
import nodemailer from "nodemailer";
import { BANK_TRANSFER_DETAILS, bankTransferVariableSymbol, isBankPrepaidPayment } from "./bank-details";
import { isAwaitingBankPaymentStatus } from "./order-statuses";
import { STOREFRONT_ORIGIN } from "./storefront-url";
import { itemOrderAvailability, orderAvailabilityText, orderAvailabilityNotice } from "./order-availability";

function env(name: string): string {
  const runtimeValue = typeof process !== "undefined" ? process.env?.[name] : undefined;
  const buildValue = import.meta.env[name];
  const value = typeof runtimeValue === "string" && runtimeValue.trim() ? runtimeValue : buildValue;
  return typeof value === "string" ? value.trim() : "";
}

function boolEnv(name: string, fallback = false): boolean {
  const value = env(name).toLowerCase();
  if (!value) return fallback;
  return ["1", "true", "yes", "on"].includes(value);
}

function smtpPort(): number {
  const raw = Number(env("SMTP_PORT") || 465);
  return Number.isFinite(raw) ? raw : 465;
}

const REQUIRED_SENDER_DOMAIN = "tonerymaxim.sk";

function extractEmailAddress(value: string): string {
  const clean = String(value || "").trim();
  const angleMatch = clean.match(/<\s*([^<>\s]+@[^<>\s]+)\s*>/);
  return String(angleMatch?.[1] || clean).trim().toLowerCase();
}

export function getMailFromAddress(): string {
  const configured = env("MAIL_FROM") || env("SMTP_USER");
  const address = extractEmailAddress(configured);
  if (!address) throw new Error("Chýba MAIL_FROM alebo SMTP_USER v .env");
  if (!address.endsWith(`@${REQUIRED_SENDER_DOMAIN}`)) {
    throw new Error(`MAIL_FROM musí byť adresa na doméne @${REQUIRED_SENDER_DOMAIN}. Aktuálne je nastavené: ${address}`);
  }
  return address;
}

export function getMailFrom(): string {
  const fromEmail = getMailFromAddress();
  const fromName = env("MAIL_NAME") || "ToneryMAXIM.sk";
  return `"${fromName.replace(/"/g, "'")}" <${fromEmail}>`;
}

export function getTransporter() {
  const host = env("SMTP_HOST") || env("MAIL_HOST") || env("EMAIL_HOST");
  const user = env("SMTP_USER") || env("MAIL_USER") || env("EMAIL_USER");
  const pass = env("SMTP_PASS") || env("SMTP_PASSWORD") || env("MAIL_PASS") || env("MAIL_PASSWORD") || env("EMAIL_PASS");
  const port = smtpPort();
  const secure = boolEnv("SMTP_SECURE", port === 465);

  if (!host) throw new Error("Chýba SMTP_HOST v produkčnom runtime prostredí (podporované aj MAIL_HOST/EMAIL_HOST)");
  if (!user) throw new Error("Chýba SMTP_USER v produkčnom runtime prostredí (podporované aj MAIL_USER/EMAIL_USER)");
  if (!pass) throw new Error("Chýba SMTP_PASS v produkčnom runtime prostredí (podporované aj SMTP_PASSWORD/MAIL_PASS/MAIL_PASSWORD/EMAIL_PASS)");

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
    connectionTimeout: Math.max(5_000, Number(env("SMTP_CONNECTION_TIMEOUT_MS") || 15_000)),
    greetingTimeout: Math.max(5_000, Number(env("SMTP_GREETING_TIMEOUT_MS") || 15_000)),
    socketTimeout: Math.max(10_000, Number(env("SMTP_SOCKET_TIMEOUT_MS") || 30_000)),
  });
}

export async function sendMail(input: {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
  attachments?: Array<{ filename: string; path: string; contentType?: string }>;
  bcc?: string;
}) {
  const transporter = getTransporter();
  return transporter.sendMail({
    from: getMailFrom(),
    to: input.to,
    subject: input.subject,
    text: input.text,
    html: input.html,
    replyTo: input.replyTo || env("MAIL_REPLY_TO") || env("MAIL_FROM") || env("SMTP_USER"),
    attachments: input.attachments,
    bcc: input.bcc,
  });
}

export async function sendWelcomeEmail(input: {
  email: string;
  firstName?: string;
  siteUrl: string;
}) {
  const name = input.firstName?.trim() || "zákazník";
  const loginUrl = `${input.siteUrl.replace(/\/$/, "")}/prihlasenie`;

  const text = `Dobrý deň, ${name},\n\nvaša registrácia v ToneryMAXIM.sk bola úspešná.\n\nPrihlásenie do účtu:\n${loginUrl}\n\nV účte nájdete históriu objednávok, uložené tlačiarne a rýchle opakované objednanie.\n\nToneryMAXIM.sk`;

  const html = `
    <div style="font-family:Arial,sans-serif;line-height:1.55;color:#061735;max-width:640px;margin:0 auto;padding:24px">
      <h1 style="font-size:24px;margin:0 0 12px">Vitajte v ToneryMAXIM.sk</h1>
      <p>Dobrý deň, ${escapeHtml(name)},</p>
      <p>vaša registrácia bola úspešná.</p>
      <p><a href="${loginUrl}" style="display:inline-block;background:#061735;color:#fff;text-decoration:none;padding:12px 18px;border-radius:999px;font-weight:700">Prihlásiť sa do účtu</a></p>
      <p style="color:#60708c">V účte nájdete históriu objednávok, uložené tlačiarne a rýchle opakované objednanie.</p>
      <p>ToneryMAXIM.sk</p>
    </div>`;

  return sendMail({
    to: input.email,
    subject: "Vitajte v ToneryMAXIM.sk",
    text,
    html,
  });
}

export async function sendPasswordResetEmail(input: {
  email: string;
  resetUrl: string;
}) {
  const text = `Dobrý deň,\n\npre nastavenie nového hesla kliknite na tento odkaz:\n${input.resetUrl}\n\nAk ste obnovu hesla nežiadali, tento e-mail ignorujte.\n\nToneryMAXIM.sk`;

  const html = `
    <div style="font-family:Arial,sans-serif;line-height:1.55;color:#061735;max-width:640px;margin:0 auto;padding:24px">
      <h1 style="font-size:24px;margin:0 0 12px">Obnova hesla</h1>
      <p>Dobrý deň,</p>
      <p>pre nastavenie nového hesla kliknite na tlačidlo nižšie.</p>
      <p><a href="${input.resetUrl}" style="display:inline-block;background:#061735;color:#fff;text-decoration:none;padding:12px 18px;border-radius:999px;font-weight:700">Nastaviť nové heslo</a></p>
      <p style="color:#60708c">Ak ste obnovu hesla nežiadali, tento e-mail ignorujte.</p>
      <p>ToneryMAXIM.sk</p>
    </div>`;

  return sendMail({
    to: input.email,
    subject: "Obnova hesla | ToneryMAXIM.sk",
    text,
    html,
  });
}

export async function sendPasswordChangedEmail(input: {
  email: string;
  loginUrl: string;
}) {
  const text = `Dobrý deň,\n\nvaše heslo v ToneryMAXIM.sk bolo úspešne zmenené.\n\nPrihlásenie do účtu:\n${input.loginUrl}\n\nAk ste túto zmenu neurobili vy, kontaktujte nás čo najskôr.\n\nToneryMAXIM.sk`;

  const html = `
    <div style="font-family:Arial,sans-serif;line-height:1.55;color:#061735;max-width:640px;margin:0 auto;padding:24px">
      <h1 style="font-size:24px;margin:0 0 12px">Heslo bolo zmenené</h1>
      <p>Dobrý deň,</p>
      <p>vaše heslo v ToneryMAXIM.sk bolo úspešne zmenené.</p>
      <p><a href="${input.loginUrl}" style="display:inline-block;background:#061735;color:#fff;text-decoration:none;padding:12px 18px;border-radius:999px;font-weight:700">Prihlásiť sa</a></p>
      <p style="color:#60708c">Ak ste túto zmenu neurobili vy, kontaktujte nás čo najskôr.</p>
      <p>ToneryMAXIM.sk</p>
    </div>`;

  return sendMail({
    to: input.email,
    subject: "Heslo bolo zmenené | ToneryMAXIM.sk",
    text,
    html,
  });
}


const VAT_RATE = 0.23;

function toNumber(value: unknown): number {
  const number = typeof value === "number" ? value : Number(String(value ?? "0").replace(/\s/g, "").replace("€", "").replace(",", "."));
  return Number.isFinite(number) ? Math.round(number * 100) / 100 : 0;
}

function netFromGross(value: unknown): number {
  return Math.round((toNumber(value) / (1 + VAT_RATE)) * 100) / 100;
}

function formatMoney(value: unknown): string {
  return new Intl.NumberFormat("sk-SK", { style: "currency", currency: "EUR" }).format(toNumber(value));
}

const missingBankReference = "Pred úhradou nám napíšte na info@tonerymaxim.sk. Pošleme vám správny variabilný symbol.";

function bankPaymentText(orderNumber: string, total: unknown): string {
  if (orderNumber === "—") return missingBankReference;
  return [
    "Platobné údaje k prevodu:",
    `Majiteľ účtu: ${BANK_TRANSFER_DETAILS.accountHolder}`,
    `Banka: ${BANK_TRANSFER_DETAILS.bank}`,
    `IBAN: ${BANK_TRANSFER_DETAILS.ibanFormatted}`,
    `Variabilný symbol: ${bankTransferVariableSymbol(orderNumber)}`,
    `Suma na úhradu: ${formatMoney(total)}`,
  ].join("\n");
}

function bankPaymentHtml(orderNumber: string, total: unknown): string {
  if (orderNumber === "—") return `<p>${missingBankReference}</p>`;
  const rows = [
    ["Majiteľ účtu", BANK_TRANSFER_DETAILS.accountHolder],
    ["Banka", BANK_TRANSFER_DETAILS.bank],
    ["IBAN", BANK_TRANSFER_DETAILS.ibanFormatted],
    ["Variabilný symbol", bankTransferVariableSymbol(orderNumber)],
    ["Suma na úhradu", formatMoney(total)],
  ];
  return `<div style="margin:22px 0;padding:18px;background:#fff8e6;border:1px solid #f3c94d;border-radius:16px">
    <strong style="display:block;font-size:18px;margin-bottom:10px">Platobné údaje k prevodu</strong>
    <table style="width:100%;border-collapse:collapse">${rows.map(([label, value]) => `<tr><td style="padding:5px 12px 5px 0;color:#64748b">${escapeHtml(label)}:</td><td style="padding:5px 0;text-align:right;font-weight:700">${escapeHtml(value)}</td></tr>`).join("")}</table>
    <p style="margin:12px 0 0;color:#64748b;font-size:13px">Ako variabilný symbol uveďte číslo objednávky bez znaku #.</p>
  </div>`;
}

function siteUrl(): string {
  return STOREFRONT_ORIGIN;
}

function legalAttachments(version: unknown) {
  const files = [
    ["obchodne-podmienky.pdf", termsPdfPath(version)],
    ["reklamacny-formular.pdf", "reklamacny-formular.pdf"],
    ["odstupenie-od-zmluvy.pdf", "odstupenie-od-zmluvy.pdf"],
  ] as const;
  return files
    .map(([filename, publicFile]) => ({ filename, path: join(process.cwd(), "public", publicFile), contentType: "application/pdf" }))
    .filter((attachment) => existsSync(attachment.path));
}

function addressBlock(data: any, contact: any) {
  const lines = [
    [data?.firstName, data?.lastName].filter(Boolean).join(" ") || contact?.name || "",
    data?.company || "",
    data?.address || data?.street || "",
    [data?.zip || data?.postcode, data?.city].filter(Boolean).join(" "),
    data?.email || contact?.email || "",
    data?.phone || contact?.phone || "",
  ].filter(Boolean);
  return lines.join("\n");
}

function addressBlockHtml(data: any, contact: any) {
  return addressBlock(data, contact).split("\n").map((line) => escapeHtml(line)).join("<br>");
}

type OrderConfirmationContent = {
  subject: string;
  text: string;
  html: string;
  attachments: Array<{ filename: string; path: string; contentType?: string }>;
};

export function buildOrderConfirmationContent(input: {
  orderNumber: string;
  source: any;
  paymentTitle: string;
  shippingTitle: string;
}): OrderConfirmationContent {
  const source = input.source || {};
  const contact = source.contact || {};
  const billing = source.billing || {};
  const delivery = source.delivery || {};
  const orderNumber = validTmOrderNumber(source.orderNumber) || validTmOrderNumber(input.orderNumber) || "—";
  const firstName = String(billing.firstName || contact.name || "").trim().split(/\s+/)[0] || "zákazník";
  const items = Array.isArray(source.cart) ? source.cart : [];
  const availabilityNotice = orderAvailabilityNotice(items);
  // Read only the saved checkout snapshot. Do not recalculate eligibility
  // from today's catalogue when deferred confirmation emails are sent.
  const guaranteeItems = items.filter((item: any) => isMaximGuaranteeVersion(item.maxim_guarantee_version));
  const guaranteeVersion = guaranteeItems.some((item: any) => item.maxim_guarantee_version === MAXIM_GUARANTEE_CURRENT.version) ? MAXIM_GUARANTEE_CURRENT.version : guaranteeItems.some((item: any) => item.maxim_guarantee_version === MAXIM_GUARANTEE_V2.version) ? MAXIM_GUARANTEE_V2.version : MAXIM_GUARANTEE_V1.version;
  const guaranteeTermsVersion = guaranteeVersion === MAXIM_GUARANTEE_CURRENT.version ? TERMS_MAXIM_VERSION : guaranteeVersion === MAXIM_GUARANTEE_V2.version ? TERMS_MAXIM_V2_VERSION : TERMS_MAXIM_V1_VERSION;
  // The marked order lines and versioned PDF supplied with the confirmation
  // together document the warranty without duplicating its terms in the body.
  const guaranteeUrl = siteUrl() + (guaranteeVersion === MAXIM_GUARANTEE_CURRENT.version
    ? MAXIM_GUARANTEE_CURRENT.path : "/" + termsPdfPath(guaranteeTermsVersion));
  const guaranteeSummary = "Na položky označené MAXIM platí " + MAXIM_PROGRAM_LABEL + ".";
  const guaranteeText = guaranteeItems.length
    ? "\n\n" + guaranteeSummary + " Úplné podmienky: " + guaranteeUrl + " (aj v prílohe obchodných podmienok)."
    : "";
  const guaranteeHtml = guaranteeItems.length
    ? `<p style="font-size:14px;margin:18px 0">${escapeHtml(guaranteeSummary)} <a href="${escapeHtml(guaranteeUrl)}">Úplné podmienky</a> (aj v prílohe obchodných podmienok).</p>`
    : "";

  const originalSubtotalGross = toNumber(source.originalSubtotal || source.subtotal);
  const quantityDiscountGross = toNumber(source.quantityDiscount);
  const subtotalGross = toNumber(source.subtotal);
  const shippingGross = toNumber(source.shippingPrice);
  const paymentGross = toNumber(source.paymentPrice);
  const couponGross = toNumber(source.coupon?.discount);
  const exitGross = toNumber(source.exitDiscount);
  const loyaltyGross = toNumber(source.loyaltyDiscount);
  const totalGross = toNumber(source.total);
  const taxTotals = grossVatTotals(checkoutGrossLines(source), totalGross);
  const totalNet = taxTotals.net;
  const totalVat = taxTotals.tax;
  const includeBankPayment = isBankPrepaidPayment(source.paymentCode, input.paymentTitle);
  const bankText = includeBankPayment ? `\n\n${bankPaymentText(orderNumber, totalGross)}` : "";
  const bankHtml = includeBankPayment ? bankPaymentHtml(orderNumber, totalGross) : "";
  const orderNote = String(source.orderNote || "").trim();
  const noteText = orderNote ? `\n\nPoznámka k objednávke:\n${orderNote}` : "";
  const noteHtml = orderNote ? `<div style="background:#fffaf0;border:1px solid #f1dfb4;border-radius:16px;padding:16px;margin:18px 0"><strong>Poznámka k objednávke</strong><p style="white-space:pre-wrap;margin:8px 0 0">${escapeHtml(orderNote)}</p></div>` : "";

  const rowsText = items.map((item: any) => {
    const gross = discountedGrossLine(item);
    return `- ${item.name} ×${item.qty}: ${formatMoney(gross)} s DPH / ${formatMoney(netFromGross(gross))} bez DPH\n  Dostupnosť pri objednaní: ${orderAvailabilityText(item)}${isMaximGuaranteeVersion(item.maxim_guarantee_version) ? "\n  MAXIM (SKU: " + String(item.sku || "") + ")" : ""}`;
  }).join("\n");
  const rowsHtml = items.map((item: any) => {
    const gross = discountedGrossLine(item);
    return `
    <tr>
      <td style="padding:10px 0;border-bottom:1px solid #e6edf5"><strong>${escapeHtml(String(item.name || "Produkt"))}</strong><br><span style="color:#64748b">SKU: ${escapeHtml(String(item.sku || ""))}</span><br><span style="display:block;margin-top:5px;font-size:13px;font-weight:700;color:${itemOrderAvailability(item)?.status === "instock" ? "#087f42" : "#9a5b00"}">Dostupnosť pri objednaní: ${escapeHtml(orderAvailabilityText(item))}</span>${isMaximGuaranteeVersion(item.maxim_guarantee_version) ? '<span style="display:block;margin-top:3px;font-size:12px;color:#087f42">MAXIM</span>' : ""}</td>
      <td style="padding:10px 0;border-bottom:1px solid #e6edf5;text-align:center">×${escapeHtml(String(item.qty || 1))}</td>
      <td style="padding:10px 0;border-bottom:1px solid #e6edf5;text-align:right"><strong>${formatMoney(gross)}</strong><br><span style="color:#64748b;font-size:12px">${formatMoney(netFromGross(gross))} bez DPH</span></td>
    </tr>`;
  }).join("");

  const text = `Dobrý deň, ${firstName},\n\nďakujeme za objednávku č. ${orderNumber}.\n\nObjednávku sme prijali a spracujeme ju čo najskôr.\n\nProdukty:\n${rowsText}${availabilityNotice ? `\n\n${availabilityNotice}` : ""}\n\nMedzisúčet tovaru s DPH: ${formatMoney(originalSubtotalGross)}\n${quantityDiscountGross > 0 ? `Množstevná / sadová zľava: -${formatMoney(quantityDiscountGross)}\nCena po množstevnej zľave: ${formatMoney(subtotalGross)}\n` : ""}${couponGross > 0 ? `${source.coupon?.label || "Kupónová zľava"}: -${formatMoney(couponGross)}\n` : ""}${exitGross > 0 ? `Zľava na dokončenie nákupu: -${formatMoney(exitGross)}\n` : ""}${loyaltyGross > 0 ? `Vernostná zľava: -${formatMoney(loyaltyGross)}\n` : ""}Doprava: ${input.shippingTitle} · ${formatMoney(shippingGross)}\nSpôsob platby: ${input.paymentTitle} · ${formatMoney(paymentGross)}\nCena spolu s DPH: ${formatMoney(totalGross)}\nZáklad bez DPH: ${formatMoney(totalNet)}\nDPH 23 %: ${formatMoney(totalVat)}${bankText}\n\nFakturačná adresa:\n${addressBlock(billing, contact)}\n\nDodacia adresa:\n${addressBlock(delivery?.differentAddress ? delivery : billing, contact)}${noteText}${guaranteeText}\n\nPrávne informácie:\n${siteUrl()}/obchodne-podmienky\n${siteUrl()}/reklamacie\n${siteUrl()}/reklamacia-online\n${siteUrl()}/odstupenie-od-zmluvy\n${siteUrl()}/ochrana-osobnych-udajov\n\nToneryMAXIM.sk\ninfo@tonerymaxim.sk\n+421917859206`;

  const html = `
    <div style="font-family:Arial,sans-serif;line-height:1.55;color:#061735;max-width:680px;margin:0 auto;padding:24px">
      <div style="font-size:13px;color:#1d6cf2;font-weight:800;margin-bottom:8px">ToneryMAXIM.sk</div>
      <h1 style="font-size:28px;margin:0 0 14px">Ďakujeme za objednávku</h1>
      <p>Dobrý deň, ${escapeHtml(firstName)},</p>
      <p>ďakujeme za objednávku <strong>č. ${escapeHtml(orderNumber)}</strong>. Objednávku sme prijali a spracujeme ju čo najskôr.</p>
      ${availabilityNotice ? `<div style="margin:18px 0;padding:14px 16px;background:#fff8e6;border:1px solid #ebce87;border-radius:12px"><strong>Dostupnosť a odoslanie objednávky</strong><p style="margin:6px 0 0">${escapeHtml(availabilityNotice)}</p></div>` : ""}
      <table style="width:100%;border-collapse:collapse;margin:22px 0">
        <thead><tr><th style="text-align:left;border-bottom:2px solid #dbe7f4;padding-bottom:8px">Produkt</th><th style="text-align:center;border-bottom:2px solid #dbe7f4;padding-bottom:8px">Počet</th><th style="text-align:right;border-bottom:2px solid #dbe7f4;padding-bottom:8px">Cena</th></tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <table style="width:100%;border-collapse:collapse;margin:18px 0">
        <tr><td style="padding:6px 0;color:#64748b">Medzisúčet tovaru s DPH:</td><td style="padding:6px 0;text-align:right">${formatMoney(originalSubtotalGross)}</td></tr>
        ${quantityDiscountGross > 0 ? `<tr><td style="padding:6px 0;color:#0f9f4a">Množstevná / sadová zľava:</td><td style="padding:6px 0;text-align:right;color:#0f9f4a">-${formatMoney(quantityDiscountGross)}</td></tr><tr><td style="padding:6px 0;color:#64748b">Cena po množstevnej / sadovej zľave:</td><td style="padding:6px 0;text-align:right">${formatMoney(subtotalGross)}</td></tr>` : ""}
        ${couponGross > 0 ? `<tr><td style="padding:6px 0;color:#0f9f4a">${escapeHtml(String(source.coupon?.label || "Kupónová zľava"))}:</td><td style="padding:6px 0;text-align:right;color:#0f9f4a">-${formatMoney(couponGross)}</td></tr>` : ""}
        ${exitGross > 0 ? `<tr><td style="padding:6px 0;color:#0f9f4a">Zľava na dokončenie nákupu:</td><td style="padding:6px 0;text-align:right;color:#0f9f4a">-${formatMoney(exitGross)}</td></tr>` : ""}
        ${loyaltyGross > 0 ? `<tr><td style="padding:6px 0;color:#0f9f4a">Vernostná zľava:</td><td style="padding:6px 0;text-align:right;color:#0f9f4a">-${formatMoney(loyaltyGross)}</td></tr>` : ""}
        <tr><td style="padding:6px 0;color:#64748b">Doprava:</td><td style="padding:6px 0;text-align:right">${escapeHtml(input.shippingTitle)} · ${formatMoney(shippingGross)}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b">Spôsob platby:</td><td style="padding:6px 0;text-align:right">${escapeHtml(input.paymentTitle)} · ${formatMoney(paymentGross)}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b">Základ bez DPH:</td><td style="padding:6px 0;text-align:right">${formatMoney(totalNet)}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b">DPH 23 %:</td><td style="padding:6px 0;text-align:right">${formatMoney(totalVat)}</td></tr>
        <tr><td style="padding:10px 0;font-weight:800">Cena spolu s DPH:</td><td style="padding:10px 0;text-align:right;font-weight:800;font-size:18px">${formatMoney(totalGross)}</td></tr>
      </table>
      ${bankHtml}
      <table style="width:100%;border-collapse:collapse;margin:18px 0"><tr><td style="width:50%;vertical-align:top;padding:14px;border:1px solid #e6edf5"><strong>Fakturačná adresa</strong><br>${addressBlockHtml(billing, contact) || "-"}</td><td style="width:50%;vertical-align:top;padding:14px;border:1px solid #e6edf5"><strong>Dodacia adresa</strong><br>${addressBlockHtml(delivery?.differentAddress ? delivery : billing, contact) || "-"}</td></tr></table>
      ${noteHtml}
      ${guaranteeHtml}
      <div style="background:#f5faff;border:1px solid #dbe8f6;border-radius:16px;padding:16px;margin:18px 0"><strong>Právne dokumenty a zákaznícka pomoc</strong><p style="margin:8px 0 0;color:#64748b">V prílohe e-mailu nájdete obchodné podmienky, reklamačný formulár a formulár na odstúpenie od zmluvy.</p><p style="margin:10px 0 0"><a href="${siteUrl()}/obchodne-podmienky">Obchodné podmienky</a> · <a href="${siteUrl()}/reklamacie">Reklamačné podmienky</a> · <a href="${siteUrl()}/reklamacia-online">Reklamácia online</a> · <a href="${siteUrl()}/odstupenie-od-zmluvy">Odstúpenie online</a> · <a href="${siteUrl()}/ochrana-osobnych-udajov">Ochrana osobných údajov</a></p></div>
      <p style="color:#64748b">O ďalšom stave objednávky a odoslaní zásielky vás budeme informovať e-mailom.</p>
      <p>ToneryMAXIM.sk<br><a href="mailto:info@tonerymaxim.sk">info@tonerymaxim.sk</a><br><a href="tel:+421917859206">+421 917 859 206</a></p>
    </div>`;

  return {
    subject: `Objednávka č. ${orderNumber} bola prijatá | ToneryMAXIM.sk`,
    text,
    html,
    attachments: legalAttachments(guaranteeItems.length ? guaranteeTermsVersion : source.termsVersion),
  };
}

export async function sendOrderConfirmationEmail(input: {
  to: string;
  orderNumber: string;
  source: any;
  paymentTitle: string;
  shippingTitle: string;
}) {
  const content = buildOrderConfirmationContent(input);
  return sendMail({
    to: input.to,
    subject: content.subject,
    text: content.text,
    html: content.html,
    attachments: content.attachments,
  });
}

export async function sendOrderAdminCopyEmail(input: {
  orderNumber: string;
  source: any;
  paymentTitle: string;
  shippingTitle: string;
}) {
  const content = buildOrderConfirmationContent(input);
  return sendMail({
    to: env("ADMIN_EMAIL") || "info@tonerymaxim.sk",
    subject: `[NOVÁ OBJEDNÁVKA] ${content.subject}`,
    text: `Kópia objednávky pre prevádzku.\n\n${content.text}`,
    html: `<div style="max-width:680px;margin:0 auto;padding:14px 24px;background:#fff7ed;border:1px solid #fed7aa;font-family:Arial,sans-serif"><strong>Kópia novej objednávky pre prevádzku ToneryMAXIM.sk</strong></div>${content.html}`,
    attachments: content.attachments,
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export type WooOrderStatusEmailPayload = {
  event_id: string;
  order_id: number;
  order_number: string;
  from_status: string;
  to_status: string;
  changed_at?: string;
  customer?: {
    email?: string;
    first_name?: string;
    last_name?: string;
  };
  payment_method?: string;
  payment_method_title?: string;
  shipping_method?: string;
  total?: string | number;
  original_subtotal?: string | number;
  quantity_discount?: string | number;
  coupon_discount?: string | number;
  coupon_label?: string;
  loyalty_discount?: string | number;
  shipping_price?: string | number;
  payment_price?: string | number;
  currency?: string;
  tracking_number?: string;
  tracking_url?: string;
  subject_override?: string;
  message_override?: string;
  title_override?: string;
  line_items?: Array<{
    name?: string;
    sku?: string;
    quantity?: number;
    total?: string | number;
  }>;
};

type StatusPresentation = {
  title: string;
  subject: string;
  message: string;
  color: string;
  showTracking?: boolean;
};

function statusPresentation(statusRaw: string, orderNumber: string): StatusPresentation {
  const status = String(statusRaw || "").toLowerCase().replace(/^wc-/, "");
  const number = escapeHtml(orderNumber);

  const map: Record<string, StatusPresentation> = {
    pending: {
      title: "Objednávka čaká na platbu",
      subject: `Objednávka č. ${orderNumber} čaká na platbu | ToneryMAXIM.sk`,
      message: `Objednávku č. ${number} evidujeme. Jej spracovanie začne po prijatí platby.`,
      color: "#d97706",
    },
    "on-hold": {
      title: "Objednávku sme zaevidovali",
      subject: `Objednávka č. ${orderNumber} čaká na spracovanie | ToneryMAXIM.sk`,
      message: `Objednávka č. ${number} je zaevidovaná a čaká na ďalšie spracovanie alebo prijatie platby.`,
      color: "#d97706",
    },
    processing: {
      title: "Objednávku spracovávame",
      subject: `Objednávku č. ${orderNumber} spracovávame | ToneryMAXIM.sk`,
      message: `Objednávku č. ${number} práve pripravujeme na odoslanie.`,
      color: "#2563eb",
    },
    completed: {
      title: "Objednávka bola vybavená",
      subject: `Objednávka č. ${orderNumber} bola vybavená | ToneryMAXIM.sk`,
      message: `Objednávka č. ${number} bola vybavená. Ďakujeme za váš nákup.`,
      color: "#059669",
      showTracking: true,
    },
    shipped: {
      title: "Objednávku sme odoslali",
      subject: `Objednávka č. ${orderNumber} bola odoslaná | ToneryMAXIM.sk`,
      message: `Objednávka č. ${number} bola odovzdaná dopravcovi.`,
      color: "#059669",
      showTracking: true,
    },
    expedovana: {
      title: "Objednávku sme odoslali",
      subject: `Objednávka č. ${orderNumber} bola odoslaná | ToneryMAXIM.sk`,
      message: `Objednávka č. ${number} bola odovzdaná dopravcovi.`,
      color: "#059669",
      showTracking: true,
    },
    "tm-await-pay": {
      title: "Objednávka čaká na úhradu",
      subject: `Objednávka č. ${orderNumber} čaká na úhradu | ToneryMAXIM.sk`,
      message: `Objednávku č. ${number} evidujeme. Po prijatí úhrady ju začneme pripravovať.`,
      color: "#d97706",
    },
    "tm-paid": {
      title: "Platbu sme prijali",
      subject: `Platba objednávky č. ${orderNumber} bola prijatá | ToneryMAXIM.sk`,
      message: `Platbu za objednávku č. ${number} sme úspešne prijali. Objednávku pripravujeme na vybavenie.`,
      color: "#059669",
    },
    "tm-processing": {
      title: "Objednávka sa vybavuje",
      subject: `Objednávka č. ${orderNumber} sa vybavuje | ToneryMAXIM.sk`,
      message: `Objednávku č. ${number} práve kompletizujeme a pripravujeme na expedíciu.`,
      color: "#2563eb",
    },
    "tm-shipped": {
      title: "Objednávka bola expedovaná",
      subject: `Objednávka č. ${orderNumber} bola expedovaná | ToneryMAXIM.sk`,
      message: `Objednávku č. ${number} sme odovzdali dopravcovi. O doručení vás bude informovať kuriér.`,
      color: "#059669",
      showTracking: true,
    },
    "tm-returned": {
      title: "Objednávka bola vrátená",
      subject: `Objednávka č. ${orderNumber} bola vrátená | ToneryMAXIM.sk`,
      message: `Pri objednávke č. ${number} sme zaevidovali vrátenie. O ďalšom postupe vás budeme informovať.`,
      color: "#7c3aed",
    },
    cancelled: {
      title: "Objednávka bola zrušená",
      subject: `Objednávka č. ${orderNumber} bola zrušená | ToneryMAXIM.sk`,
      message: `Objednávka č. ${number} bola zrušená. Ak ste zrušenie nežiadali, kontaktujte nás.`,
      color: "#dc2626",
    },
    refunded: {
      title: "Platba bola vrátená",
      subject: `Refundácia objednávky č. ${orderNumber} | ToneryMAXIM.sk`,
      message: `Pri objednávke č. ${number} sme zaevidovali vrátenie platby. Pripísanie na účet môže závisieť od banky.`,
      color: "#7c3aed",
    },
    failed: {
      title: "Platbu sa nepodarilo dokončiť",
      subject: `Platba objednávky č. ${orderNumber} neprešla | ToneryMAXIM.sk`,
      message: `Objednávku č. ${number} evidujeme, ale platbu sa nepodarilo dokončiť. Kontaktujte nás alebo zvoľte nový spôsob platby.`,
      color: "#dc2626",
    },
  };

  return map[status] || {
    title: "Stav objednávky sa zmenil",
    subject: `Nový stav objednávky č. ${orderNumber} | ToneryMAXIM.sk`,
    message: `Stav objednávky č. ${number} bol aktualizovaný.`,
    color: "#2563eb",
  };
}

export async function sendWooOrderStatusEmail(payload: WooOrderStatusEmailPayload) {
  const email = String(payload.customer?.email || "").trim();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Objednávka nemá platný zákaznícky e-mail.");
  }

  const orderNumber = validTmOrderNumber(payload.order_number) || "—";
  const firstName = String(payload.customer?.first_name || "").trim() || "zákazník";
  const basePresentation = statusPresentation(payload.to_status, orderNumber);
  const customSubject = String(payload.subject_override || "").trim().replaceAll("{order_number}", orderNumber);
  const customMessage = String(payload.message_override || "").trim().replaceAll("{order_number}", orderNumber);
  const presentation = {
    ...basePresentation,
    title: String(payload.title_override || "").trim() || basePresentation.title,
    subject: customSubject || basePresentation.subject,
    message: customMessage || basePresentation.message,
  };
  const items = Array.isArray(payload.line_items) ? payload.line_items : [];
  const total = formatMoney(payload.total || 0);
  const originalSubtotal = toNumber(payload.original_subtotal);
  const quantityDiscount = toNumber(payload.quantity_discount);
  const couponDiscount = toNumber(payload.coupon_discount);
  const loyaltyDiscount = toNumber(payload.loyalty_discount);
  const shippingPrice = toNumber(payload.shipping_price);
  const paymentPrice = toNumber(payload.payment_price);
  const trackingUrl = String(payload.tracking_url || "").trim();
  const trackingNumber = String(payload.tracking_number || "").trim();
  const includeBankPayment = isBankPrepaidPayment(payload.payment_method, payload.payment_method_title)
    && isAwaitingBankPaymentStatus(payload.to_status);
  const bankText = includeBankPayment ? bankPaymentText(orderNumber, payload.total || 0) : "";
  const bankHtml = includeBankPayment ? bankPaymentHtml(orderNumber, payload.total || 0) : "";

  const rowsHtml = items.map((item) => `
    <tr>
      <td style="padding:10px 0;border-bottom:1px solid #e6edf5">
        <strong>${escapeHtml(String(item.name || "Produkt"))}</strong>
        ${item.sku ? `<br><span style="font-size:12px;color:#64748b">SKU: ${escapeHtml(String(item.sku))}</span>` : ""}
      </td>
      <td style="padding:10px 0;border-bottom:1px solid #e6edf5;text-align:center">×${escapeHtml(String(item.quantity || 1))}</td>
      <td style="padding:10px 0;border-bottom:1px solid #e6edf5;text-align:right">${formatMoney(item.total || 0)}</td>
    </tr>`).join("");

  const trackingHtml = presentation.showTracking && (trackingUrl || trackingNumber)
    ? `<div style="margin:22px 0;padding:18px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:16px">
        <strong>Sledovanie zásielky</strong>
        ${trackingNumber ? `<div style="margin-top:6px;color:#475569">Číslo zásielky: ${escapeHtml(trackingNumber)}</div>` : ""}
        ${trackingUrl ? `<p style="margin:14px 0 0"><a href="${escapeHtml(trackingUrl)}" style="display:inline-block;background:#061735;color:#fff;text-decoration:none;padding:11px 17px;border-radius:999px;font-weight:700">Sledovať zásielku</a></p>` : ""}
      </div>`
    : "";

  const html = `
    <div style="font-family:Arial,sans-serif;line-height:1.55;color:#061735;max-width:680px;margin:0 auto;padding:24px">
      <div style="font-size:13px;color:#1d6cf2;font-weight:800;margin-bottom:8px">ToneryMAXIM.sk</div>
      <div style="border-left:5px solid ${presentation.color};padding:4px 0 4px 16px;margin-bottom:20px">
        <h1 style="font-size:27px;margin:0 0 7px">${escapeHtml(presentation.title)}</h1>
        <div style="color:#64748b">Objednávka č. ${escapeHtml(orderNumber)}</div>
      </div>
      <p>Dobrý deň, ${escapeHtml(firstName)},</p>
      <p>${customMessage ? escapeHtml(customMessage).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\r?\n/g, "<br>") : presentation.message}</p>
      ${trackingHtml}
      ${items.length ? `<table style="width:100%;border-collapse:collapse;margin:22px 0">
        <thead><tr>
          <th style="text-align:left;border-bottom:2px solid #dbe7f4;padding-bottom:8px">Produkt</th>
          <th style="text-align:center;border-bottom:2px solid #dbe7f4;padding-bottom:8px">Počet</th>
          <th style="text-align:right;border-bottom:2px solid #dbe7f4;padding-bottom:8px">Cena</th>
        </tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>` : ""}
      <table style="width:100%;border-collapse:collapse;margin:18px 0">
        ${originalSubtotal > 0 ? `<tr><td style="padding:6px 0;color:#64748b">Medzisúčet tovaru s DPH:</td><td style="padding:6px 0;text-align:right">${formatMoney(originalSubtotal)}</td></tr>` : ""}
        ${quantityDiscount > 0 ? `<tr><td style="padding:6px 0;color:#059669">Množstevná / sadová zľava:</td><td style="padding:6px 0;text-align:right;color:#059669">-${formatMoney(quantityDiscount)}</td></tr>` : ""}
        ${couponDiscount > 0 ? `<tr><td style="padding:6px 0;color:#059669">${escapeHtml(payload.coupon_label || "Kupónová zľava")}:</td><td style="padding:6px 0;text-align:right;color:#059669">-${formatMoney(couponDiscount)}</td></tr>` : ""}
        ${loyaltyDiscount > 0 ? `<tr><td style="padding:6px 0;color:#059669">Vernostná zľava:</td><td style="padding:6px 0;text-align:right;color:#059669">-${formatMoney(loyaltyDiscount)}</td></tr>` : ""}
        ${payload.shipping_method ? `<tr><td style="padding:6px 0;color:#64748b">Doprava:</td><td style="padding:6px 0;text-align:right">${escapeHtml(payload.shipping_method)}${shippingPrice ? ` · ${formatMoney(shippingPrice)}` : " · zdarma"}</td></tr>` : ""}
        ${payload.payment_method_title ? `<tr><td style="padding:6px 0;color:#64748b">Platba:</td><td style="padding:6px 0;text-align:right">${escapeHtml(payload.payment_method_title)}${paymentPrice ? ` · ${formatMoney(paymentPrice)}` : ""}</td></tr>` : ""}
        <tr><td style="padding:10px 0;font-weight:800">Cena spolu s DPH:</td><td style="padding:10px 0;text-align:right;font-weight:800;font-size:18px">${total}</td></tr>
      </table>
      ${bankHtml}
      <div style="margin:22px 0;padding:16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;color:#475569;font-size:14px">
        Toto je automatické potvrdenie zmeny stavu objednávky. Aktuálne údaje o objednávke nájdete aj vo svojom zákazníckom účte. Doklad si, prosím, uschovajte.
      </div>
      <div style="margin-top:26px;padding-top:20px;border-top:1px solid #dbe7f4;color:#64748b;font-size:14px">
        <strong>Roman Babčan INkarus</strong><br>Tajov 265, 976 34 Tajov · IČO 37 328 344 · IČ DPH SK1020059920<br>
        Potrebujete pomoc? Napíšte na <a href="mailto:info@tonerymaxim.sk">info@tonerymaxim.sk</a> alebo zavolajte na <a href="tel:+421917859206">+421 917 859 206</a>.<br>
        <a href="${siteUrl()}/obchodne-podmienky">Obchodné podmienky</a> · <a href="${siteUrl()}/reklamacie">Reklamácie</a> · <a href="${siteUrl()}/odstupenie-od-zmluvy">Odstúpenie od zmluvy</a>
      </div>
    </div>`;

  const textItems = items.map((item) => `- ${item.name || "Produkt"} ×${item.quantity || 1}: ${formatMoney(item.total || 0)}`).join("\n");
  const text = [
    `Dobrý deň, ${firstName},`,
    "",
    presentation.title,
    presentation.message.replace(/<[^>]+>/g, ""),
    "",
    textItems,
    originalSubtotal > 0 ? `Medzisúčet tovaru s DPH: ${formatMoney(originalSubtotal)}` : "",
    quantityDiscount > 0 ? `Množstevná / sadová zľava: -${formatMoney(quantityDiscount)}` : "",
    couponDiscount > 0 ? `${payload.coupon_label || "Kupónová zľava"}: -${formatMoney(couponDiscount)}` : "",
    loyaltyDiscount > 0 ? `Vernostná zľava: -${formatMoney(loyaltyDiscount)}` : "",
    payload.shipping_method ? `Doprava: ${payload.shipping_method}${shippingPrice ? ` · ${formatMoney(shippingPrice)}` : " · zdarma"}` : "",
    payload.payment_method_title ? `Platba: ${payload.payment_method_title}${paymentPrice ? ` · ${formatMoney(paymentPrice)}` : ""}` : "",
    `Cena spolu s DPH: ${total}`,
    bankText,
    trackingNumber ? `Číslo zásielky: ${trackingNumber}` : "",
    trackingUrl ? `Sledovanie: ${trackingUrl}` : "",
    "",
    "ToneryMAXIM.sk",
    "info@tonerymaxim.sk",
    "+421 917 859 206",
  ].filter(Boolean).join("\n");

  return sendMail({
    to: email,
    subject: presentation.subject,
    text,
    html,
  });
}

export async function sendNewsletterConfirmationEmail(input: { email: string; confirmUrl: string }) {
  const text = `Dobrý deň,\n\npotvrďte prihlásenie na newsletter ToneryMaxim.sk:\n${input.confirmUrl}\n\nAk ste sa neprihlasovali, e-mail ignorujte.\n\nToneryMaxim.sk`;
  const html = `<div style="font-family:Arial,sans-serif;line-height:1.55;color:#061735;max-width:640px;margin:0 auto;padding:24px"><h1 style="font-size:24px">Potvrďte odber noviniek</h1><p>Ešte jeden krok a budete dostávať novinky, akcie a výhody ToneryMaxim.sk.</p><p><a href="${input.confirmUrl}" style="display:inline-block;background:#061735;color:#fff;text-decoration:none;padding:12px 18px;border-radius:999px;font-weight:700">Potvrdiť odber</a></p><p style="color:#60708c">Ak ste sa na odber neprihlasovali, tento e-mail ignorujte.</p></div>`;
  return sendMail({to:input.email,subject:'Potvrďte odber noviniek | ToneryMaxim.sk',text,html});
}

export async function sendNewsletterUnsubscribeConfirmationEmail(input: { email: string; confirmUrl: string }) {
  const text = `Dobrý deň,\n\npožiadali ste o odhlásenie z newslettera ToneryMaxim.sk. Odber zrušíte kliknutím na tento odkaz:\n${input.confirmUrl}\n\nAk ste o odhlásenie nežiadali, e-mail ignorujte a nič sa nezmení.\n\nToneryMaxim.sk`;
  const html = `<div style="font-family:Arial,sans-serif;line-height:1.55;color:#061735;max-width:640px;margin:0 auto;padding:24px"><h1 style="font-size:24px">Potvrďte odhlásenie z newslettera</h1><p>Kliknutím na tlačidlo bezpečne zrušíte odber marketingových noviniek ToneryMaxim.sk.</p><p><a href="${input.confirmUrl}" style="display:inline-block;background:#061735;color:#fff;text-decoration:none;padding:12px 18px;border-radius:999px;font-weight:700">Odhlásiť z newslettera</a></p><p style="color:#60708c">Ak ste o odhlásenie nežiadali, tento e-mail ignorujte a nič sa nezmení.</p></div>`;
  return sendMail({to:input.email,subject:'Potvrďte odhlásenie z newslettera | ToneryMaxim.sk',text,html});
}

