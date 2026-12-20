// Format only information already present on this offer. Do not infer quantity from CMYK.
const tonerColor: Record<string, string> = {
  "čierna": "čierny", "azúrová": "azúrový", "purpurová": "purpurový", "žltá": "žltý",
};

function packTitle(title: string, material: string): string {
  const match = title.match(/^Kompatibilné pre (.+) – sada(?: (?:atramentových náplní|atramentových jednotiek|tonerov))?(?: (nefunguje v HP\+|6-farebná))?(?: \(([2-9]) ks\))?$/u);
  const renovated = title.match(/^Renovovaná sada(?: atramentových náplní| tonerov)? pre (.+) \(([2-9]) ks(?:, (čip T12))?\)$/u);
  if (!match && !renovated) return title;
  const type = renovated ? "Renovovaná" : "Kompatibilná";
  const reference = (renovated?.[1] ?? match![1]).replace(/\s+\/\s+/g, "/");
  const count = renovated?.[2] ?? match?.[3];
  const note = renovated?.[3] ?? match?.[2];
  const units = material === "toner" ? "tonerov" : "náplní";
  const result = [type, "sada", count, units, "pre", reference].filter(Boolean).join(" ");
  return note ? result + " – " + note : result;
}

export function shoppingTitle(title: string, label: string, material: string, primary: string, description: string, color = ""): string {
  if (label === "ads-set") {
    const pack = packTitle(title, material);
    return pack.length <= 150 ? pack : title;
  }
  // Only an unqualified single cartridge. Never infer a colour from the OEM suffix.
  const plain = material === "toner" && (label === "ads-standard" || label === "ads-premium")
    && title.match(/^Renovovaný toner pre ((?:[A-Z][a-z]+|[A-Z]+|Konica Minolta) [A-Z0-9-]*\d[A-Z0-9-]*(?: \([A-Z0-9-]+\))?)$/u);
  const shade = color.trim().toLocaleLowerCase("sk");
  if (plain && Object.hasOwn(tonerColor, shade) && description.startsWith(plain[1] + " renovovaný toner.")) {
    const colored = `Renovovaný ${tonerColor[shade]} toner pre ${plain[1]}`;
    if (colored.length <= 150) return colored;
  }
  const normalized = title
    .replace(/^Kompatibilný toner pre (.+) – (čierna|azúrová|purpurová|žltá)$/u,
      (_, code, color) => `Kompatibilný ${tonerColor[color]} toner pre ${code}`)
    .replace(/^Kompatibilná atramentová náplň pre (.+) – (čierna|azúrová|purpurová|žltá)$/u,
      "Kompatibilná $2 atramentová náplň pre $1")
    .replace(/^Kompatibilné pre (.+) (čierny|azúrový|purpurový|žltý) kompatibilný toner$/u,
      "Kompatibilný $2 toner pre $1")
    .replace(/^Kompatibilné pre (.+) (čierna|azúrová|purpurová|žltá) kompatibilná atramentová náplň$/u,
      "Kompatibilná $2 atramentová náplň pre $1")
    .replace(/^Kompatibilné pre HP Universal Ink 1 atrament (čierna|azúrová|purpurová|žltá) kompatibilná náplň 000 ml$/u,
      "Kompatibilná $1 náplň pre HP Universal Ink, 1 000 ml");
  let result = normalized;
  if (/^CRG-075H?$/.test(primary)) {
    result = result.replace(/pre Canon (636[2-9]C002)$/u, `pre Canon ${primary} ($1)`);
  }
  // The declared yield must follow the exact cartridge in the catalogue summary.
  if (/^CRG-067H?BK$/.test(primary) && result === `Kompatibilný čierny toner pre Canon ${primary}`) {
    const pages = description.match(/^Canon (CRG-067H?BK) čierny kompatibilný toner\. (\d[\d ]{2,6}) strán\./u);
    if (pages?.[1] === primary) {
      const count = Number(pages[2].replaceAll(" ", ""));
      if (count > 0) result += ", " + count.toLocaleString("sk").replaceAll("\u00a0", " ") + " strán";
    }
  }
  return result.length <= 150 ? result : title;
}

