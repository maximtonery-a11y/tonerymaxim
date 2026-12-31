// Quantities are always sale units. Contents are descriptive and never enter pricing.
type Item = { name?: unknown } | null | undefined;

export function isPack(item: Item) {
  return /\b(?:sada|multipack)\b/i.test(String(item?.name || ""));
}

export function unitLabel(pack: boolean, n: number, adding = false) {
  if (!pack) return "ks";
  return n === 1 ? (adding ? "sadu" : "sada") : n >= 2 && n <= 4 ? "sady" : "sád";
}

export function packContents(item: Item, qty: number) {
  const name = String(item?.name || "");
  if (!isPack(item) || !/\btonerov\b/i.test(name)) return "";
  const count = Number(name.match(/\((\d{1,2})\s*ks\)/i)?.[1]);
  if (!(count > 1)) return "";
  const total = qty * count;
  return `${qty} ${unitLabel(true, qty)} · ${total} ${total <= 4 ? "tonery" : "tonerov"}`;
}
