import type { APIRoute } from "astro";
import { recordProductReviewUnsubscribe, validUnsubscribe } from "../../lib/product-review-suppression.ts";
export const prerender = false;
function page(message: string, form = "", status = 200) {
  return new Response(`<!doctype html><html lang="sk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><title>Hodnotenia produktov | ToneryMAXIM</title></head><body style="font:16px/1.6 system-ui;color:#071d41;max-width:560px;margin:48px auto;padding:24px"><h1>Hodnotenia produktov</h1><p>${message}</p>${form}<p><a href="/">Prejsť na ToneryMAXIM.sk</a></p></body></html>`, {status, headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","X-Robots-Tag":"noindex, nofollow","Referrer-Policy":"no-referrer"}});
}
const invalid = () => page("Odkaz nie je platný. O zrušenie pozvánok môžete požiadať na info@tonerymaxim.sk.", "", 400);
export const GET: APIRoute = ({ url }) => {
  const token = url.searchParams.get("token") || "";
  if (!validUnsubscribe(token)) return invalid();
  // Only a deliberate POST records the withdrawal. Link scanners use GET.
  return page("Chcete zrušiť e-mailové pozvánky ToneryMAXIM na hodnotenie produktov? Správy o objednávkach ani samostatné nastavenie Heureky to nezmení.",
    `<form method="post" action="/api/product-review-unsubscribe"><input type="hidden" name="token" value="${token}"><button type="submit" style="padding:12px 20px;font:inherit;cursor:pointer">Zrušiť pozvánky</button></form>`);
};
export const POST: APIRoute = async ({ request }) => {
  const data = await request.formData();
  const token = String(data.get("token") || "");
  try {
    return await recordProductReviewUnsubscribe(token)
      ? page("Pozvánky na hodnotenie produktov boli zrušené.")
      : invalid();
  } catch { return page("Odhlásenie sa nepodarilo uložiť. Skúste to znova alebo nám napíšte na info@tonerymaxim.sk.", "", 503); }
};
