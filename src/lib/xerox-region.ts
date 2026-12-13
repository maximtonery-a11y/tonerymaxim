type Cartridge = {
  name?: string;
  color?: string;
  compatible_printers?: string[];
  printers?: string[];
  detail_url?: string;
  price?: number | string;
  slug?: string;
};
export function regionOf(item: Cartridge) {
  const name = item.name || "";
  if (!/^Xerox\b/i.test(name)) return "";
  const east = /\bEEU\b|východn[áa] norma/i.test(name);
  const west = /\bWEU\b|západn[áa] norma/i.test(name);
  return east === west ? "" : east ? "EEU" : "WEU";
}

function code(item: Cartridge) {
  const keys = item.name?.toUpperCase().match(/\b\d{3}R\d{5}\b/g);
  return keys?.length === 1 && !/CMYK|\bsada\b/i.test(item.name || "")
    ? keys[0]
    : undefined;
}
const models = (p: Cartridge) =>
  p.compatible_printers?.length ? p.compatible_printers : p.printers || [];
export function regionalOptions(product: Cartridge, catalog: Cartridge[]) {
  const region = regionOf(product);
  if (!region) return;
  const own = code(product);
  const options = new Map<
    string,
    { region: string; path: string; models: string[] }
  >();
  if (own && product.color) {
    for (const other of catalog) {
      const area = regionOf(other);
      if (!area || other.color !== product.color || !(Number(other.price) > 0))
        continue;
      const key = code(other);
      if (
        !key ||
        key === own ||
        options.has(key) ||
        !other.slug ||
        !/^[a-z0-9-]+$/i.test(other.slug)
      )
        continue;
      const common = models(other).filter((m) => models(product).includes(m));
      if (common.length)
        options.set(key, {
          region: area,
          path: "/produkt/" + other.slug,
          models: common,
        });
    }
  }
  return { region, own, options: Object.fromEntries(options) };
}

// A supplies report is not evidence of region. Never derive an OEM code
// from the country of sale, a serial number or an unverified region number.
export function printerGuide(model: string) {
  const name = model.trim().replace(/^Xerox\s+/i, "");
  if (/^(C230|C235|C310|C315|B305|B310|B315)(DNI|V)?$/i.test(name))
    return {
      direct: true,
      steps: "Nastavenia → Riešenie problémov → Testovacie stránky kvality tlače. Na výtlačku hľadajte región tlačiarne. Pri chybe regiónu 42 označuje prvá číslica po 42 tlačiareň a druhá kazetu.",
    };
  if (/^(Phaser 6500|WorkCentre 6505)(DN|N)?$/i.test(name))
    return {
      direct: true,
      steps: (/6505/.test(name) ? "Systém" : "Menu") +
        " → Informačné stránky → Konfigurácia → OK. Región tlačiarne nájdete na výtlačku v časti Všeobecné (General).",
    };
  const reports: [RegExp, string][] = [
    [/^Phaser 3020(BI)?$/i, "Na nečinnej tlačiarni podržte tlačidlo WPS približne 15 sekúnd, kým zelená kontrolka nesvieti súvisle. Vytlačí sa prehľad spotrebného materiálu."],
    [/^Phaser (3052|3260)(DI|DN|DNI)?$/i, "Na nečinnej tlačiarni podržte tlačidlo Stop približne 6 sekúnd. Vytlačí sa prehľad spotrebného materiálu."],
    [/^WorkCentre (3025|3225|3315|3325)(BI|NI|DN|DNI|DNM)?$/i, "Stav zariadenia → Informačné stránky → Informácie o spotrebnom materiáli (Supplies Info) → OK."],
    [/^WorkCentre 3215(NI)?$/i, "Informačné stránky → Informácie o spotrebnom materiáli (Supplies Info)."],
    [/^WorkCentre (3210|3220)(N|DN)?$/i, "Menu → System Setup → Maintenance → Supplies Life → Supplies Info."],
    [/^WorkCentre 3550(M|T|TM|TS|TSM|X|XT|XTS)?$/i, "Stav zariadenia → System Setup → Maintenance → Supplies Life → Supplies Info. Ak je potrebný prístup správcu, použite štítok kazety."],
    [/^Phaser (3320|3330)(DN|DNI|DNM)?$/i, "Menu → Information → Supplies Info. Vyberte toner."],
    [/^WorkCentre (3335|3345)(DNI)?$/i, "Stav zariadenia → Spotrebný materiál (Supplies). Vyberte toner."],
    [/^Phaser 3635MFP$/i, "Ak používate CentreWare Internet Services, otvorte Status → Consumables."],
    [/^(Phaser (6000|6010)|WorkCentre 6015)(B|N|NI)?$/i, "Pri farebnej tlačiarni porovnajte štítok funkčnej kazety rovnakej farby alebo jej balenia. Samotná farba ani stav náplne neurčujú región."],
  ];
  const report = reports.find(([pattern]) => pattern.test(name));
  return report ? { direct: false, steps: report[1] } : null;
}

export function printerGuides(product: Cartridge) {
  if (!regionOf(product)) return [];
  const groups = new Map<string, { direct: boolean; steps: string; models: string[] }>();
  for (const model of models(product)) {
    const guide = printerGuide(model);
    if (!guide) continue;
    const group = groups.get(guide.steps) ?? { ...guide, models: [] };
    group.models.push(model);
    groups.set(guide.steps, group);
  }
  return [...groups.values()];
}
