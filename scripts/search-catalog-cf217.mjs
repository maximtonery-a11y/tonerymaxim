// Reviewed product pages. Model-only toner queries go to a comparison, never to the drum.
const base = 'https://www.tonerymaxim.sk/produkt/';
const models = ['M102a', 'M102w', 'M130a', 'M130fn', 'M130fw', 'M130nw'];
const options = new Map([
  ['37635', {code:'CF217A', slug:'hp-cf217a-17a-kompatibilny-toner', pages:'1 600',
    queries:['cf217a', 'toner cf217a', 'hp 17a', 'toner hp 17a', 'kompatibilný toner hp cf217a']}],
  ['37650', {code:'CF217XXL', slug:'hp-cf217xxl-kompatibilny-toner', pages:'5 000',
    queries:['cf217xxl', 'toner cf217xxl', 'kompatibilný toner hp cf217xxl']}],
]);
const drum = {code:'DR-2300', drum:true, queries:[
  'dr2300', 'dr 2300', 'brother dr2300', 'brother dr 2300', 'valec brother dr 2300',
  'optický valec brother dr2300', 'kompatibilný valec brother dr 2300',
]};

export function reviewedOffer(p) {
  if (p.cfChoice) return {code:'CF217', model:p.model, compare:true};
  if (p.isSet || p.refurbished || p.color !== 'Čierna') return;
  if (p.kind === 'drum' && p.brand === 'Brother' && p.id === '37507' &&
      p.url === base + 'brother-dr-2300-cierny-kompatibilny-opticky-valec' && p.terms.includes('optický valec brother dr 2300')) {
    return drum;
  }
  const offer = options.get(p.id);
  if (offer && p.kind === 'toner' && p.brand === 'HP' && p.url === base + offer.slug &&
      p.terms.includes('hp ' + offer.code.toLowerCase()) && p.reviewedYield === offer.pages) {
    if (['M102a','M102w'].every(m=>p.reviewedModels?.includes(m))) return {...offer, stage:true, cf217:true};
  }
}

export function addTonerChoices(products, selection, assigned, identity) {
  const pair = [...options.keys()].map(id=>products.find(p=>p.id === id));
  if (!pair.every(p=>p && reviewedOffer(p)?.stage)) return;
  function add(model, queries) {
    const p = {id:'choice-CF217-' + (model || 'both'), choice:true, cfChoice:true, model,
      brand:'HP', kind:'toner', url:'https://www.tonerymaxim.sk/produkty?s=CF217&type=compatible'};
    for (const q of queries) {
      if (assigned.has(identity(q))) continue;
      selection.set(q,p);
      assigned.add(identity(q));
    }
  }
  add('', ['hp cf217', 'toner hp cf217', 'cf217']);
  for (const model of models) {
    if (!pair.every(p=>p.reviewedModels.includes(model))) continue;
    const series = model.startsWith('M130') ? 'laserjet pro mfp ' : 'laserjet pro ';
    const m = model.toLowerCase();
    add(model, ['toner hp ' + m, 'toner hp ' + series + m, 'toner pre hp ' + m]);
  }
}

export function reviewedCopy({code, model, compare, drum, pages}) {
  const delivery = 'Pri objednávke od 29 € po zľavách máte dopravu zdarma.';
  const footer = ['Overte si model tlačiarne', 'ToneryMAXIM.sk', 'Doprava zdarma od 29 €'];
  if (drum) return {pinDescription:true,
    headlines: [
      "Kompatibilný valec DR-2300",
      "Optický valec pre Brother",
      "Životnosť asi 12 000 strán",
      "Pre Brother DCP-L2500D",
      "Aj pre Brother HL-L2300D",
      "Hlási tlačiareň výmenu valca?",
      "Valec bez tonerovej kazety",
      "Overte si označenie DR-2300",
      "Zoznam vhodných tlačiarní",
      "Poradíme s výberom dielu",
      "Uložte si tlačiareň do účtu",
      "Vernostné body za nákup",
      "Doručenie aj do boxu",
      "Objednajte si čierny valec",
      "ToneryMAXIM.sk",
    ],
    descriptions: [
      "Kompatibilný čierny optický valec DR-2300 pre Brother. Toner sa predáva samostatne.",
      "Valec pre Brother DCP-L2500D a HL-L2300D má životnosť približne 12 000 strán.",
      "Pri výzve na výmenu valca skontrolujte kód DR-2300 na pôvodnom valci.",
      "Pri nákupe od 29 € po zľavách máte dopravu zdarma do boxu aj na adresu.",
    ],
  };
  if (compare) {
    const printer = model?.startsWith('M130') ? 'HP LaserJet Pro MFP ' + model : 'HP LaserJet Pro ' + model;
    return {
      pinnedHeadlines: 2,
      headlines: [
        model ? 'Toner pre HP ' + model : 'Čierne tonery HP CF217',
        model ? printer : 'HP CF217A a CF217XXL',
        model ? 'CF217A alebo CF217XXL' : 'Dve kazety pre LaserJet Pro',
        'Čierne kompatibilné tonery',
        'Náhrada za HP 17A',
        'CF217A na cca 1 600 strán',
        'XXL na približne 5 000 strán',
        'Porovnajte cenu za stranu',
        'Vyberte si podľa výťažnosti',
        'Na častú tlač skúste XXL',
        'Overte si kód na kazete',
        'Pozrite si obe možnosti',
        'Objednajte si toner online',
        'Kuriér alebo výdajný box',
        'ToneryMAXIM.sk',
      ],
      descriptions: [
        model
          ? 'Hľadáte toner pre ' + printer + '? Porovnajte dve čierne kompatibilné kazety.'
          : 'Hľadáte toner HP CF217? Porovnajte dve čierne kompatibilné kazety pre HP LaserJet Pro.',
        'CF217A vystačí približne na 1 600 strán a CF217XXL približne na 5 000 strán.',
        'Porovnajte si cenu za 1 000 strán. Pred nákupom skontrolujte kód na pôvodnej kazete.',
        delivery,
      ],
    };
  }
  return {pinDescription:true, headlines:[
    'Kompatibilný toner HP ' + code, code === 'CF217A' ? 'Náhrada za HP 17A' : 'Na častú čiernobielu tlač',
    'Približne ' + pages + ' strán', 'Pre HP LaserJet Pro M102w', 'Objednajte si čierny toner', ...footer,
  ], descriptions:[
    'Čierny kompatibilný toner ' + code + ' pre tlačiarne HP vytlačí približne ' + pages + ' strán.',
    'Hodí sa do tlačiarní HP LaserJet Pro M102a a M102w.',
    'Pred objednaním skontrolujte kód kazety a kompatibilitu so svojou tlačiarňou.', delivery,
  ]};
}
