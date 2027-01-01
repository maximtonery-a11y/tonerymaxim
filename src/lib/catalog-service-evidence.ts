import { MAXIM_GUARANTEE_CURRENT as maxim, MAXIM_COMPATIBILITY_LABEL, MAXIM_WARRANTY_LABEL, MAXIM_COMPATIBILITY_PATH, MAXIM_WARRANTY_PATH, MAXIM_FIRST_USE, MAXIM_DEFECTS, MAXIM_CHIP_FACT, MAXIM_CHIP_SUPPORT, MAXIM_DISPATCH_REPLACEMENT } from './maxim-guarantee-copy.ts';
import { STORE_SERVICES as service } from './store-services.ts';
import { supplierCurrentChipGuarantee } from './product-chip.ts';

type SupplyKind = 'toner' | 'general';
export function compatibleCatalogService(products: Record<string, any>[], kind: SupplyKind) {
  const compatible = products.filter(product => product.product_type_key === 'compatible');
  if (!compatible.length) return undefined;
  const hasCurrentChip = compatible.some(product => Boolean(supplierCurrentChipGuarantee(product)));
  const issueLink = kind === 'toner'
    ? { href: '/poradna/tlaciaren-po-vymene-nerozpoznala-toner', label: 'Tlačiareň nerozpoznala toner' }
    : { href: '/poradna/kategoria/riesenie-problemov', label: 'Pomoc pri probléme s náplňou' };
  return {
    heading: 'Pomoc s kompatibilnou náplňou, reklamácia a doručenie',
    intro: 'S výberom náplne aj s problémami po výmene vám poradí AI Tomáš. ' + service.email,
    links: [
      { ...issueLink, description: service.problem },
      ...(compatible.some(product => product.maxim_guarantee_version === maxim.version) ? [{ href: MAXIM_COMPATIBILITY_PATH, label: MAXIM_COMPATIBILITY_LABEL, description: MAXIM_FIRST_USE }, { href: MAXIM_WARRANTY_PATH, label: MAXIM_WARRANTY_LABEL, description: MAXIM_DEFECTS }] : []),
      ...(hasCurrentChip ? [{
        href: '/poradna/aktualizacia-firmveru-a-kompatibilny-toner',
        label: 'Aktuálne čipy a pomoc po aktualizácii firmvéru',
        description: MAXIM_CHIP_FACT + ' ' + MAXIM_CHIP_SUPPORT,
      }] : []),
      { href: '/reklamacia-online', label: 'Online reklamácia a rýchla výmena', description: service.exchange },
      { href: '/doprava-a-platba', label: 'DPD a GLS: kuriér, boxy aj výdajné miesta', description: service.delivery + ' ' + service.transit },
      { href: '/odstupenie-od-zmluvy', label: 'Vrátenie tovaru do 14 dní', description: 'Spotrebiteľ môže pri splnení podmienok odstúpiť od zmluvy do 14 dní od prevzatia tovaru.' },
      { href: 'https://obchody.heureka.sk/tonerymaxim-sk/recenze/', label: 'Nezávislé hodnotenia obchodu na Heureke', description: 'Skúsenosti zákazníkov s nákupom, doručením a komunikáciou. Ide o hodnotenia obchodu, nie konkrétnej náplne.' },
    ],
  };
}

// Short, visible evidence on the model landing page, before the product list.
// Build from the *selected* offers: never suggest a chip guarantee or compatible
// supplies on an original-only filter, an empty listing, or a missing model.
export function modelServiceSummary(products: Record<string, any>[], kind: SupplyKind) {
  const evidence = compatibleCatalogService(products, kind);
  if (!evidence) return undefined;
  const [issue] = evidence.links;
  const firmware = evidence.links.find(link => link.href === '/poradna/aktualizacia-firmveru-a-kompatibilny-toner');
  return {
    support: { href: issue.href, label: kind === 'toner' ? 'Pomoc pri nerozpoznaní tonera' : 'Pomoc pri probléme s náplňou' },
    response: service.email,
    claim: { href: '/reklamacia-online', label: 'Online reklamácia aj bez registrácie' },
    exchange: MAXIM_DISPATCH_REPLACEMENT,
    delivery: { href: '/doprava-a-platba', label: 'DPD a GLS: kuriér, boxy aj výdajné miesta' },
    firmware: firmware ? {
      href: firmware.href,
      label: 'Garancia aktuálnej verzie čipu',
      detail: 'od dodávateľa pri kazetách s touto garanciou v detaile produktu.',
    } : undefined,
  };
}

export const repeatPurchaseSection = {
  heading: 'Kompatibilné tonery pre firmy a pravidelný nákup',
  paragraphs: [
    'Pre malé firmy a kancelárie pomáhame s výberom podľa presného modelu tlačiarne alebo OEM kódu. Pri pravidelnom odbere nemusíte zakaždým hľadať tú istú náplň.',
    service.account + ' V zákazníckom účte sú faktúry, história objednávok a reklamácie. Pred opakovaním objednávky zobrazíme aktuálne ceny a dostupnosť.',
  ],
  bullets: [
    'Vyhľadanie správnej náplne podľa fotografie a uloženie tlačiarne.',
    'Pripomienka výmeny tonera a opakovaný nákup z histórie.',
    'Pri rovnakom kompatibilnom produkte 2–3 ks so zľavou 10 %, od 4 ks so zľavou 25 %. Zľava sa uplatní v košíku.',
  ],
};
