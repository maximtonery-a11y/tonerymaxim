import type { ConversationTurn } from '../ai-commerce/domain.ts';
import { conversationProductPage, conversationProductReference } from '../ai-conversation-context.ts';
import { modelPage } from './model-input.ts';

// The model chooses a bounded index. Neither the ID, SKU, price, nor a URL
// can be supplied as a tool argument. Re-resolve every item on the server.
const operations=['price','delivery','discounts','stock','capacity','printers'] as const;
type Target={reference:string|null;label:string;quantity?:number};
export type ProductRead={operation:typeof operations[number];target:Target;quantity:number|null};

export function productTargets(turns:readonly ConversationTurn[],page:string,privateText:(s:string)=>boolean){
  const targets:Target[]=[];
  const path=modelPage(page);
  if(conversationProductPage(path))targets.push({reference:null,label:path});
  for(const turn of turns.slice(-60).reverse()){
    if(targets.length>=5)break;
    if(turn.role!=='user'||!['product','discount'].includes(turn.topic||'')||
       !turn.productReference||!/^SKU: [a-z0-9][a-z0-9_.-]{0,79}$/i.test(turn.productReference)||
       privateText(turn.content))continue;
    const existing=targets.find(t=>t.reference===turn.productReference);
    if(existing){
      if(!existing.quantity)existing.quantity=turn.productQuantity;
      if(!conversationProductReference(existing.label)&&conversationProductReference(turn.content))existing.label=turn.content.slice(0,200);
      continue;
    }
    targets.push({reference:turn.productReference,label:turn.content.slice(0,200),quantity:turn.productQuantity});
  }
  return targets;
}

export const productTool={
  type:'function',name:'read_product',strict:true,
  description:'Získajte údaje pre odpoveď. Použite readIndex z offers alebo index z products. Server vypočíta cenu po množstevnej zľave (price), celkovú cenu s dopravou (delivery, lehoty sú v references) alebo zistí pravidlá zliav (discounts), sklad (stock), výťažnosť (capacity) alebo zoznam tlačiarní (printers). Pri cene použite iba nové množstvo uvedené zákazníkom. Ak sa pýta na jednotkovú cenu alebo množstvo nezmenil, zadajte null. Žiadny nákup.',
  parameters:{type:'object',additionalProperties:false,properties:{
    index:{type:'integer',minimum:0,maximum:4},operation:{type:'string',enum:operations},
    quantity:{type:['integer','null'],minimum:1,maximum:99}
  },required:['index','operation','quantity']}
};

export function readRequest(args:any,targets:Target[]):ProductRead|null{
  if(!args||Object.keys(args).sort().join()!=='index,operation,quantity'||
    !Number.isInteger(args.index)||!targets[args.index]||!operations.includes(args.operation)||
    (args.quantity!==null&&(!Number.isInteger(args.quantity)||args.quantity<1||args.quantity>99)))return null;
  return {operation:args.operation,target:targets[args.index],quantity:args.quantity};
}

// A quantity without a unit is usable only if the model points to an
// actual count in this question. Never infer it from a code or page yield.
export function groundedCount(question:string,count:number){
  const words=['','jeden|jednu|jedno','dva|dve|dvoch','tri|troch','styri|styroch','pat|piatich','sest|siestich','sedem|siedmich','osem|osmich','devat|deviatich','desat|desiatich'];
  const n=question.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const number=words[count]?count+'|'+words[count]:String(count);
  const pattern=new RegExp('(?:^|\\s)(?:'+number+')(?![.,]\\d)(?=\\s|[.,?!]|$)(?!\\s*(?:%|€|eur|stran|ml|farb|dni|hodin|mesiac|rok|krat|baleni))','g');
  return (n.match(pattern)||[]).length===1;
}
