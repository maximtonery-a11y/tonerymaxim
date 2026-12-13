export function productRating(p: Record<string, any>) {
  const count = Number(p.rating_count);
  const average = Number(p.average_rating);
  if (
    !Number.isSafeInteger(count) ||
    count < 1 ||
    !(average >= 1 && average <= 5)
  )
    return null;
  const unit =
    count === 1 ? "hodnotenie" : count < 5 ? "hodnotenia" : "hodnotení";
  return {
    count,
    average,
    label:
      average.toFixed(1).replace(".", ",") + "/5 (" + count + " " + unit + ")",
  };
}

export function compactYield(raw: unknown) {
  const value = String(raw || "").trim();
  const parts = value.split(/\s*;\s*/);
  if (
    parts.length === 4 &&
    ["Čierna", "Azúrová", "Purpurová", "Žltá"].every((name, i) =>
      parts[i].startsWith(name + ":"),
    )
  ) {
    const numbers = parts.map((p) => p.split(":")[1].trim());
    if (numbers[1] === numbers[2] && numbers[2] === numbers[3])
      return "Čierna " + numbers[0] + "\nC, M, Y po " + numbers[1];
  }
  return value;
}
