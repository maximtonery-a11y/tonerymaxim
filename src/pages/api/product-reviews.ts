import type { APIRoute } from "astro";
import { readCustomerSession } from "../../lib/auth-session";
import {
  address,
  feedback,
  validEmail,
  validId,
} from "../../lib/review-policy";
import {
  claim,
  fingerprint,
  ownReview,
  personal,
  published,
  purchaseFor,
  reviewMail,
  reviewProduct,
  storeReview,
} from "../../lib/product-reviews";
const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
export const POST: APIRoute = async ({ request, cookies }) => {
  if (
    !request.headers.get("content-type")?.startsWith("application/json") ||
    Number(request.headers.get("content-length")) > 10000
  )
    return reply({}, 400);
  const data = await request.json().catch(() => null);
  if (
    !validId(data?.id) ||
    !["list", "check", "request", "save"].includes(data.action)
  )
    return reply({}, 400);
  const { id, action } = data;
  try {
    const product = await reviewProduct(id);
    if (!product) return reply({}, 404);
    if (action === "list") {
      if (!validId(data.page) || data.page > 1000) return reply({}, 400);
      return reply({ reviews: await published(id, data.page) });
    }
    if (action === "request") {
      const email = String(data.email || "")
        .trim()
        .toLowerCase();
      if (!validEmail(email)) return reply({}, 400);
      if (await claim("email-" + fingerprint(email), 180000)) {
        const order = await purchaseFor(id, { email });
        if (order) await reviewMail(order, [product], false);
      }
      return reply({ requested: true });
    }
    const session = readCustomerSession(cookies);
    const token = typeof data.token === "string" ? data.token : "";
    const order = await purchaseFor(id, session || { email: "" }, token);
    if (!order)
      return reply({ eligible: false }, action === "save" ? 403 : 200);
    if (action === "check")
      return reply({
        eligible: true,
        existing: personal(await ownReview(id, address(order))),
      });
    // A shipment notification is not carrier proof of delivery. Require the buyer’s own confirmation.
    if (order.status === "tm-shipped" && data.received !== true) return reply({}, 400);
    const input = feedback(data.stars, data.text);
    if (!input) return reply({}, 400);
    const saved = await storeReview(id, order, input);
    return reply({ saved }, saved ? 200 : 409);
  } catch {
    return reply({ error: "Hodnotenie momentálne nie je dostupné." }, 503);
  }
};
