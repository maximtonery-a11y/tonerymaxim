import { analyzeCatalogQuery, exactPrinterModelMatch, explicitSkuFromMessage, findExactProductIdentityMatches } from '../catalog-query.ts';
import { asCommerceProduct, type CommerceProduct } from '../ai-commerce/catalog.ts';
import { searchCommerce, isPackProduct } from '../ai-commerce/engine.ts';
import { getProductsCache } from '../tm-products-cache.ts';
import { catalogOfferAvailability } from '../product-availability.ts';
import { conversationProductPage, conversationProductReference } from '../ai-conversation-context.ts';
import type { ConversationTurn } from '../ai-commerce/domain.ts';
import { productFacts } from './product-facts.ts';
import { productPageYield } from '../ai-page-yield.ts';

type Catalog=Awaited<ReturnType<typeof searchCommerce>>;
type Row={product:CommerceProduct;catalog:Catalog;query:string};
const normalize=(q:string)=>q.replace(/[\u2010-\u2015\u2212]/g,'-');
const key=(q:string)=>q.replace(/[- ]/g,'').toUpperCase();
const distinct=(terms:string[])=>[...new Map(terms.map(term=>[key(term),term])).values()];
// Only split recognised catalogue identifiers. Never split the components
// of a customer-supplied SKU or use a price, quantity or page count as a code.
function identifiers(text:string){
  const q=normalize(text);
  const sku=explicitSkuFromMessage(q);
  if(sku)return {codes:[sku],printers:[] as string[]};
  const codes=distinct(q.match(/\b(?:(?:cf|ce|cb|crg|tn|dr|wt|mc|q|clt|mlt|tk|pgi|pfi|cli|lc|gi|pg|cl|bt|w)(?:[- ]?[a-z])?[- ]?\d{2,6}[a-z]{0,4})\b/gi)||[]);
  const printers=distinct(q.match(/\b(?:(?:HL|DCP|MFC)[- ]?[a-z]{0,2}[- ]?\d{3,5}[a-z]{0,5}|(?:MF|LBP|M|P)\d{3,5}[a-z]{0,5})\b/gi)||[]);
  return {codes,printers};
}
export function initialSearch(message:string,query?:string|null){
  const {codes,printers}=identifiers(message);
  if(codes.length+printers.length>1)return message;
  const ref=conversationProductReference(message);
  return printers[0]||codes[0]||(ref?query||ref:null);
}

function publicRow(product:CommerceProduct,query:string){
  const status=catalogOfferAvailability(product);
  if(!product.purchasable||!product.compatible_printers?.length||!['in_stock','backorder'].includes(status))return null;
  const fact=productFacts([product],query)[0];
  if(!fact)return null;
  const data=JSON.parse(fact);
  if(!data.url)return null;
  return {...data,stockStatus:status==='in_stock'?'instock':'onbackorder',stockQuantity:product.stock_quantity};
}

// Selection happens after resolving every term. Preserve distinct colours,
// capacities, sets and OEM variants even if one family has many more rows.
function shortlist(rows:Row[]){
  const rank=(r:Row)=>catalogOfferAvailability(r.product)==='in_stock'?0:1;
  const unit=(r:Row)=>r.product.price/(productPageYield(r.product)||0);
  const available=rows.filter(({product:p})=>p.purchasable&&p.compatible_printers?.length&&p.url&&
    p.price>0&&['in_stock','backorder'].includes(catalogOfferAvailability(p)));
  available.sort((a,b)=>rank(a)-rank(b)||a.product.price-b.product.price);
  if(available.length<=16)return available;
  const picks=new Map<string,Row>();
  const byKind=new Map<string,Row[]>();
  for(const row of available){
    const p=row.product;
    const k=[p.type,p.color,isPackProduct(p)].join('|');
    const list=byKind.get(k)||[];
    list.push(row);byKind.set(k,list);
  }
  for(const group of byKind.values()){
    const top=group[0];
    const efficient=group.reduce((a,b)=>rank(a)===rank(b)&&unit(b)<unit(a)?b:a);
    for(const row of [top,efficient])picks.set(row.product.url,row);
  }
  for(const row of available)picks.set(row.product.url,row);
  return [...picks.values()];
}

