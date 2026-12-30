import type { APIRoute } from "astro";
import { getAvailableGoPayWallets } from "../../lib/gopay-available-methods";

export const prerender = false;
export const GET: APIRoute = async () => {
  // The card, COD and bank transfer choices are never held up by this endpoint.
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const wallets = await Promise.race([
      getAvailableGoPayWallets(),
      new Promise<[]>(resolve => { timer = setTimeout(() => resolve([]), 4500); }),
    ]);
    return new Response(JSON.stringify({ ok: true, wallets }), {
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    });
  } finally { if (timer) clearTimeout(timer); }
};
