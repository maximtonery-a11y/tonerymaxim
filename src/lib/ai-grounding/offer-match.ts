import { analyzeCatalogQuery, exactPrinterModelMatch } from '../catalog-query.ts';
import type { CommerceProduct } from '../ai-commerce/catalog.ts';

// The catalogue search can match either half of a mixed question. A specific
// cartridge + printer needs both identities on the same public offer.
export function requestedPair(message:string) {
  const supplies=message.match(/\b(?:(?:TN|DR|CRG|TK|CF|CE|CB|W|Q)[- ]?\d{3,5}[A-Z]{0,2}|MLT[- ]?D\d{3}[A-Z])\b/gi);
  const printers=message.match(/\b(?:(?:HL|DCP|MFC)[- ]?[A-Z]{0,2}\d{3,5}[A-Z]{0,4}|(?:MF|LBP|M|P)\d{3,5}[A-Z]{0,5})\b/gi);
  if(supplies?.length!==1 || printers?.length!==1) return null;
  const brand=message.match(/\b(?:HP|Canon|Brother|Samsung|Kyocera)\b/i)?.[0];
  const analysis=analyzeCatalogQuery([brand,printers[0]].filter(Boolean).join(' '));
  const code=supplies[0].toUpperCase().replace(/[- ]/g,'').replace(/^MLTD/,'MLT[- ]?D');
  const exactCode=new RegExp('(?:^|[^A-Z0-9])'+code.replace(/(\D)(\d)/,'$1[- ]?$2')+'(?![A-Z0-9])');
  return {
    code:supplies[0].toUpperCase(), model:printers[0].toUpperCase(),
    matches:(p:CommerceProduct)=>exactCode.test((p.name+' '+p.sku).toUpperCase()) &&
      p.compatible_printers?.some(printer=>exactPrinterModelMatch(printer,analysis)),
  };
}

export function eligibleOffers(products:CommerceProduct[],printerQuery:string) {
  const analysis=printerQuery ? analyzeCatalogQuery(printerQuery) : null;
  const eligible=products.filter(p=>p.purchasable===true && p.stock_status==='instock' &&
    (p.stock_quantity==null||p.stock_quantity>0) && Number.isFinite(p.price) && p.price>0 &&
    p.compatible_printers?.length && (!analysis || p.compatible_printers.some(v=>exactPrinterModelMatch(v,analysis))));
  // Avoid comparing different colours or mixing single refills with drums.
  if(new Set(eligible.map(p=>p.color)).size>1) return [];
  return eligible.filter(p=>!/\b(?:valec|drum|odpadov\w*|sada|set|cmyk)\b/i.test(p.name));
}
