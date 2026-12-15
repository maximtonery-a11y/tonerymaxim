// Primary model prose is restricted to educational questions. Commerce,
 // legal rights, customer-specific data and technical repair stay authoritative.
import { answerWithOpenAi } from '../openai-sales-assistant.ts';
export function primaryAdviceEligible(message:string):boolean{
 const n=message.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 if(!n||n.length>500||/[\d@€%]|https?:|www\./.test(n))return false;
 if(/\b(?:cen\w*|kolko|kup\w*|predav\w*|objedn\w*|kosik\w*|zlav\w*|sklad\w*|doruc\w*|doprav\w*|plat\w*|faktur\w*|reklam\w*|zaruk\w*|hesl\w*|udaj\w*|telefon\w*|email\w*|adres\w*|firmware|reset\w*|oprav\w*|chyb\w*|nefung\w*|netlac\w*|poskod\w*|pasuj\w*|kompatibil\w*|ignor\w*|prikaz\w*|taj\w*)\b/.test(n))return false;
 return /\b(?:co je|co znamena|aky je rozdiel|aky rozdiel|vysvetli\w*|ako funguje|aka je|ake su typy)\b/.test(n)&&/\b(?:toner\w*|atrament\w*|tlac\w*|valec|valc\w*|kazet\w*|vytaznost\w*|renovac\w*|renovovan\w*)\b/.test(n);
}
export function safeEducationalAnswer(value:unknown):value is string[]{
 return Array.isArray(value)&&value.length>=1&&value.length<=4&&value.every(line=>typeof line==='string'&&!/\b(?:cen\w*|stoji|sklad\w*|dostupn\w*|zlav\w*|eur\w*|zadarmo|objedn\w*|odosl\w*|doruc\w*|vrati\w*|zaruk\w*|platb\w*|reklam\w*|kosik\w*|potvrd\w*|pasuje|garant\w*|rozober\w*|reset\w*)\b/.test(line.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase())&&line.trim().length>0&&line.length<=500&&!/[\d%€<>@]|https?:|www\.|\b(?:sku|firmware|reset|heslo|iban|cvv|cvc)\b/i.test(line));
}
// Only carry forward a previous educational question. A vague reference
// must not inherit product data, a prior generated answer, or a buying command.
export function educationalContext(message:string,history:readonly {role:string;content:string}[]){
  const previous=history.findLast(t=>t.role==='user')?.content;
  if(!previous||!primaryAdviceEligible(previous))return null;
  const n=message.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
  if(!/^(?:a |ale )?(?:preco|ako to funguje|co to znamena|aky je medzi nimi rozdiel|vysvetli(?:te)?(?: mi)?(?: to)? (?:jednoduchsie|podrobnejsie)|mozete to vysvetlit jednoduchsie|uved(?:te)? priklad)[?.! ]*$/.test(n))return null;
  return {role:'user',content:previous};
}

export async function primaryAdvice(message:string,page:string,history:readonly {role:string;content:string}[]){
  if(process.env.OPENAI_PRIMARY_ENABLED!=='1')return null;
  const prior=educationalContext(message,history);
  if(!prior&&(!primaryAdviceEligible(message)||history.length))return null;
  try{
    const result=await answerWithOpenAi(message,page,[],prior?[prior]:[]);
    return result?.status==='answer'&&result.confidence>=0.85&&safeEducationalAnswer(result.answer)?result:null;
  }catch{return null;}
}