export function chatCatalog(message:string){
  const byUrl=new Map<string,Row>();
  const named=identifiers(message).printers;
  const findOffers=async(query:string)=>{
    const {printers,codes}=identifiers(query);
    const models=printers.length?printers:named;
    const check=models.length===1?analyzeCatalogQuery(models[0]):null;
    const terms=distinct([...printers,...codes]).slice(0,6);
    if(!terms.length)terms.push(query);
    const groups:Row[][]=[];
    for(const term of terms){
      // A complete printer result already contains its toner families.
      // Reuse it instead of scanning the shop again for every named code.
      // Components absent from that result still get a separate lookup.
      const assigned=printers.length===1&&codes.includes(term)?groups[0]:undefined;
      if(assigned?.length&&assigned[0].catalog.source==='printer'&&assigned[0].catalog.products.length<120){
        const found=findExactProductIdentityMatches(assigned.map(r=>r.product),term,{includeFamilyColors:true});
        if(found.length){
          const ids=new Set(found.map(r=>r.product.id));
          groups.push(assigned.filter(r=>ids.has(r.product.id)));
          continue;
        }
      }
      const catalog=await searchCommerce(term);
      const identity=conversationProductReference(term);
      const exact=catalog.source==='product'&&identity&&!identity.startsWith('SKU:')
        ?findExactProductIdentityMatches(catalog.products,identity,{includeFamilyColors:true}):[];
      const ids=new Set(exact.map(m=>m.product.id));
      const rows:Row[]=catalog.products.filter((p:CommerceProduct)=>
        (!ids.size||ids.has(p.id))&&(!check||p.compatible_printers.some(v=>exactPrinterModelMatch(v,check))))
        .map((product:CommerceProduct)=>({product,catalog,query:term}));
      groups.push(shortlist(rows));
    }
    const selected=new Map<string,Row>();
    for(let i=0;i<16&&selected.size<16;i++){
      for(const rows of groups){
        const row=rows[i];
        if(row&&!selected.has(row.product.url))selected.set(row.product.url,row);
        if(selected.size>=16)break;
      }
    }
    return [...selected.values()].flatMap(row=>{
      const fact=publicRow(row.product,row.query);
      if(!fact)return [];
      if(!byUrl.has(row.product.url))byUrl.set(row.product.url,row);
      return [{...fact,matchedPrinter:check?.raw}];
    });
  };
  return {byUrl,findOffers};
}

// History supplies identity hints only. Prices, printer assignments and
// labels are always loaded from the current public shop snapshot.
export async function previousOffers(turns:readonly ConversationTurn[],page:string){
  const ids=new Map<string,number>();
  const skus=new Map<string,number>();
  const recent=turns.slice(-60).reverse();
  for(const [i,t] of recent.entries()){
    if(t.topic==='order'||t.topic==='legal')continue;
    if(t.role==='assistant'){
      for(const id of t.shownProducts||[])if(!ids.has(id)&&ids.size<8)ids.set(id,i+1);
    }
    if(t.topic==='product'&&t.productReference?.startsWith('SKU: ')&&skus.size<5){
      const sku=t.productReference.slice(5);
      if(!skus.has(sku))skus.set(sku,i+1);
    }
  }
  const slug=conversationProductPage(page)?.split('/')[2];
  if(!ids.size&&!skus.size&&!slug)return [];
  const snapshot=await getProductsCache();
  const found=[];
  for(const row of snapshot.products){
    const previous=ids.get(String(row.id))||skus.get(String(row.sku));
    const onPage=!!slug&&slug===row.slug;
    if(!onPage&&!previous)continue;
    const product=asCommerceProduct(row);
    const fact=publicRow(product,'');
    if(fact)found.push({...fact,previous,onPage,productId:String(row.id)});
  }
  return found.sort((a,b)=>Number(b.onPage)-Number(a.onPage)||(a.previous||0)-(b.previous||0)).slice(0,9);
}
