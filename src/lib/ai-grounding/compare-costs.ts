import { asCommerceProduct } from '../ai-commerce/catalog.ts';
import { isPackProduct } from '../ai-commerce/engine.ts';
import { productPageYield } from '../ai-page-yield.ts';
import { getProductsCache } from '../tm-products-cache.ts';

const materials=['toner','ink'] as const;
const formats=['color','black'] as const;
const types=['compatible','renovated','original','any'] as const;
type Options={
  material:typeof materials[number]; format:typeof formats[number];
  type:typeof types[number]; brand:string|null;
};
export const comparisonTool={
  type:'function',name:'compare_printing_costs',strict:true,
  description:'Porovnajte reálne náplne podľa nákladov na stranu a nájdite k nim tlačiarne. Použite pri výbere tlačiarne alebo hľadaní výhodných náplní aj bez konkrétneho modelu. Color porovnáva celé sady CMYK, black samostatné čierne náplne. Bez preferencie značky zadajte null.',
  parameters:{type:'object',additionalProperties:false,properties:{
    material:{type:'string',enum:materials},format:{type:'string',enum:formats},
    type:{type:'string',enum:types},brand:{type:['string','null']}
  },required:['material','format','type','brand']}
};
export function validComparison(v:any):v is Options{
  return Boolean(v&&Object.keys(v).sort().join()==='brand,format,material,type'&&
    materials.includes(v.material)&&formats.includes(v.format)&&types.includes(v.type)&&
    (v.brand===null||typeof v.brand==='string'&&/^[a-zA-Z][a-zA-Z -]{0,34}$/.test(v.brand)));
}
const normalize=(v:string)=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
export type CostFacts={pages:number;cents:number;printers:string[];pack:boolean};
export async function compareCosts(options:Options){
  const snapshot=await getProductsCache();
  const candidates=[];
  const pack=options.format==='color';
  const brand=normalize(options.brand||'');
  for(const item of snapshot.products||[]){
    if(item.stock_status!=='instock'||(item.stock_quantity!=null&&Number(item.stock_quantity)<=0))continue;
    const name=normalize(String(item.name||''));
    if(!name||!item.sku||!item.slug||!Number.isFinite(Number(item.price))||Number(item.price)<=0)continue;
    if(options.type!=='any'&&item.product_type_key!==options.type)continue;
    if(!['compatible','original','renovated'].includes(String(item.product_type_key)))continue;
    if(/\b(?:valc\w*|valec|drum\w*|odpad\w*|pask\w*|cip\w*|nahradny diel|developer)\b/.test(name))continue;
    if(options.material==='toner'?!/\btoner\w*/.test(name):!/\b(?:atrament\w*|ink\w*)/.test(name))continue;
    if(pack?(!isPackProduct(item)||!name.includes('cmyk')):isPackProduct(item))continue;
    const product=asCommerceProduct(item);
    if(!product.purchasable||(!pack&&product.color!=='black')||!/^\/produkt\/[a-z0-9_-]+\/?$/i.test(product.url))continue;
    // For sets the limiting colour determines a conservative comparison.
    // Never add yields together or assume a volume in ml is a page yield.
    const pages=productPageYield(item);
    if(!pages)continue;
    const printers=product.compatible_printers.filter(printer=>/\d/.test(printer)&&printer.length<=100&&
      !/[<>@{}\[\]]|https?:|www\./i.test(printer)&&(!brand||normalize(printer).startsWith(brand+' ')));
    if(!printers.length)continue;
    const cost:CostFacts={pages,cents:product.price*100/pages,printers:printers.slice(0,3),pack};
    candidates.push({product,cost});
  }
  candidates.sort((a,b)=>a.cost.cents-b.cost.cents||a.product.price-b.product.price);
  const seen=new Set<string>();
  return candidates.filter(({cost})=>{
    const key=normalize(cost.printers[0]);
    if(seen.has(key))return false;
    seen.add(key);return true;
  }).slice(0,8);
}
export function costDetails(cost:CostFacts){
  const pages=cost.pages.toLocaleString('sk-SK');
  const cents=cost.cents.toFixed(2).replace('.',',');
  return ' Príklad tlačiarne – '+cost.printers[0]+'. '+(cost.pack?'Najnižšia výťažnosť v sade':'Deklarovaná výťažnosť')+
    ' je '+pages+' strán. Samotné náplne stoja orientačne '+cents+' centa za stranu.';
}
