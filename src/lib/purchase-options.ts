import { isAvailableNow } from './product-availability.ts';
import { chipVariant, displayChip } from './product-chip.ts';
import { colourYields } from './product-information.ts';
import { candidateProfile, modelRestriction } from './product-alternatives.ts';
import type { TmProduct } from './tm-products-cache.ts';

const currency = new Intl.NumberFormat("sk-SK", {style:"currency",currency:"EUR"});
const whole = new Intl.NumberFormat("sk-SK");
const price = (p: TmProduct) => Math.round(Number(p.price)*100);
const typeName:Record<string,string> = {compatible:"Kompatibilný",original:"Originálny",renovated:"Renovovaný"};
export type PurchaseHint = { slug:string; title:string; text:string; name:string; stockAlternative?:boolean };

function eligible(p: TmProduct) {
  return p.slug && p.sku && p.purchasable !== false && p.is_purchasable !== false &&
    Number.isSafeInteger(price(p)) && price(p)>0 && Object.hasOwn(typeName,p.product_type_key) &&
    !/xerox|\b(?:EEU|WEU)\b|norma|región|bez čipu|hatona/i.test(p.name) &&
    (!chipVariant(p) || chipVariant(p)?.key === "ready-chip");
}

// Compare a single unit at the catalogue price. Never mix single colours and packs,
// or assume that a recommendation for one model is valid for a whole list of models.
export function purchaseHint(p:TmProduct, offers:Iterable<TmProduct>):PurchaseHint|undefined {
  if (!eligible(p)) return;
  const base=candidateProfile(p);
  if (!base.code || !base.family || base.kind!=="toner" || !base.models.size || base.incomplete ||
      !base.color || base.extras || !(base.size===1 && base.pages || base.size===4 && base.color==="cmyk")) return;
  let fast:PurchaseHint|undefined, upgrade:PurchaseHint|undefined;
  let fastestPrice=Infinity, upgradePrice=Infinity;
  for (const other of offers) {
    if (p.id===other.id || p.sku===other.sku || !isAvailableNow(other) || !eligible(other)) continue;
    const alt=candidateProfile(other);
    if (alt.brand!==base.brand || alt.kind!==base.kind || alt.family!==base.family || alt.slot!==base.slot ||
      alt.color!==base.color || alt.size!==base.size || alt.extras || alt.incomplete || modelRestriction(base,alt)) continue;
    const diff=price(other)-price(p);
    const name=alt.code.toUpperCase().replace(/^(CRG|TN)(?=\d)/,"$1-");
    const label=currency.format(price(other)/100);
    if (base.size===1 && !isAvailableNow(p) && alt.code===base.code && base.pages===alt.pages &&
        price(other)<fastestPrice && (!displayChip(p) || displayChip(other) || other.product_type_key==="original")) {
      fastestPrice=price(other);
      fast={
        slug:other.slug, name, stockAlternative:true,
        title:"Potrebujete toner skôr?",
        text:typeName[other.product_type_key]+" variant skladom za "+label
      };
    }
    if ((base.size===4 && p.product_type_key!=="original" && !displayChip(p)) ||
      base.code===alt.code || p.product_type_key!==other.product_type_key || price(other)>=upgradePrice ||
      displayChip(p)?.key!==displayChip(other)?.key || alt.models.size!==base.models.size) continue;
    const title=diff>0?"Za "+currency.format(diff/100)+" navyše":"Vyššia kapacita za "+label;
    let text="";
    if (base.size===4) {
      const current=colourYields(base.capacity,[]), next=colourYields(alt.capacity,[]);
      if (current.length!==4 || next.length!==4) continue;
      const gains=new Map<string,number>();
      for (const color of current) {
        const a=Number(color.pages.replace(/\s/g,""));
        const b=Number(next.find(x=>x.key===color.key)?.pages.replace(/\s/g,""));
        if (b>a && price(other)*a < price(p)*b) gains.set(color.key,b-a);
      }
      const c=gains.get("cyan");
      if (gains.size!==4 || !c || c!==gains.get("magenta") || c!==gains.get("yellow")) continue;
      text="Čierna +"+whole.format(gains.get("black")!)+" str., každá farba +"+whole.format(c)+" str.";
    } else if (base.pages && alt.pages && alt.pages>base.pages && price(other)*base.pages<price(p)*alt.pages) {
      text="O "+whole.format(alt.pages-base.pages)+" strán viac";
    }
    if (text) {
      upgradePrice=price(other);
      upgrade={slug:other.slug,name,title,text};
    }
  }
  return fast || upgrade;
}
