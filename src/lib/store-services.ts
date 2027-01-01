import { MAXIM_DISPATCH_REPLACEMENT } from "./maxim-guarantee-copy.ts";
// Public service commitments shared by the storefront and discovery feeds.
// A support response is not a deadline for resolving a claim.
export const STORE_SERVICES = {
  email: 'Na e-maily odpovedáme obratom, najneskôr do 24 hodín.',
  advice: 'AI Tomáš vám pomôže vybrať náplň podľa modelu tlačiarne alebo kódu kazety. Ak treba niečo overiť, odporučí vám osobnú pomoc.',
  problem: 'Ak tlačiareň náplň nerozpozná, pošlite nám jej presný model, kód náplne a chybové hlásenie. Pomôžeme vám overiť výber aj postup výmeny.',
  exchange: 'Reklamáciu môžete podať online aj bez registrácie. ' + MAXIM_DISPATCH_REPLACEMENT,
  delivery: 'DPD a GLS doručujú kuriérom na adresu, do boxov aj na výdajné miesta. V pokladni si môžete vybrať aj AlzaBox, ak ho dopravca pre vašu zásielku ponúka.',
  dispatch: 'Ak je celá objednávka skladom a prijmeme ju v pracovný deň do 15:00, spravidla ju odošleme ešte v ten deň. Neskôr prijaté objednávky odosielame najbližší pracovný deň. Pri platbe prevodom čakáme na pripísanie úhrady.',
  transit: 'Zásielku môžete mať v boxe už nasledujúci pracovný deň po odoslaní. DPD a GLS doručujú zvyčajne do 1–2 pracovných dní od prevzatia zásielky.',
  account: 'V účte si môžete uložiť tlačiareň, nastaviť pripomienku výmeny, zopakovať objednávku a využiť vernostné body.',
} as const;

export const STOCK_ESTIMATE = 'Doručenie zvyčajne 1 až 2 pracovné dni po odoslaní. Skladový tovar objednaný v pracovný deň do 15:00 spravidla odošleme v ten deň, pri prevode po úhrade.';
