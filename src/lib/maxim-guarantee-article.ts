import { MAXIM_DEFECTS, MAXIM_FIRST_USE, MAXIM_REFUND, MAXIM_FREE_REMEDY, MAXIM_SET_SHORT, MAXIM_READY_SCOPE } from "./maxim-guarantee-copy.ts";

/** Different customer questions need different answers, not the same banner everywhere. */
export function maximGuaranteeArticleCopy(slug: string): { heading: string; text: string } | undefined {
  if (/bez-cipu|hp-plus|^hp-plus|hp\+/.test(slug)) return {
    heading: "Najprv overte čip a režim tlačiarne",
    text: "MAXIM Garancia kompatibility aj predĺžená záruka sa vzťahujú len na výslovne označené náplne. Kazety bez čipu, ktoré ho potrebujú, do programu nepatria; označené plne funkčné výrobky, ktoré čip nepotrebujú, áno. Nepodporovaný režim HP+ zostáva výnimkou. Pri nejasnom modeli požiadajte AI Tomáša o overenie pred nákupom.",
  };
  if (/firmver|supply-memory-error|nerozpozn|replace-toner/.test(slug)) return {
    heading: "Čo ak tlačiareň náplň odmietne?",
    text: "Pre náplne označené MAXIM Garanciou kompatibility: " + MAXIM_FIRST_USE + " " + MAXIM_REFUND,
  };
  if (/^xerox-|oem-kodu|vybrat-toner|vybere-naplne/.test(slug)) return {
    heading: "Ak sa pomýlime pri odporúčaní náplne",
    text: "Porovnajte kód kazety s presným modelom tlačiarne. Pri náplni označenej MAXIM Garanciou kompatibility nárok neodmietneme iba preto, že výber bol nesprávny, ak sme vám nesprávnu náplň odporučili. " + MAXIM_FIRST_USE,
  };
  if (/sada|sady|multipack|cmyk/.test(slug)) return { heading: "Garancia pri nákupe sady", text: MAXIM_SET_SHORT + " " + MAXIM_FIRST_USE };
  if (/kompatibil/.test(slug)) return {
    heading: "Čo kryje MAXIM predĺžená záruka na kompatibilnú náplň?",
    text: MAXIM_DEFECTS + " Kryje napríklad chybný čip, únik prášku alebo atramentu či chybnú tlač spôsobenú vadou náplne. " + MAXIM_FREE_REMEDY + " " + MAXIM_SET_SHORT + " " + MAXIM_READY_SCOPE,
  };
  return undefined;
}
