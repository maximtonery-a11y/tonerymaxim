import { XEROX_REGION_SLUG, XEROX_IDENTIFY_SLUG, XEROX_CODES_SLUG, XEROX_ERROR_SLUG } from '../data/xerox-region-advice.ts';
import { HP_TONER_HELP_LABEL, HP_TONER_HELP_PATH } from './hp-toner-help.ts';

export type AiAdvisorLink = { label: string; url: string };

// Odkazy sú zámerne vyberané iba z pevného zoznamu interných stránok.
// Text zákazníka ani odpoveď modelu nikdy neurčujú cieľovú URL.
export function advisorLinks(advisor: { intent?: unknown; faq?: unknown; sources?: unknown } | null | undefined): AiAdvisorLink[] {
  const intent = String(advisor?.intent || '');
  const faq = String(advisor?.faq || '');
  if (faq === 'xerox-region' || faq === 'xerox-region-error') return [
    ...(faq === 'xerox-region-error' ? [{label:'Xerox nerozpoznáva toner',url:'/poradna/'+XEROX_ERROR_SLUG}] : [{label:'Východná a západná norma Xerox',url:'/poradna/'+XEROX_REGION_SLUG}]),
    {label:'Ako zistiť región tlačiarne',url:'/poradna/'+XEROX_IDENTIFY_SLUG},
    {label:'Prehľad kódov Xerox EEU / WEU',url:'/poradna/'+XEROX_CODES_SLUG},
  ];
  const guideLinks = new Map<string, [string,string]>([
    ['strazca-vymeny',['Strážca výmeny tonera','/toner-bez-starosti']],
    ['opakovat-objednavku',['Moje objednávky','/ucet/objednavky']],
    ['potvrdenie-chyba',['Kontaktovať nás','/kontakt']],
    ['metodika-kompatibility',['Ako overujeme kompatibilitu','/ako-overujeme-kompatibilitu']],
    ['hladat-fotkou',['Hľadať fotkou','/hladat-fotkou']],
    ['vytaznost-kazety',['Výťažnosť tonera','/poradna/co-znamena-vytaznost-tonera']],
    ['xl-kapacita',['Štandardná alebo XL náplň','/poradna/standardny-alebo-xl-toner']],
    ['patent-free',['Renovované tonery a Patent Free','/poradna/renovovany-toner-vyhody-a-obmedzenia']],
  ]);
  const link=guideLinks.get(faq);
  if(link) return [{label:link[0],url:link[1]}];
  if (faq === 'hp-plus-nastavenie') return [{ label: HP_TONER_HELP_LABEL, url: HP_TONER_HELP_PATH }];

  if (intent === 'calendar_overview' && Array.isArray(advisor?.sources)) {
    return (advisor.sources as any[]).filter((source) =>
      source && typeof source.label === 'string' && String(source.url || '') === '/kalendare/'
    ).slice(0, 1).map((source) => ({ label: source.label, url: source.url }));
  }

  if (intent === 'calendar_diary_overview' && Array.isArray(advisor?.sources)) {
    const allowed = new Set([
      '/kalendare/#/?cat=Di%C3%A1re&sub=daily',
      '/kalendare/#/?cat=Di%C3%A1re&sub=weekly',
      '/kalendare/#/?cat=Di%C3%A1re&sub=monthly',
      '/kalendare/#/?cat=Di%C3%A1re&sub=mini',
    ]);
    return (advisor.sources as any[])
      .filter((source) => source && typeof source.label === 'string' && allowed.has(String(source.url || '')))
      .slice(0, 4)
      .map((source) => ({ label: source.label, url: source.url }));
  }

  // Kalendárová odpoveď nesmie nikdy spadnúť na tonerovú poradňu.
  // Produkty majú vlastné, katalógom dodané URL; tento odkaz je iba bezpečný
  // vstup do celej ponuky.
  if (intent === 'calendar_search' && faq === 'calendar-diary-overview') return [
    { label: 'Zobraziť všetky diáre', url: '/kalendare/#/?cat=Di%C3%A1re' },
  ];
  if (intent === 'calendar_search') return [
    { label: 'Celá ponuka kalendárov a diárov', url: '/kalendare/' },
  ];

  if (faq === 'ucet-heslo') return [
    { label: 'Obnoviť heslo', url: '/zabudnute-heslo' },
    { label: 'Prejsť na prihlásenie', url: '/prihlasenie' },
  ];
  if (faq === 'ucet-profil-heslo') return [{ label: 'Otvoriť profil a heslo', url: '/ucet/profil' }];
  if (faq === 'ucet-funkcie') return [{ label: 'Otvoriť zákaznícky účet', url: '/ucet' }];
  if (faq === 'registracia-zlava') return [
    { label: 'Moje odmeny – registračná zľava', url: '/ucet/odmeny' },
    { label: 'Otvoriť košík', url: '/kosik' },
    { label: 'Vytvoriť účet', url: '/registracia' },
    { label: 'Výhody registrácie', url: '/vyhody-registracie' },
  ];
  if (faq === 'registracia-co-uklada') return [
    { label: 'Vytvoriť účet', url: '/registracia' },
    { label: 'Výhody registrácie', url: '/vyhody-registracie' },
  ];
  if (faq === 'vernost-body') return [
    { label: 'Moje body a história', url: '/ucet/vernost' },
    { label: 'Použiť body v košíku', url: '/kosik' },
  ];
  if (['odmena-7-percent', 'vernost-papier'].includes(faq)) return [
    { label: 'Moje odmeny', url: '/ucet/odmeny' },
    { label: 'Otvoriť košík', url: '/kosik' },
  ];
  if (['zlavy-prehlad', 'zlavy-kombinovanie', 'zlava-upresnenie', 'kupony-uplatnenie'].includes(faq)) return [
    { label: 'Moje odmeny a kupóny', url: '/ucet/odmeny' },
    { label: 'Otvoriť košík', url: '/kosik' },
    { label: 'Moje vernostné body', url: '/ucet/vernost' },
  ];
  if (['mnozstevne-zlavy-tonery', 'kalendare-mnozstvo-zlavy'].includes(faq)) return [
    { label: 'Skontrolovať množstvo v košíku', url: '/kosik' },
  ];
  if (faq === 'newsletter-zlava') return [
    { label: 'Newsletter', url: '/newsletter' },
    { label: 'Moje odmeny za nákupy', url: '/ucet/odmeny' },
    { label: 'Otvoriť košík', url: '/kosik' },
  ];
  if (faq === 'akciove-ceny') return [
    { label: 'Zobraziť produkty', url: '/produkty' },
    { label: 'Otvoriť košík', url: '/kosik' },
  ];
  if (intent === 'account') return [
    { label: 'Prihlásenie', url: '/prihlasenie' },
    { label: 'Registrácia', url: '/registracia' },
  ];

  if (faq === 'objednavka-konkretny-stav') return [
    { label: 'Moje objednávky', url: '/ucet/objednavky' },
    { label: 'Kontaktovať nás', url: '/kontakt' },
  ];
  if (faq === 'storno-objednavky') return [{ label: 'Kontaktovať nás', url: '/kontakt' }];
  if (intent === 'order') return [{ label: 'Doprava a doručenie', url: '/doprava-a-platba' }];

  if (['vratenie-tovaru', 'odstupenie-vratenie-penazi'].includes(faq)) return [
    { label: 'Odstúpenie od zmluvy', url: '/odstupenie-od-zmluvy' },
    { label: 'Reklamácie a vrátenie', url: '/reklamacie' },
  ];
  if (intent === 'claim') return [
    { label: 'Online reklamácia', url: '/reklamacia-online' },
    { label: 'Reklamácie a vrátenie', url: '/reklamacie' },
  ];

  if (intent === 'shipping' || intent === 'payment' || /doprava|platba/.test(faq)) {
    return [{ label: 'Doprava a platba', url: '/doprava-a-platba' }];
  }
  if (intent === 'loyalty' || /vernost/.test(faq)) return [
    { label: 'Vernostný program', url: '/vernostny-program' },
    { label: 'Moje odmeny', url: '/ucet/odmeny' },
  ];

  if (faq === 'obchodne-podmienky') return [{ label: 'Obchodné podmienky', url: '/obchodne-podmienky' }];
  if (faq === 'cookies-nastavenie') return [{ label: 'Cookies', url: '/cookies' }];
  if (faq === 'predavajuci-firma') return [{ label: 'O nás', url: '/o-nas' }];
  if (intent === 'legal') return [{ label: 'Ochrana osobných údajov', url: '/ochrana-osobnych-udajov' }];
  if (intent === 'contact' || faq === 'kontakt') return [{ label: 'Kontakt', url: '/kontakt' }];
  if (faq === 'recyklacia-tonerov') return [{ label: 'Spätný odber tonerov', url: '/spatny-odber-tonerov' }];
  if (intent === 'support' || intent === 'diagnostic' || intent === 'compatibility') {
    return [{ label: 'Odborná poradňa', url: '/poradna' }];
  }
  return [];
}
