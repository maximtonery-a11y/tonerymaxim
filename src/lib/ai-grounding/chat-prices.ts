import { availableOptions } from '../ai-commerce/options.ts';
import { priceForQuantity,quantityOffers } from '../ai-commerce/pricing.ts';
import { productPageYield } from '../ai-page-yield.ts';

type Product={priceEUR:number;type:string;capacity:string};
const money=(value:number)=>Math.round(value*100)/100;

// All amounts are totals for one variant, after the line discount.
// Country, shipping options and the free shipping threshold come from checkout.
export function priceRows(p:Product,counts:readonly number[],country:'SK'|'CZ'='SK'){
  return counts.map(quantity=>{
    const {discountPercent,totalPrice}=priceForQuantity(p.priceEUR,p.type,quantity);
    const options=availableOptions(country,totalPrice);
    const fee=options.payment.find(o=>o.id==='cod')!.price;
    const delivery=(pickup:boolean)=>{
      const option=options.shipping.find(o=>('requiresPickup' in o)===pickup);
      if(!option)return null;
      const prepaid=money(totalPrice+option.price);
      return {shipping:option.price,prepaid,cod:money(prepaid+fee)};
    };
    return {quantity,discountPercent,goods:totalPrice,courier:delivery(false),pickupOrBox:delivery(true)};
  });
}
export function priceFacts(p:Product){
  const pages=productPageYield({capacity:p.capacity});
  const tiers=quantityOffers(p.priceEUR,p.type);
  return {
    ...(pages?{yieldPages:pages,eurPer1000Pages:money(1000*p.priceEUR/pages)}:{}),
    totalsSK:priceRows(p,tiers.map(t=>t.quantity))
  };
}

export const priceTool={
  type:'function',name:'compare_quantities',strict:true,
  description:'Porovnajte samostatné množstvá tej istej ponuky podľa source z offers. Každý riadok je alternatíva s množstevnou zľavou a súčtami s dopravou pred kupónmi a bodmi. Bez nákupu.',
  parameters:{type:'object',additionalProperties:false,properties:{
    source:{type:'integer',minimum:100},country:{type:'string',enum:['SK','CZ']},
    quantities:{type:'array',minItems:1,maxItems:10,items:{type:'integer',minimum:1,maximum:99}}
  },required:['source','country','quantities']}
};
export function compareQuantities(args:any,offers:readonly Product[]){
  if(!args||Object.keys(args).sort().join()!=='country,quantities,source'||
     !Number.isInteger(args.source)||!offers[args.source-100]||!['SK','CZ'].includes(args.country)||
     !Array.isArray(args.quantities)||!args.quantities.length||args.quantities.length>10||
     args.quantities.some((q:unknown)=>typeof q!=='number'||!Number.isInteger(q)||q<1||q>99))return null;
  return {source:args.source,country:args.country,totals:priceRows(offers[args.source-100],args.quantities,args.country)};
}
