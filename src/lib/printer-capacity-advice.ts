type Candidate = {
  codes: readonly string[];
  color: unknown;
  pages: number;
};
type Variant = { code: string; pages: number };

// Only manufacturer-documented standard/high-yield families. Never infer that
// different OEM codes are interchangeable simply because their yields differ.
// Canon SK manuals: MF640 (054 / 054 H) and LBP640 (075 / 075 H).
const canonFamilies = /^(?:CRG)?(054|075)(H?)(BK|C|M|Y)$/;
const colorKeys = new Map([
  ["cierna", "BK"], ["black", "BK"], ["bk", "BK"],
  ["azurova", "C"], ["cyan", "C"],
  ["purpurova", "M"], ["magenta", "M"],
  ["zlta", "Y"], ["yellow", "Y"],
]);
const colorNames: Record<string, string> = { BK: "čiernu", C: "azúrovú", M: "purpurovú", Y: "žltú" };

export function printerCapacityAdvice(brand: string, candidates: readonly Candidate[]): string {
  if (brand.toLowerCase() !== "canon") return "";
  const groups = new Map<string, Map<string, Variant | null>>();
  for (const { codes, color, pages } of candidates) {
    if (codes.length !== 1 || !Number.isSafeInteger(pages) || pages <= 0) continue;
    const code = codes[0];
    const match = canonFamilies.exec(code.toUpperCase().replace(/[\s-]/g, ""));
    const colorKey = colorKeys.get(String(color ?? "").trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, ""));
    if (!match || match[3] !== colorKey) continue;

    const [, family, high, shade] = match;
    const key = family + shade;
    let group = groups.get(key);
    if (!group) groups.set(key, group = new Map());
    const previous = group.get(high);
    if (!group.has(high)) group.set(high, { code, pages });
    else if (previous?.pages !== pages) group.set(high, null); // conflicting yields
  }

  for (const [familyAndColor, group] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    const standard = group.get("");
    const high = group.get("H");
    if (!standard || !high || high.pages <= standard.pages) continue;
    const color = colorNames[familyAndColor.slice(3)];
    return `Pre ${color} farbu je ${brand} ${standard.code} štandardná kazeta (${standard.pages.toLocaleString("sk-SK")} strán) a ${brand} ${high.code} vysokokapacitná kazeta (${high.pages.toLocaleString("sk-SK")} strán).`;
  }
  return "";
}
