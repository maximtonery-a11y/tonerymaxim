// Deterministic validation of structured claims against the exact public offer snapshot.
type Offer = {sku:string;priceEUR:number;stockStatus:string;type:string;color:string;capacity:string;compatiblePrinters:string[]};
const normalize=(value:string)=>value.normalize('NFC').trim().toLowerCase();
export function verifyProductClaims(claims:unknown,facts:readonly string[]):boolean {
  if(!Array.isArray(claims)||!claims.length||claims.length>8)return false;
  const offers=new Map<string,Offer>();
  try {
    for(const fact of facts){
      const p=JSON.parse(fact) as Offer;
      if(typeof p.sku!=='string'||offers.has(p.sku))return false;
      offers.set(p.sku,p);
    }
    const seen=new Set<string>();
    for(const value of claims){
      if(!value||typeof value!=='object'||Array.isArray(value))return false;
      const c=value as Record<string,unknown>;
      if(Object.keys(c).some(k=>!['sku','priceEUR','stockStatus','type','color','capacity','printer'].includes(k)))return false;
      if(typeof c.sku!=='string'||seen.has(c.sku))return false;
      seen.add(c.sku);
      const p=offers.get(c.sku);if(!p)return false;
      if('priceEUR'in c&&(typeof c.priceEUR!=='number'||!Number.isFinite(c.priceEUR)||c.priceEUR!==p.priceEUR))return false;
      for(const field of ['stockStatus','type','color','capacity'] as const){
        if(field in c&&(typeof c[field]!=='string'||!p[field]||c[field]!==p[field]))return false;
      }
      if('printer'in c&&(typeof c.printer!=='string'||!c.printer.trim()||!p.compatiblePrinters.some(x=>normalize(x)===normalize(c.printer as string))))return false;
    }
    return true;
  }catch{return false;}
}
