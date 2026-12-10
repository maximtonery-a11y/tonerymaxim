export const HP_TONER_HELP_SLUG = 'hp-plus-a-kompatibilne-tonery-nastavenie-tlaciarne';
export const HP_TONER_HELP_PATH = `/poradna/${HP_TONER_HELP_SLUG}`;
export const HP_TONER_HELP_LABEL = 'HP+ a kompatibilné tonery: čo nastaviť';

export const HP_FIRMWARE_GUIDE = "/poradna/aktualizacia-firmveru-a-kompatibilny-toner";
export const HP_FIRMWARE_CHECK =
  "Pošlite nám celý model tlačiarne, kód tonera, verziu firmvéru a presné chybové hlásenie. Pred objednaním preveríme, či vieme dodať náplň s čipom vhodným pre túto verziu firmvéru.";

export function hpFirmwareSupportFamily(codes: string[]): string {
  for (const code of codes) {
    if (/^W221[0-3][AX]$/.test(code)) return "HP 207A/207X";
    if (/^W203[0-3][AX]$/.test(code)) return "HP 415A/415X";
    if (/^W241[0-3]A$/.test(code)) return "HP 216A";
    if (/^CF259[AX]$/.test(code)) return "HP 59A/59X";
  }
  return "";
}