export function shoppingDescription(description: string, primary: string): string {
  const text = description.replace(/\. kapacita /gu, ". Kapacita ").replace(/\.{2,}(?=\s|$)/gu, ".")
    .replace(/\. (?:Kompatibiln[ýá]|Renovovan[ýá]) (?:toner|atramentová náplň)\. Určené pre tlačiarne /gu,
      ". Určené pre tlačiarne ");
  return primary && !text.toUpperCase().includes(primary.toUpperCase())
    ? `Kód náplne: ${primary}. ${text}` : text;
}

/**
 * Final Shopping presentation only, after both the standard formatter and
 * the reviewed creative override. Retain the non-OEM qualifier required by
 * Google, then move the actual reference ahead of generic product words.
 * Never invent a reference, quantity, manufacturer or variant.
 */
export function frontloadShoppingTitle(title: string, verifiedManufacturer = ""): string {
  const match = title.match(/^(Kompatibiln[ýáé]|Renovovan[ýáé])\s+(?:(.+?)\s+)?pre\s+(.+)$/u);
  if (!match) return title;
  const [, qualifier, kind = "", right] = match;
  const brandMatch = right.match(/^(Konica Minolta|Hewlett Packard|HP|Canon|Brother|Epson|Xerox|Samsung|Lexmark|Kyocera|OKI|Ricoh|Dell|Utax|Toshiba|Panasonic|Sharp|Pantum|Dymo|IBM|Develop|Minolta|Philips|STAR|Seikosha|Selex|Olivetti|Citizen|Fujitsu|Casio)\s+(.+)$/iu);
  if (!brandMatch) return title;
  const [, brand, body] = brandMatch;
  // Match a leading catalogue reference, including combined codes, spaces
  // around slashes, Canon C-EXV numbers and the displayed numerical alias.
  // Non-reference names (e.g. Universal Ink) are intentionally left alone.
  const referenceMatch = body.match(/^((?:(?:C[- ]?EXV|No\.?|Phaser|WorkCentre|AcuLaser|magicolor)\s+)?(?=[A-Z0-9._/+×–-]*\d)[A-Z0-9][A-Z0-9._/+×–-]*(?:\s*\/\s*(?:(?:Phaser|WorkCentre)\s+)?(?=[A-Z0-9._/+×–-]*\d)[A-Z0-9][A-Z0-9._/+×–-]*)*(?:\s+\((?=[A-Z0-9._/+×–-]*\d)[A-Z0-9][A-Z0-9._/+×–-]*\))?)(?=\s|$|,)(.*)$/iu);
  if (!referenceMatch) return title;
  const [, reference, remainder] = referenceMatch;
  const tail = remainder.trim().replace(/^(?:[–—-]|,)\s*/, "");
  const lead = `${qualifier} ${reference} pre ${brand}`;
  // A curated "sada pre ... – 4 tonery" already contains the number and
  // the specific contents. Keep both; do not infer a count from CMYK.
  const joiner = kind === "sada" && /^\d+\s/u.test(tail) ? ", " : " ";
  const details = kind && tail ? kind + joiner + tail : kind || tail;
  const candidate = details ? `${lead} – ${details}` : lead;
  // Use a compact separator instead of cutting off the last variant.
  const compact = [lead, kind, tail].filter(Boolean).join(" ");
  const formatted = candidate.length <= 150 ? candidate : compact.length <= 150 ? compact : title;
  // Only a genuinely verified third-party maker supplied by the existing
  // publication policy may be named. Never use the printer brand as the maker.
  const maker = verifiedManufacturer.replace(/\s+/g, " ").trim();
  if (maker && !formatted.toLocaleLowerCase("sk").includes(maker.toLocaleLowerCase("sk"))) {
    const branded = `${formatted} – ${maker}`;
    if (branded.length <= 150) return branded;
  }
  return formatted;
}
