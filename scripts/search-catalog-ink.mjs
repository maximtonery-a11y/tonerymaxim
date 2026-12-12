// Reviewed SK product IDs and slugs. Do not infer a colour from a printer series.
const sets = [
  ['36582','Epson','T1285','epson-t1285-multipack-kompatibilne-atramentove-naplne','Stylus SX230 a SX235W'],
  ['36740','HP','364XL','hp-364xl-multipack-kompatibilne-atramentove-naplne','DeskJet 3070A a 3520'],
  ['52639','HP','940XL','hp-940xl-cmyk-kompatibilna-sada-atramentovych-naplni','OfficeJet Pro 8500 a 8500A'],
  ['52783','HP','924e','hp-924e-cmyk-kompatibilna-sada-atramentovych-naplni-nefunguje-v-hp','OfficeJet Pro 8122 a 8124'],
];
const singles = [
  ['36724','940XL','C4906AE','Čierna','black','2 090'],
  ['36725','940XL','C4907AE','Azúrová','cyan','1 690'],
  ['36726','940XL','C4908AE','Purpurová','magenta','1 690'],
  ['36727','940XL','C4909AE','Žltá','yellow','1 690'],
  ['51536','924e','4K0V0NE','Čierna','black','1 000'],
  ['51538','924e','4K0U7NE','Azúrová','cyan','800'],
  ['51540','924e','4K0U8NE','Purpurová','magenta','800'],
  ['51542','924e','4K0U9NE','Žltá','yellow','800'],
];
const offers = new Map();
for (const [id,brand,series,slug,models] of sets) {
  const base = (brand + ' ' + series).toLowerCase();
  const queries = [base + ' multipack'];
  if (series === 'T1285') queries.push(base);
  offers.set(id, {brand,series,slug,models,queries,code:series,color:'CMYK',set:true,stage:true});
}
for (const [id,series,code,color,english,pages] of singles) {
  const part = code.toLowerCase();
  const slug = series === '940XL' ? 'hp-' + part + '-no-940xl-kompatibilna-atramentova-napln'
    : 'kompatibilna-kazeta-pre-hp-924e-' + part + '-' + english + '-nefunkcne-v-programe-hp-' + pages.replace(' ','') + '-stran';
  const models = sets.find(row => row[2] === series)[4];
  offers.set(id, {brand:'HP',series,code,color,slug,pages,models,set:false,stage:true,
    queries:[part, 'hp ' + part, 'hp ' + series.toLowerCase() + ' ' + color.toLowerCase()]});
}

export function inkOffer(p) {
  if (p.kind !== 'ink' || p.refurbished) return;
  const item = offers.get(p.id);
  if (!item || p.brand !== item.brand || p.isSet !== item.set || p.color !== item.color ||
      p.url !== 'https://www.tonerymaxim.sk/produkt/' + item.slug) return;
  const term = item.set ? 'sada ' + item.brand + ' ' + item.series : 'hp ' + item.code;
  if (!p.terms.includes(term.toLowerCase())) return;
  return item;
}

// A depleted feed must not turn a family lookup into a single-colour ad.
export const isInkFamily = term => /^(?:náplň |náplne )?hp (?:924e|940xl)$/.test(term);

// A plain series should lead to a choice, not a single cartridge or the four-pack.
// These two fixed list URLs never enter the feed product count.
export function addInkChoices(products, selection, assigned, identity) {
  const byId = new Map(products.map(p=>[p.id,p]));
  for (const series of ['940XL','924e']) {
    const term = 'hp ' + series.toLowerCase();
    const members = [...offers].filter(([,offer])=>offer.series === series);
    if (!members.every(([id,offer])=>byId.has(id) && inkOffer(byId.get(id)) === offer)) continue;
    const choice = {id:'choice-' + series,kind:'ink',brand:'HP',series,choice:true,
      url:'https://www.tonerymaxim.sk/produkty?s=' + series + '&type=compatible'};
    for (const t of [term, 'náplne ' + term]) {
      if (assigned.has(identity(t))) continue;
      selection.set(t,choice);
      assigned.add(identity(t));
    }
  }
}

export function inkCopy(offer) {
  const {brand,series,code,color,models,pages,set,choice} = offer;
  const family = brand + ' ' + series;
  const restricted = series === '924e';
  const first = choice ? 'Kompatibilné náplne ' + family
    : set ? 'Kompatibilná sada ' + family : code + ' – ' + color.toLowerCase() + ' náplň';
  const headlines = [
    first, choice ? 'Jedna farba alebo celá sada' : set ? 'Čierna aj tri farebné náplne' : 'Kompatibilná náplň ' + family,
    choice ? 'Porovnajte ceny náplní' : set ? 'Štyri samostatné kazety' : 'Približne ' + pages + ' strán',
    set ? 'Objednajte si celú sadu' : choice ? 'Vyberte si farbu' : 'Skontrolujte kód na kazete',
    'Overte si model tlačiarne', 'ToneryMAXIM.sk', 'Doprava zdarma od 29 €',
  ];
  const limit = restricted ? ' Nefunguje v HP+.' : '';
  const descriptions = [
    choice ? 'Vyberte si kompatibilné náplne ' + family + ' jednotlivo alebo v sade.' + (restricted ? ' Nefungujú v HP+.' : '')
      : set ? 'Kompatibilná sada ' + family + ' obsahuje štyri atramentové kazety.' + limit
      : color + ' kompatibilná náplň ' + family + ' (' + code + ') až na ' + pages + ' strán.' + limit,
    choice ? 'Skontrolujte si model tlačiarne a vyberte si náplne podľa farby alebo kódu kazety.'
      : 'Pre tlačiarne ' + brand + ' ' + models + '. Overte si svoj model pred nákupom.',
    choice ? 'Porovnajte cenu celej sady s cenou jednotlivých farieb a doplňte len to, čo vám chýba.'
      : set ? 'V balení nájdete čiernu, azúrovú, purpurovú a žltú náplň. Každú vymeníte zvlášť.'
      : 'Porovnajte označenie ' + code + ' s kódom na kazete a objednajte si správnu farbu.',
    'Pri objednávke od 29 € po zľavách máte dopravu zdarma.',
  ];
  return {headlines,descriptions,pinDescription:restricted || !set && !choice};
}
