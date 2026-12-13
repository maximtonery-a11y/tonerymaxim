// One line only. Personal discounts, other items and payment fees belong to checkout.
export function lineEstimate(price, input, bulk) {
  const qty = Math.max(1, Math.min(99, Math.trunc(Number(input) || 1)));
  const rate = !bulk ? 0 : qty >= 4 ? .25 : qty >= 2 ? .1 : 0;
  const gross = Math.round(Number(price) * qty * 100);
  const discount = Math.round(gross / 100 * rate * 100);
  const total = gross - discount;
  return { qty, gross, discount, total, missing: Math.max(0, 2900 - total) };
}
