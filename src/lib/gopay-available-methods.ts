import { getEnv, getGoPayAccessToken, getGoPayHost } from "./gopay-client.ts";

export type WalletInstrument = "GPAY" | "APPLE_PAY";
export type AvailableWallet = { instrument: WalletInstrument; image?: string };

export function parseAvailableWallets(data: unknown): AvailableWallet[] {
  const methods = (data as { enabledPaymentInstruments?: unknown })?.enabledPaymentInstruments;
  if (!Array.isArray(methods)) throw new Error("Invalid GoPay instruments");
  const wallets: AvailableWallet[] = [];
  for (const raw of methods) {
    const instrument = raw?.paymentInstrument;
    if (instrument !== "GPAY" && instrument !== "APPLE_PAY") continue;
    if (wallets.some(wallet => wallet.instrument === instrument)) continue;
    let image: string | undefined;
    if (typeof raw.image === "string") {
      try {
        const url = new URL(raw.image);
        if (url.protocol === "https:" && /(^|\.)gopay\.(cz|com|sk)$/i.test(url.hostname)
          && !url.username && !url.password) image = url.href;
      } catch { /* a text label is always present */ }
    }
    wallets.push({ instrument, ...(image ? { image } : {}) });
  }
  return wallets;
}

// Non-blocking, bounded read of the enabled merchant methods. Cache and
// coalesce requests across customers, including failures; never cache secrets
// in the response or affect the existing card flow.
let cached: { wallets: AvailableWallet[]; expiresAt: number } | null = null;
let pending: Promise<AvailableWallet[]> | null = null;
export async function getAvailableGoPayWallets(): Promise<AvailableWallet[]> {
  if (cached && cached.expiresAt > Date.now()) return cached.wallets;
  if (pending) return pending;
  pending = (async () => {
    try {
      const goid = getEnv("GOPAY_GOID");
      if (!goid) throw new Error("missing GoID");
      const token = await getGoPayAccessToken("payment-all");
      const response = await fetch(
        `${getGoPayHost()}/api/eshops/eshop/${encodeURIComponent(goid)}/payment-instruments/EUR?lang=sk`,
        { headers: { Accept: "application/json", Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(3500) },
      );
      if (!response.ok) throw new Error("GoPay instruments unavailable");
      const wallets = parseAvailableWallets(await response.json());
      cached = { wallets, expiresAt: Date.now() + 5 * 60_000 };
      return wallets;
    } catch {
      cached = { wallets: [], expiresAt: Date.now() + 30_000 };
      return [];
    }
  })();
  try { return await pending; } finally { pending = null; }
}
