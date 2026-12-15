import type { CommerceProduct } from '../../lib/ai-commerce/catalog.ts';
import { groundedCount } from '../../lib/ai-grounding/product-reader.ts';
import { naturalEnabled } from '../../lib/ai-grounding/chat-config.ts';
import { requestedPair, eligibleOffers } from '../../lib/ai-grounding/offer-match.ts';
import { isProductPriceQuestion, productPriceQuantityText, productPriceQuantityCount } from '../../lib/ai-commerce/price-question.ts';
import { priceForQuantity } from "../../lib/ai-commerce/pricing.ts";
import type { APIRoute } from 'astro';
import { randomUUID } from 'node:crypto';
import { normalizeCommerceState } from '../../lib/ai-commerce/domain.ts';
import { catalogOfferAvailability } from '../../lib/product-availability.ts';
import { explicitSkuFromMessage, findExactProductIdentityMatches } from '../../lib/catalog-query.ts';
import { routeCommerceMessage } from '../../lib/ai-commerce/router.ts';
import { isPackProduct, searchCommerce } from '../../lib/ai-commerce/engine.ts';
import { forbidsCartMutation, hasExplicitCartAddCommand, isCartChangingAction, isNonExecutingShoppingRequest } from '../../lib/ai-cart-safety.ts';
export { forbidsCartMutation } from '../../lib/ai-cart-safety.ts';
import { saveAiUnanswered } from '../../lib/ai-unanswered.ts';
import { advisorLinks } from '../../lib/ai-advisor-links.ts';
import { calendarOverviewFacts, calendarOverviewLinks, diaryOverviewLinks, isCalendarQuery, isGeneralCalendarQuestion, isGeneralDiaryQuestion } from '../../lib/calendar-ai-catalog.ts';
import { answerWithOpenAi } from '../../lib/openai-sales-assistant.ts';
import { productFacts } from '../../lib/ai-grounding/product-facts.ts';
import { customerProductLabel } from '../../lib/ai-product-label.ts';
import { productContextAnswer, productDeliveryAnswer, productDiscountAnswer, productQuantityPriceAnswer } from '../../lib/ai-commerce/product-context.ts';
import { isProductDiscountQuestion } from '../../lib/ai-commerce/discount-question.ts';
import { discountHelpAnswer } from '../../lib/ai-discount-help.ts';
import { resolveConversationContext, conversationProductReference, conversationProductPage, conversationArchive } from '../../lib/ai-conversation-context.ts';
import { interpretConversation, applyConversationPlan, isConversationAiEnabled, type ConversationAiStatus } from '../../lib/openai-conversation.ts';

export const prerender = false;
const clean = (v: unknown, max=500) => String(v || '').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max);
const normalized = (v: unknown) => clean(v).toLocaleLowerCase('sk-SK').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const compactIdentity = (v: unknown) => normalized(v).replace(/[^a-z0-9]/g,'');
function explicitBrandFamily(value:unknown){
  const match=normalized(value).match(/^\s*(hp|brother|canon|epson|samsung|oki|xerox|kyocera|lexmark|ricoh)\s+(\d{2,4}[a-z]{0,3})\s*$/i);
  return match?{brand:compactIdentity(match[1]),family:compactIdentity(match[2])}:null;
}
function matchesExplicitBrandFamily(product:any,request:{brand:string;family:string}){
  const identity=normalized(`${product?.name||''} ${product?.sku||''} ${product?.url||''}`);
  const visibleName=normalized(product?.name||'');
  const escapedBrand=request.brand.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const escapedFamily=request.family.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const hasBrand=new RegExp(`(?:^|[^a-z0-9])${escapedBrand}(?:$|[^a-z0-9])`,'i').test(identity);
  // Rodina môže mať kapacitnú príponu XL/XXL, ale nesmie pokračovať ďalšou
  // číslicou. HP 305 tak zachová 305XL, no nevpustí inú číselnú rodinu.
  const hasFamily=new RegExp(`(?:^|[^0-9])${escapedFamily}(?:xxl|xl)?(?:$|[^a-z0-9])`,'i').test(identity);
  // Staré zberné produkty typu „Epson 101/102/103/104“ nie sú presná
  // rodina 104 a už vôbec nie hotová sada. Ak názov obsahuje zoznam
  // viacerých číselných rodín, odmietneme ho pri presnom dopyte.
  const mixedFamilyList=visibleName.match(/\b\d{2,4}[a-z]{0,3}(?:\s*[/,+]\s*\d{2,4}[a-z]{0,3})+\b/i)?.[0]||'';
  const mixedFamilies=mixedFamilyList.match(/\d{2,4}[a-z]{0,3}/gi)?.map(compactIdentity)||[];
  const hasConflictingFamily=mixedFamilies.some(family=>family!==request.family);
  return hasBrand&&hasFamily&&!hasConflictingFamily;
}
type RequestedProductType='compatible'|'original'|'renovated';
function requestedTypes(message:string):RequestedProductType[]{
  const n=normalized(message);const types:RequestedProductType[]=[];
  if(/kompatibil/.test(n))types.push('compatible');
  if(/original/.test(n))types.push('original');
  if(/renov|repas/.test(n))types.push('renovated');
  return types;
}
function requestedColor(message:string){const n=normalized(message);return /cier|black|\bbk\b/.test(n)?'black':/cyan|azur/.test(n)?'cyan':/magenta|purpur/.test(n)?'magenta':/yellow|zlt/.test(n)?'yellow':null;}
function hasInvalidRequestedQuantity(message:string){
  const n=normalized(message).replace(/\([^)]*\)/g,' ').replace(/[−–]/g,'-').replace(/-\s+(?=\d)/g,'-');
  if(/\b(?:nula|minus\s+(?:\d+|jeden|jednu|dva|dve|tri|styri|pat))\s*(?:ks|kus|kusy|kusov)\b/.test(n))return true;
  const values=[...n.matchAll(/(?<![a-z0-9])(-?\d+(?:[.,]\d+)?(?:-\d+)?)\s*(?:ks|kus|kusy|kusov)\b/g)].map(match=>match[1]);
  const bare=n.match(/^\s*(-?\d+(?:[.,]\d+)?)\s*[.!]?\s*$/)
    || n.match(/\b(?:pridaj\w*|vloz\w*|objednaj\w*|kup\w*|zober\w*)\s+(?:(?:mi|prosim|si)\s+){0,2}(-?\d+(?:[.,]\d+)?)(?=\s|$)/);
  if(bare)values.push(bare[1]);
  return values.some(value=>{const number=Number(value.replace(',','.'));return /[.,]/.test(value)||!Number.isInteger(number)||number<1||number>99;});
}
export function requestedQuantity(message:string){
  if(hasInvalidRequestedQuantity(message))return null;
  const n=normalized(message);
  // „4-farebná sada“ ani „všetky štyri farby“ neznamenajú štyri kusy sady.
  // Číslo tu opisuje zloženie CMYK balenia, nie požadované množstvo.
  const quantityText=n
    // Údaj v zátvorke patrí k názvu/baleniu produktu: „sada (4 ks)“.
    // Nikdy z neho neurčujeme objednávané množstvo.
    .replace(/\([^)]*\)/g,' ')
    .replace(/\b4\s*[- ]?farebn\w*\b/g,' ')
    .replace(/\bstyri\s+farb\w*\b/g,' ')
    // „sada 4 ks“ opisuje obsah jedného balenia; naopak „4 ks sady“ je
    // skutočné objednávané množstvo a zostáva zachované.
    .replace(/\b(?:sada|set|balenie|multipack|pack)\w*(?:\s+\w+){0,3}\s+\d{1,2}\s*(?:ks|kus|kusy|kusov)\b/g,' ')
    // Negovaná skladba („nie štyri samostatné fľaše“) nie je množstvo.
    .replace(/\bnie\b(?:\s+\w+){0,5}\s+\b(?:\d{1,2}|jeden|jednu|jedno|dva|dve|tri|styri|pat)\b(?:\s+\w+){0,4}/g,' ');
  // Čísla vo vnútri modelu/SKU (GI-41, WF-6090, TN-2421) nikdy nie sú
  // množstvo. Bez jednotky prijímame iba samostatnú číselnú odpoveď alebo
  // číslo sprevádzané jednoznačným nákupným slovesom.
  const explicit=quantityText.match(/\b(\d{1,2})\s*(?:ks|kus|kusy|kusov)\b/)
    || quantityText.match(/^\s*(\d{1,2})\s*$/)
    || (hasExplicitCartAddCommand(message)?quantityText.match(/\b(?:pridaj\w*|vloz\w*|objednaj\w*|kup\w*|zober\w*)\s+(?:(?:mi|prosim|si)\s+){0,2}(\d{1,2})(?=\s|$)/):null);
  if(explicit)return Math.min(99,Math.max(1,Number(explicit[1])));
  const words:Record<string,number>={jeden:1,jednu:1,jedno:1,dva:2,dve:2,tri:3,styri:4,pat:5};
  if(/^\s*(?:jeden|jednu|jedno|dva|dve|tri|styri|pat)(?:\s+(?:ks|kus|kusy|kusov))?\s*$/.test(quantityText)||hasExplicitCartAddCommand(message))for(const [w,q] of Object.entries(words))if(new RegExp(`\\b${w}\\b`).test(quantityText))return q;
  return null;
}
function upsertCart(state:any,product:any,quantity:number){const key=String(product.id);const found=state.cart.find((x:any)=>String(x.id)===key||String(x.sku)===String(product.sku));if(found){found.quantity=Math.min(99,Number(found.quantity||1)+quantity);return found.quantity;}const total=Math.min(99,quantity);state.cart.push({id:key,sku:String(product.sku||''),quantity:total});return total;}
function wantsCompleteSet(message:string){const n=normalized(message);return /\b(?:cmyk|sad(?:a|u|y|ou|e)\b|set|komplet)\w*\b/.test(n)||/\b(?:vsetky|styri|4)\b(?:\s+\w+){0,3}\s+\b(?:farb|toner|napln)\w*\b/.test(n);}
function wantsHighCapacity(message:string){const n=normalized(message);return /\bvysokokapacit\w*\b|\bhigh[ -]?yield\b|\b(?:crg|tn|clt)[- ]?\d+h\b/.test(n);}
function chooseCompleteSet(sets:any[],type:string|null,message:string){
  const high=wantsHighCapacity(message);
  // CMYK sada musí byť jeden skutočný katalógový produkt. Štyri samostatné
  // farby sa nesmú vydávať za sadu ani automaticky vložiť do košíka.
  return (sets||[]).filter((set:any)=>(!type||set.type===type)&&set.packageKind==='catalog'&&Array.isArray(set.products)&&set.products.length===1)
    .sort((a:any,b:any)=>Number(high&&b.capacityVariant==='high')-Number(high&&a.capacityVariant==='high')
      || Number(a.totalPrice||Infinity)-Number(b.totalPrice||Infinity))[0]||null;
}
export function fulfilmentSentence(product:any,quantity:number){
  const requested=Math.max(1,Math.min(99,Math.floor(Number(quantity)||1)));
  const rawStock=product?.stock_quantity;
  const parsedStock=Number(rawStock);
  const stock=product?.stock_status==='instock'&&rawStock!==null&&rawStock!==undefined&&rawStock!==''&&Number.isFinite(parsedStock)
    ? Math.max(0,Math.floor(parsedStock))
    : 0;
  if(stock<=0)return `Všetkých ${requested} ks je na objednávku s dodaním do 3–10 pracovných dní.`;
  if(requested<=stock)return `${requested} ks je skladom.`;
  const remaining=requested-stock;
  return `${stock} ks je skladom a zostávajúce ${remaining} ks dodáme do 3–10 pracovných dní. Objednávku odošleme naraz po skompletizovaní.`;
}
function printerIdentity(value:unknown){
  const n=normalized(value).replace(/\b(?:ecotank|laserjet|officejet|workforce|pixma|imageclass|series)\b/g,' ');
  const brand=n.match(/\b(?:hp|brother|canon|epson|samsung|oki|xerox|kyocera|lexmark|ricoh|sharp|toshiba|pantum|dell|konica minolta|minolta)\b/)?.[0]||'';
  const model=n.match(/\b[a-z]{0,5}\s*-?\s*\d{3,}[a-z0-9-]*\b/)?.[0]?.replace(/[^a-z0-9]/g,'')||'';
  return `${brand.replace(/\s+/g,'')}:${model}`;
}
export function samePrinterModel(first:unknown,second:unknown){const a=printerIdentity(first),b=printerIdentity(second);return Boolean(a&&b&&a===b);}
function slovakJoin(values:string[]){return values.length<2?values.join(''):values.length===2?`${values[0]} alebo ${values[1]}`:`${values.slice(0,-1).join(', ')} alebo ${values.at(-1)}`;}
function productMaterial(products:any[]){const text=normalized(products.map((p:any)=>`${p?.name||''} ${p?.product_type_label||''}`).join(' '));if(/atrament|ink|cartridge|kazet/.test(text))return'atramentové náplne';if(/toner/.test(text))return'tonery';return'produkty';}
function typePlural(type:string){return type==='compatible'?'kompatibilné':type==='original'?'originálne':type==='renovated'?'renovované':type;}
function ambiguousNumericReference(message:string, state:any){
  const n=normalized(message);
  if (/\b(?:hp|canon|brother|epson|samsung|oki|xerox|kyocera|lexmark|ricoh|sharp|toshiba|pantum|dell|konica|minolta)\b/.test(n)) return null;
  if (/\b(?:sku|kod\s+produktu)\s*[:#-]?\s*\d+\b/.test(n)) return null;
  // Quantity replies and service questions are not product identifiers.
  if (state.pendingQuestion === 'quantity' || /\b\d+\s*(?:ks|kus\w*|eur|euro|€|stran\w*|ml|dni|hodin\w*|%)\b/.test(n)) return null;
  if (/\b(?:objednav\w*|faktur\w*|telefon\w*|psc|doprav\w*|platb\w*)\b/.test(n)) return null;
  const match=n.match(/(?:^|\s)(\d{2,4})(?=\s|[.,!?]|$)/);
  if (!match || /\b(?:cf|ce|crg|gi|pg|pgi|cli|tn|tk|dr|lc|mlt|clt)[- ]?\d+[a-z0-9-]*\b/.test(n)) return null;
  // A bare short code (or a request for such a consumable) needs a brand.
  return /^\s*\d{2,4}[.!?]?\s*$/.test(n) || /toner|napln|kazet|valec|hladam/.test(n) ? match[1] : null;
}
export const POST: APIRoute = async ({ request }) => {
  try {
    const body = await request.json().catch(() => ({}));
    const rawMessage = clean(body?.message,4000); if (!rawMessage) return Response.json({ok:false,error:'Napíšte otázku alebo produkt.'},{status:400});
    const state = normalizeCommerceState(body?.state); if (!state.sessionId) state.sessionId=randomUUID();
    const page = clean(body?.page,300) || '/';
    const fallbackContext=resolveConversationContext(rawMessage,state.history,state,page);
    const guidedQuantity=state.pendingQuestion==='quantity'&&/^\s*(?:-?\d+(?:[.,]\d+)?|jeden|jednu|jedno|dva|dve|tri|styri|pat)\s*(?:ks|kus\w*)?[.! ]*$/.test(normalized(rawMessage));
    const guidedType=state.pendingQuestion==='product_type'&&/^\s*(?:(?:a|ten|chcem|prosim)\s+)*(?:original\w*|kompatibil\w*|renov\w*|repas\w*)(?:\s+(?:toner\w*|napln\w*|sadu|sada|produkt\w*))*[?.! ]*$/.test(normalized(rawMessage));
    let modelStatus:ConversationAiStatus='skipped';
    let modelRetryAfterSeconds:number|undefined;
    // No references to resolve on the first turn. Primary advice already
    // interprets the question, so avoid a second diagnostic API round trip.
    const previousQuestion=state.history.findLast(turn=>turn.role==='user')?.content||'';
    const reminderFollowup=/\bstrazc\w*.*(?:vymen|toner|napln)/.test(normalized(previousQuestion)) &&
      /^(?:(?:a|ako|mozem|viem|da sa)\s+)*(?:(?:ho|to|strazcu|upozornenie|pripomienku)\s+)?(?:vypnut|vypnem|zrusit|zrusim)(?:\s+skor)?[?.! ]*$/.test(normalized(rawMessage));
    const chatEnabled=naturalEnabled();
    const primaryFirst=(chatEnabled||process.env.OPENAI_PRIMARY_ENABLED==='1')&&!state.conversationHistory.length;
    // The local router has no vote on conversational intent. Only protect
    // transactions, private operations and a requested human hand-off.
    const operations=chatEnabled?routeCommerceMessage(rawMessage,state,fallbackContext):null;
    const protectedAction=guidedQuantity||guidedType||fallbackContext.orderNumber||
      operations?.intents.some(i=>['CART','CHECKOUT','ORDER_REPEAT','HUMAN_ESCALATION'].includes(i));
    const chatEngine=chatEnabled&&!protectedAction?await import('../../lib/ai-grounding/natural-chat.ts'):null;
    const useChat=chatEngine?.conversationalQuestion(rawMessage);
    type Catalog=Awaited<ReturnType<typeof searchCommerce>>;
    // Bind cards to their originating search, even across several lookups.
    const byUrl=new Map<string,{product:CommerceProduct;catalog:Catalog;query:string}>();
    const explicitQuery=conversationProductReference(rawMessage);
    const findOffers=async(query:string)=>{
      const matches=await searchCommerce(query);
      const pair=requestedPair(rawMessage);
      // A family search can also return related standard-yield cartridges.
      // Keep stock, links and the visible cards on the same exact identities.
      const identity=conversationProductReference(query)||explicitQuery;
      const exact=matches.source==='product'&&identity&&!identity.startsWith('SKU:')
        ? findExactProductIdentityMatches(matches.products,identity,{includeFamilyColors:true}) : [];
      const ids=new Set(exact.map(m=>m.product.id));
      const products:CommerceProduct[]=matches.products.filter((p:CommerceProduct)=>p.purchasable===true&&p.compatible_printers?.length&&
        (!ids.size||ids.has(p.id))&&(!pair||pair.matches(p)));
      const catalog=pair?{...matches,products,presentation:{isColorPrinter:false,sets:[],colors:[]}}
        : ids.size&&products.length!==matches.products.length
          ? {...matches,products,presentation:{...matches.presentation,sets:matches.presentation.sets.filter((set:any)=>products.includes(set.catalogProduct))}}
          : matches;
      // Backorders can supply an availability fact but cannot become an
      // in-stock recommendation. Use the same stock semantics as the shop.
      const rows=products.map(product=>({product,status:catalogOfferAvailability(product)}))
        .filter(({status})=>status==='in_stock'||status==='backorder')
        .sort((a,b)=>Number(a.status!=='in_stock')-Number(b.status!=='in_stock'));
      // Allow room for all four colours, the pack and alternate variants.
      const visible=rows.slice(0,ids.size?12:8);
      for(const {product} of visible)byUrl.set(product.url,{product,catalog,query});
      return visible.flatMap(({product,status})=>
        productFacts([product],query).map(row=>({...JSON.parse(row),
          stockStatus:status==='in_stock'?'instock':'onbackorder',stockQuantity:product.stock_quantity}))
      ).filter(p=>p.url);
    };
    const diagnose=(status:ConversationAiStatus,retryAfterSeconds?:number)=>{
      modelStatus=status;modelRetryAfterSeconds=retryAfterSeconds;
    };
    // Prefetch a named item as optional context. Only an offer referenced
    // by OpenAI can display product cards. Other lookups are tool driven.
    const offers=useChat&&explicitQuery?await findOffers(operations?.productQuery||explicitQuery).catch(()=>[]):[];
    const result=useChat ? await chatEngine!.naturalChat(rawMessage,page,state.conversationHistory,diagnose,offers,findOffers) : null;
    const read=result&&'read' in result?result.read:null;
    const chat=result&&'answer' in result?result:null;
    const attemptedChat=Boolean(useChat);
    const contextPlan=useChat||guidedQuantity||guidedType||primaryFirst||reminderFollowup?null:await interpretConversation(rawMessage,page,state.conversationHistory,diagnose);
    const conversation=read?{...fallbackContext,topic:'product' as const,relation:'follow_up' as const,
      productQuery:read.target.reference,deliveryPrice:read.operation==='delivery',resetSelection:false,
      explicitProductReturn:false,question:rawMessage}:applyConversationPlan(rawMessage,state.conversationHistory,fallbackContext,contextPlan);
    const matches=(chat?.sources||[]).flatMap(({url})=>{
      const item=byUrl.get(url);
      return item?[item]:[];
    });
    const catalog=matches[0]?.catalog;
    const catalogQuery=matches[0]?.query||'';
    const cited=matches.map(item=>item.product);
    const message=conversation.question;
    let identifiedProductSku:string|null=null;
    const respond=(data:any,init?:ResponseInit)=>{
      const topic=cited.length?'product':data.advisor?.intent==='loyalty'?'discount':conversation.topic;
      // Persist the actual resolved topic with both turns. Subsequent messages
      // must not reclassify an elliptical return-postage question as shopping.
      const sku=data.action?.product?.sku||identifiedProductSku||(data.commerce?.products?.length===1?data.commerce.products[0].sku:null);
      for(const turn of (data.state?.history||[]).slice(-2)){
        turn.topic=topic||'other';turn.relation=conversation.relation;
        if((topic==='product'||data.advisor?.faq==='product-discounts')&&sku&&/^[a-z0-9][a-z0-9_. -]*$/i.test(sku))turn.productReference=`SKU: ${sku}`.slice(0,160);
        if(topic==='product'&&data.quote?.quantity)turn.productQuantity=data.quote.quantity;
        if(data.advisor?.faq==='product-discounts'){
          const previous=conversation.contextHistory.findLast(item=>item.role==='user'&&item.productReference===`SKU: ${sku}`&&item.productQuantity);
          if(previous?.productQuantity)turn.productQuantity=previous.productQuantity;
        }
        const productPage=conversationProductPage(page);if((topic==='product'||data.advisor?.faq==='product-discounts')&&productPage&&sku)turn.productPage=productPage;
      }
      if(attemptedChat&&!result&&data.advisor&&data.advisor.source!=='ai-unavailable'){
        // Outages may still expose verified public facts and real product
        // lists. Never replace a follow-up with a generic purchase prompt.
        const hasFacts=data.advisor.faq||data.quote||data.discounts||data.commerce?.products?.length;
        if(!hasFacts&&(!data.action||data.action.kind==='OPEN_HANDOFF')){
          const notice='AI je dočasne nedostupná.';
          data.advisor={source:'ai-unavailable',answer:[notice],products:[],groups:[],intent:'support',sources:[]};
          data.action=null;
          const previous=data.state?.history?.at(-1);
          if(previous?.role==='assistant')previous.content=notice;
        }
      }
      if(data.advisor?.source==='ai-unavailable')data.advisor.offerHuman=true;
      if(data.state)data.state.conversationHistory=conversationArchive([...state.conversationHistory,...data.state.history.slice(-2)]);
      return Response.json({...data,conversation:{relation:conversation.relation,topic,engine:chat||read||conversation!==fallbackContext?'model':'rules',aiEnabled:attemptedChat||isConversationAiEnabled(),modelStatus,...(attemptedChat?{naturalChat:data.advisor?.source==='ai-unavailable'?'fallback':read?'product':chat?'answered':'fallback'}:{}),...(modelRetryAfterSeconds?{modelRetryAfterSeconds}:{})}},init);
    };
    // The local service fallback is only for a provider outage. It never
    // rewrites the model or substitutes product prompts for a live reply.
    const unavailable=()=>{
      const message='Odpoveď sa nepodarilo načítať. Otázku môžete poslať pracovníkovi.';
      state.history=[...state.history,{role:'user' as const,content:rawMessage},{role:'assistant' as const,content:message}].slice(-20);
      return respond({ok:true,route:{intents:['ADVICE'],needsProducts:false,productQuery:null},
        advisor:{source:'ai-unavailable',answer:[message],products:[],groups:[],intent:'support',sources:[]},
        commerce:null,state,action:null},{headers:{'Cache-Control':'no-store'}});
    };
    if(attemptedChat&&!result&&['invalid_response','incomplete_response','refusal'].includes(modelStatus))return unavailable();
    if(chat){
      // A conversation never authorizes or confirms an earlier cart prompt.
      state.pendingQuestion=null;state.pendingProductQuestion=null;state.selectedProductId=null;
      state.checkoutDraft={...state.checkoutDraft,guidedQuantity:null,guidedSet:null,printerConflict:null};
      state.lastIntent=cited.length?'PRODUCT_SEARCH':'ADVICE';
      if(cited.length){
        state.lastProductQuery=catalogQuery;
        state.currentProductId=cited.length===1?String(cited[0].id):null;
        identifiedProductSku=cited.length===1?cited[0].sku:null;
        state.currentPrinter=catalog?.source==='printer'?catalogQuery:null;
        state.currentColor=null;state.currentType=null;
      }
      const chatRoute={intents:[state.lastIntent],productQuery:cited.length?catalogQuery:null,needsProducts:!!cited.length};
      // A narrow answer must not lead with an unrelated best-selling set.
      const commerce=cited.length&&catalog?{...catalog,products:cited,
        presentation:{...catalog.presentation,sets:matches.flatMap(({catalog,product})=>
          catalog.presentation.sets.filter((set:any)=>set.catalogProduct===product)),colors:[]},
        queryLabel:customerProductLabel(catalogQuery,rawMessage,catalog.source,cited)}:null;
      state.history=[...state.history,{role:'user' as const,content:rawMessage},{role:'assistant' as const,content:chat.answer.join(' ')}].slice(-20);
      return respond({ok:true,route:chatRoute,advisor:chat,commerce,state,action:null},{headers:{'Cache-Control':'no-store'}});
    }
    if(!read&&reminderFollowup){
      const answer=['Áno. V účte otvorte Moje tlačiarne a pri danej tlačiarni kliknite na „Vypnúť strážcu“. Ďalšie upozornenia prestanú chodiť. Uložená tlačiareň aj história zostanú zachované.'];
      state.history=[...state.history,{role:'user' as const,content:rawMessage},{role:'assistant' as const,content:answer[0]}].slice(-20);
      return respond({ok:true,route:{intents:['ADVICE'],productQuery:null,needsProducts:false},advisor:{answer,products:[],groups:[],intent:'account',faq:'strazca-vypnut',confidence:1,unanswered:false,sources:[{label:'Moje tlačiarne',url:'/ucet/tlaciarne'}]},commerce:null,state,action:null},{headers:{'Cache-Control':'no-store'}});
    }
    if(conversation.resetSelection){
      state.pendingQuestion=null;state.pendingProductQuestion=null;state.selectedProductId=null;
      state.currentColor=null;state.currentType=null;
      state.checkoutDraft={...state.checkoutDraft,guidedQuantity:null,guidedSet:null,printerConflict:null};
      if(conversation.topic==='product'||conversation.topic==='calendar'||!conversation.topic){state.currentProductId=null;state.lastProductQuery=null;state.currentPrinter=null;}
    }
    if(!read&&conversation.productQuery){
      if(conversation.explicitProductReturn){state.currentProductId=null;state.selectedProductId=null;state.currentType=null;state.currentColor=null;state.pendingQuestion=null;state.pendingProductQuestion=null;}
      state.lastProductQuery=conversation.productQuery;
    }
    if(conversation.relation==='clarify'||conversation.relation==='acknowledge'){
      const answer=conversation.clarification||'Rado sa stalo. Ak máte ďalšiu otázku, napíšte mi ju.';
      state.history=[...state.history,{role:'user' as const,content:rawMessage},{role:'assistant' as const,content:answer}].slice(-20);
      return respond({ok:true,route:{intents:['ADVICE'],productQuery:null,needsProducts:false},conversation:{relation:conversation.relation,topic:conversation.topic},advisor:{answer:[answer],products:[],groups:[],intent:'support',faq:conversation.relation==='clarify'?'conversation-clarification':'conversation-acknowledgement',confidence:1,unanswered:false,clarification:conversation.relation==='clarify',sources:[]},commerce:null,state,action:null},{headers:{'Cache-Control':'no-store'}});
    }
    const explicitCartBan=forbidsCartMutation(rawMessage);
    const cartMutationForbidden=explicitCartBan||isNonExecutingShoppingRequest(rawMessage);
    const cartBeforeRequest=state.cart.map((item:any)=>({...item}));
    const route = routeCommerceMessage(rawMessage,state,conversation);
    const pair = !route.intents.includes('HUMAN_ESCALATION') ? requestedPair(rawMessage) : null;
    const pairedOffers = pair && route.needsProducts ? await searchCommerce(pair.code) : null;
    if(!read&&pair&&pairedOffers){
      if(!pairedOffers.products.some(pair.matches)){
        const answer='Pri označení '+pair.code+' nemám potvrdenú kompatibilitu s '+pair.model+'. Aký presný model je na štítku tlačiarne?';
        state.pendingQuestion=null;
        state.pendingProductQuestion=null;
        state.currentProductId=null;
        state.selectedProductId=null;
        state.lastProductQuery=null;
        state.history=[...state.history,{role:'user' as const,content:rawMessage},{role:'assistant' as const,content:answer}].slice(-20);
        return respond({ok:true,route,advisor:{answer:[answer],products:[],groups:[],intent:'compatibility',clarification:true,confidence:1,unanswered:false},commerce:null,state,action:{kind:'CLARIFY_PRINTER'}},{headers:{'Cache-Control':'no-store'}});
      }
    }
    const discountHelp = !read && !conversation.deliveryPrice && discountHelpAnswer(message,conversation.contextHistory);
    const specificDiscount=discountHelp&&['zlavy-prehlad','mnozstevne-zlavy-tonery','zlava-upresnenie'].includes(discountHelp.faq)&&isProductDiscountQuestion(rawMessage);
    if(discountHelp&&!specificDiscount){
      // Discount instructions are factual service answers even on a toner
      // detail, with an old quantity selection or with a coupon resembling SKU.
      state.pendingQuestion=null;state.pendingProductQuestion=null;state.selectedProductId=null;
      state.checkoutDraft={...state.checkoutDraft,guidedQuantity:null,guidedSet:null};
      state.lastIntent='POLICY';
      state.history=[...state.history,{role:'user' as const,content:rawMessage},{role:'assistant' as const,content:discountHelp.answer.join(' ')}].slice(-20);
      const advisor={...discountHelp,sources:advisorLinks(discountHelp)};
      return respond({ok:true,route,advisor,commerce:null,state,action:null},{headers:{'Cache-Control':'no-store'}});
    }
    const conversationalReference=conversation.explicitProductReturn||conversation.topic==='product'&&conversation.relation!=='new'&&!/\b(?:tento|tato|tieto|tuto|uvedeny|uvedena)\b/.test(normalized(message))?conversation.productQuery:null;
    const quoteNumber=(text:string)=>requestedQuantity(text)||requestedQuantity(normalized(text).match(/\b(?:jeden|jednu|jedno|dva|dve|tri|styri|pat)\s+(?:ks|kus\w*)\b/)?.[0]||'');
    const quantityText=productPriceQuantityText(rawMessage);
    const explicitCount=quoteNumber(quantityText);
    const invalidModelCount=read?.quantity!=null&&!explicitCount&&!groundedCount(rawMessage,read.quantity);
    const quantity=explicitCount||(read?(read.quantity??read.target.quantity??1):undefined)||conversation.quoteQuantity||conversation.contextHistory.filter(turn=>turn.role==='user').reverse().map(turn=>turn.productQuantity||quoteNumber(productPriceQuantityText(turn.content))).find(Boolean)||1;
    const quantityPriceQuestion=isProductPriceQuestion(rawMessage)&&!hasExplicitCartAddCommand(rawMessage)&&productPriceQuantityCount(rawMessage)<=1;
    const invalidCount=hasInvalidRequestedQuantity(quantityText)||invalidModelCount;
    const contextAnswer = read && (read.operation==='stock'||read.operation==='capacity'||read.operation==='printers')
      ? await productContextAnswer(rawMessage,page,state,route,read.target.reference,read.operation)
      : read?.operation==='discounts'||specificDiscount
      ? await productDiscountAnswer(rawMessage,page,state,conversation.productQuery)
      : conversation.deliveryPrice
      ? await productDeliveryAnswer(rawMessage,page,state,conversation.productQuery,quantity,invalidModelCount||hasInvalidRequestedQuantity(rawMessage)||productPriceQuantityCount(rawMessage)>1)
      : read?.operation==='price'||quantityPriceQuestion
      ? await productQuantityPriceAnswer(rawMessage,page,state,conversation.productQuery,quantity,invalidCount)
      : await productContextAnswer(message,page,state,route,conversationalReference);
    if(read&&!contextAnswer&&result&&'compose' in result){
      // A missing catalogue row is information for the model. Let it ask
      // for clarification without pretending that an item was selected.
      const reply=await result.compose([]);
      if(!reply){diagnose('invalid_response');return unavailable();}
      state.pendingQuestion=null;state.pendingProductQuestion=null;state.selectedProductId=null;
      state.history=[...state.history,{role:'user' as const,content:rawMessage},{role:'assistant' as const,content:reply.answer.join(' ')}].slice(-20);
      return respond({ok:true,route:{intents:['ADVICE'],needsProducts:false,productQuery:null},
        advisor:reply,commerce:null,state,action:null},{headers:{'Cache-Control':'no-store'}});
    }
    if(contextAnswer){
      const {product,advisor}=contextAnswer;
      if(result&&'compose' in result){
        const composed=await result.compose(advisor.answer);
        if(!composed){diagnose('invalid_response');return unavailable();}
        advisor.answer=composed.answer;
        Object.assign(advisor,{offerHuman:composed.offerHuman,handoffSuggested:false});
        advisor.sources=[...advisor.sources,...composed.sources.filter(link=>!advisor.sources.some(s=>s.url===link.url))];
      }
      identifiedProductSku=product?.sku||null;
      state.currentProductId=product?String(product.id):null;
      // A model lookup cannot select an item for a future purchase.
      state.selectedProductId=read?null:product?String(product.id):null;
      state.lastProductQuery=product?String(product.sku||product.name):null;
      state.currentColor=null;state.currentType=null;state.pendingQuestion=null;
      state.pendingProductQuestion=contextAnswer.pendingProductQuestion;
      state.checkoutDraft={...state.checkoutDraft,guidedQuantity:null,guidedSet:null};
      state.lastIntent='ADVICE';
      state.history=[...state.history,{role:'user' as const,content:rawMessage},{role:'assistant' as const,content:advisor.answer.join(' ')}].slice(-20);
      const action=advisor.handoffSuggested?{kind:'OPEN_HANDOFF',reason:'unanswered'}:product?null:{kind:'CLARIFY_PRODUCT'};
      return respond({ok:true,route,advisor,commerce:null,state,action,...('quote'in contextAnswer?{quote:contextAnswer.quote}:{}),...('discounts'in contextAnswer?{discounts:contextAnswer.discounts}:{})},{headers:{'Cache-Control':'no-store'}});
    }
    // A new subject or purchase ends an informational product clarification.
    state.pendingProductQuestion=null;
    if(!cartMutationForbidden&&hasInvalidRequestedQuantity(message)&&(hasExplicitCartAddCommand(message)||state.pendingQuestion==='quantity')){
      const answer='Množstvo musí byť celé číslo od 1 do 99. Nič som nepridal; napíšte, prosím, požadovaný počet kusov.';
      state.lastProductQuery=route.productQuery||state.lastProductQuery;
      const types=requestedTypes(message);if(types.length===1)state.currentType=types[0];
      state.pendingQuestion='quantity';
      state.history=[...state.history,{role:'user' as const,content:rawMessage},{role:'assistant' as const,content:answer}].slice(-20);
      return respond({ok:true,route,advisor:{answer:[answer],products:[],groups:[],intent:'quantity_clarification',confidence:1,unanswered:false},commerce:null,state,action:{kind:'CLARIFY_QUANTITY'}},{headers:{'Cache-Control':'no-store'}});
    }
    if(!route.needsProducts&&route.intents.some(intent=>intent==='POLICY'||intent==='HUMAN_ESCALATION')){
      state.pendingQuestion=null;state.selectedProductId=null;
      state.checkoutDraft={...state.checkoutDraft,guidedQuantity:null,guidedSet:null};
    }
    const ambiguousCode=ambiguousNumericReference(message,state);
    if(ambiguousCode){
      const answer=`Označenie ${ambiguousCode} nie je bez značky alebo modelu tlačiarne jednoznačné. Napíšte, prosím, výrobcu a model tlačiarne zo štítku alebo značku a celý OEM kód náplne. Podľa neúplného čísla hádať nebudem.`;
      state.lastIntent='ADVICE';state.lastProductQuery=null;state.currentType=null;state.currentColor=null;state.currentPrinter=null;state.currentProductId=null;state.selectedProductId=null;state.pendingQuestion=null;
      state.history=[...state.history,{role:'user' as const,content:rawMessage},{role:'assistant' as const,content:answer}].slice(-20);
      return respond({ok:true,route,advisor:{answer:[answer],products:[],groups:[],intent:'product_search',confidence:1,unanswered:false},commerce:null,state,action:{kind:'CLARIFY_PRODUCT'}},{headers:{'Cache-Control':'no-store'}});
    }
    const shortHpCode=normalized(message).match(/\b(\d{2,3}[ax])\b/)?.[1];
    const unknownPrinter=/\b(?:neviem|nepoznam)\b(?:\s+\w+){0,3}\s+\bmodel\w*\b|\bmodel\w*\b(?:\s+\w+){0,3}\s+\b(?:neviem|nepoznam)\b/.test(normalized(message));
    if(shortHpCode&&unknownPrinter&&/\bhp\b/.test(normalized(message))
      && !/\b(?:cf|ce|q|w)[- ]?\d{3,}[a-z0-9]*\b/.test(normalized(message))){
      const answer=`Pri skrátenom označení ${shortHpCode.toUpperCase()} potrebujem potvrdiť presný model tlačiarne HP alebo celý OEM kód z kazety. Pozrite, prosím, výrobný štítok tlačiarne alebo označenie kazety; podľa neúplného údaja kompatibilitu nepotvrdím.`;
      state.lastProductQuery=null;state.currentProductId=null;state.selectedProductId=null;state.pendingQuestion=null;state.currentPrinter=null;state.currentType=null;state.currentColor=null;
      state.history=[...state.history,{role:'user' as const,content:rawMessage},{role:'assistant' as const,content:answer}].slice(-20);
      return respond({ok:true,route,advisor:{answer:[answer],products:[],groups:[],intent:'product_search',confidence:1,unanswered:false},commerce:null,state,action:{kind:'CLARIFY_PRINTER'}},{headers:{'Cache-Control':'no-store'}});
    }
    if (isGeneralDiaryQuestion(message)) {
      const answer = [
        'V ponuke máme štyri typy diárov: denné diáre, týždenné diáre, mesačné diáre a minidiáre.',
        'Aký diár hľadáte? Vyberte typ nižšie alebo napíšte farbu či konkrétny názov.',
      ];
      const advisor = {
        answer,
        products: [],
        groups: [],
        intent: 'calendar_diary_overview',
        confidence: 1,
        unanswered: false,
        handoffSuggested: false,
        sources: diaryOverviewLinks,
      };
      state.lastIntent = 'ADVICE';
      state.lastProductQuery = null;
      state.currentType = null;
      state.currentColor = null;
      state.currentPrinter = null;
      state.currentProductId = null;
      state.selectedProductId = null;
      state.pendingQuestion = null;
      state.history = [...state.history, { role: 'user' as const, content: rawMessage }, { role: 'assistant' as const, content: answer.join(' ') }].slice(-20);
      return respond({ ok: true, route, advisor: { ...advisor, sources: advisorLinks(advisor) }, commerce: null, state, action: null }, { headers: { 'Cache-Control': 'no-store' } });
    }
    if (isGeneralCalendarQuestion(message)) {
      const live = await answerWithOpenAi(message, page, calendarOverviewFacts, state.history);
      const answer = live?.answer?.length ? live.answer : [
        'Áno, v ponuke máme nástenné a stolové kalendáre na rok 2027.',
        'Hľadáte konkrétny kalendár? Napíšte, aký typ alebo motív hľadáte.',
      ];
      const advisor = {
        answer,
        products: [],
        groups: [],
        intent: 'calendar_overview',
        confidence: live?.confidence ?? 1,
        unanswered: false,
        handoffSuggested: false,
        sources: calendarOverviewLinks,
      };
      state.lastIntent = 'ADVICE';
      state.lastProductQuery = null;
      state.currentType = null;
      state.currentColor = null;
      state.currentPrinter = null;
      state.currentProductId = null;
      state.selectedProductId = null;
      state.pendingQuestion = null;
      state.history = [...state.history, { role: 'user' as const, content: rawMessage }, { role: 'assistant' as const, content: answer.join(' ') }].slice(-20);
      return respond({ ok: true, route, advisor: { ...advisor, sources: advisorLinks(advisor) }, commerce: null, state, action: null }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const calendarRoute = Boolean(route.productQuery && isCalendarQuery(route.productQuery));
    const correction=/\b(nie|pise|model|oprava|spravne)\b/.test(normalized(message));
    if (correction && state.currentPrinter && route.intents.includes('PRINTER_SEARCH') && route.productQuery && normalized(route.productQuery)!==normalized(state.currentPrinter) && !samePrinterModel(route.productQuery,state.currentPrinter)) {
      state.checkoutDraft={...(state.checkoutDraft||{}),printerConflict:{previous:state.currentPrinter,candidate:route.productQuery}};
      const answer=`Vidím rozpor v modeli: predtým ${state.currentPrinter}, teraz ${route.productQuery}. Toner zatiaľ nepridám. Prosím odpíšte presný celý model z výrobného štítku tlačiarne.`;
      state.history=[...state.history,{role:'user' as const,content:rawMessage},{role:'assistant' as const,content:answer}].slice(-20);
      return respond({ok:true,route,advisor:{answer:[answer],products:[],groups:[],intent:'printer_conflict',confidence:1,unanswered:false},commerce:null,state,action:{kind:'CLARIFY_PRINTER'}},{headers:{'Cache-Control':'no-store'}});
    }
    if ((state.checkoutDraft as any)?.printerConflict && route.intents.some(x=>['PRODUCT_SEARCH','COMPATIBILITY','BUY_INTENT'].includes(x))) {
      const conflict=(state.checkoutDraft as any).printerConflict;const answer=`Najprv potrebujem potvrdiť presný model tlačiarne (${conflict.previous} alebo ${conflict.candidate}). Bez toho toner nepridám, aby sme neposlali nekompatibilný produkt.`;
      state.history=[...state.history,{role:'user' as const,content:rawMessage},{role:'assistant' as const,content:answer}].slice(-20);
      return respond({ok:true,route,advisor:{answer:[answer],products:[],groups:[],intent:'printer_conflict',confidence:1,unanswered:false},commerce:null,state,action:{kind:'CLARIFY_PRINTER'}},{headers:{'Cache-Control':'no-store'}});
    }
    const adviceOnly = !route.needsProducts && !calendarRoute && route.intents.every(i=>['COMPATIBILITY','COLOR_TYPE_FILTER','PRODUCT_COMPARE'].includes(i));
    const needsAdvisor = Boolean(conversation.deliveryCountry) || adviceOnly || !(route.needsProducts && isProductPriceQuestion(message)) && !calendarRoute && route.intents.some(x => ['ADVICE','POLICY','HUMAN_ESCALATION','UNKNOWN'].includes(x));
    // Poradenska znalostna vrstva a produktovy nakupca sa nacitavaju oddelene.
    // Bezna produktova otazka tak nedrzi v RAM aj cely poradensky modul.
    const educationalFollowup=needsAdvisor && !route.needsProducts && !conversation.deliveryCountry &&
      /jednoduch|priklad|preco|ako to funguje|co to znamena|medzi nimi/.test(normalized(rawMessage))
      ? (await import('../../lib/ai-grounding/primary-advice.ts')).educationalContext(rawMessage,state.history) : null;
    const advisorPromise = needsAdvisor ? import('../../lib/aiSalesAssistant.ts').then(({buildAssistantAnswer})=>buildAssistantAnswer(educationalFollowup?rawMessage:message,page,educationalFollowup?[educationalFollowup as any]:conversation.deliveryCountry ? [] : conversation.contextHistory as any,!useChat)) : Promise.resolve({
      answer: route.needsProducts ? ['V našej ponuke máme tieto produkty:'] : ['Rád vám pomôžem s výberom.'],
      products: [], groups: [], intent: 'commerce', confidence: 1, unanswered: false,
    });
    // A single selected offer is stored in the conversation as “SKU: 15048”.
    // Look up the same catalogue identity when the next turn only says “it”.
    const strictSku = explicitSkuFromMessage(rawMessage) || route.productQuery?.match(/^SKU:\s*(\S+)$/i)?.[1];
    const commercePromise = route.needsProducts && route.productQuery ? (pairedOffers ? Promise.resolve(pairedOffers) : searchCommerce(strictSku || route.productQuery)) : Promise.resolve(null);
    const resolved = await Promise.all([advisorPromise,commercePromise]);
    let advisor:any = resolved[0];
    let commerce:any = resolved[1];
    if(pair && commerce){
      const exact=commerce.products.filter(pair.matches);
      commerce={...commerce,products:exact,presentation:{...commerce.presentation,sets:(commerce.presentation?.sets||[]).filter((set:any)=>set.products?.length===1 && pair.matches(set.products[0])),colors:[...new Set(exact.map((p:any)=>p.color))]}};
      if(!hasExplicitCartAddCommand(rawMessage) && exact.length && route.intents.includes('COMPATIBILITY')){
        advisor={...advisor,answer:['Pri '+pair.code+' máme potvrdený model '+pair.model+' pri produktoch uvedených nižšie.'],products:[],groups:[],unanswered:false,intent:'compatibility'};
      }
    }
    // Verejné API posiela iba skutočné katalógové sady. Virtuálne kombinácie
    // BK+C+M+Y nesmú zostať ani ako skryté dáta pre starší alebo budúci klient.
    if(commerce?.presentation){
      commerce={...commerce,presentation:{...commerce.presentation,sets:(commerce.presentation.sets||[]).filter((set:any)=>set?.packageKind==='catalog'&&Array.isArray(set.products)&&set.products.length===1)}};
    }
    // Pri presnej číselnej rodine (Epson 104, HP 305...) nesmie širší
    // fulltext ponechať susednú sériu 101/103 ani ju použiť ako náhradu.
    // Identitu overujeme aj cez kanonickú URL, preto funguje aj pri produktoch,
    // ktorých názov používa výrobné označenie (napr. C13T00P640), ale slug
    // obsahuje zákaznícke označenie Epson 104.
    const strictFamily=explicitBrandFamily(route.productQuery);
    if (commerce && (strictFamily || strictSku)) {
      const exactProducts = (commerce.products || []).filter((product:any) => strictSku
        ? normalized(product.sku) === normalized(strictSku)
        : matchesExplicitBrandFamily(product, strictFamily!));
      const exactIds=new Set(exactProducts.map((product:any)=>String(product.id)));
      commerce={...commerce,products:exactProducts,presentation:{...(commerce.presentation||{}),sets:(commerce.presentation?.sets||[]).filter((set:any)=>set.products?.length===1&&exactIds.has(String(set.products[0]?.id)))}};
    }
    if (calendarRoute && commerce?.source === 'calendar' && Array.isArray(commerce.products) && commerce.products.length) {
      const count = commerce.products.length;
      const optionCount = count === 1 ? '1 aktuálne dostupnú možnosť' : count < 5 ? `${count} aktuálne dostupné možnosti` : `${count} aktuálne dostupných možností`;
      const diarySubtype = normalized(message).match(/\b(denn|tyzdenn|mesacn|minidiar)\w*\b/)?.[1] || '';
      const diaryOverview = !diarySubtype && /\b(?:diar|diare)\w*\b/.test(normalized(message))
        && /\b(ake|aky|co|mate|predavate|ponukate|ponuke|sortiment|druh|druhy|typ|typy|vybrat|vyber)\w*\b/.test(normalized(message));
      const tableCalendarOverview = /\bstolov\w*\b/.test(normalized(message));
      const wallCalendarOverview = /\bnastenn\w*\b/.test(normalized(message));
      advisor = {
        ...advisor,
        answer: [diaryOverview
          ? `V ponuke máme štyri typy: denné diáre, týždenné diáre, mesačné diáre a minidiáre. Nižšie zobrazujem ${optionCount}; výber môžete spresniť typom alebo farbou.`
          : diarySubtype
            ? `Pre tento typ diára máme v ponuke ${optionCount}. Vybrať si môžete nižšie.`
          : tableCalendarOverview
            ? `Máme viacero stolových kalendárov na rok 2027. Nižšie zobrazujem ${optionCount}. Hľadáte konkrétny motív, rozmer alebo cenovú úroveň?`
            : wallCalendarOverview
              ? `Máme viacero nástenných kalendárov na rok 2027. Nižšie zobrazujem ${optionCount}. Hľadáte konkrétny motív alebo rozmer?`
              : `V našej ponuke máme ${count} ${count === 1 ? 'vhodný produkt' : count < 5 ? 'vhodné produkty' : 'vhodných produktov'}.`],
        products: [], groups: [], intent: 'calendar_search', faq: diaryOverview ? 'calendar-diary-overview' : advisor?.faq, confidence: 1, unanswered: false, handoffSuggested: false,
      };
    }
    const wantsHuman=route.intents.includes('HUMAN_ESCALATION');
    const needsHandoff=wantsHuman||advisor?.unanswered===true;
    if(wantsHuman)advisor={...advisor,answer:['Samozrejme, môžete sa obrátiť na kolegu z našej podpory. Vyplňte telefón alebo e-mail vo formulári nižšie. K otázke môžete priložiť aj predchádzajúce správy. Odošlete ju až potvrdením formulára.'],products:[],groups:[],intent:'handoff',confidence:1,unanswered:false,handoffSuggested:true};
    else if(needsHandoff)advisor={...advisor,handoffSuggested:true};
    const links=advisorLinks(advisor);
    if(['openai-verified-composition','verified-guides'].includes(advisor.source) && advisor.topics?.length===2){
      const {findGuide}=await import('../../lib/ai-grounding/service-guides.ts');
      const other=findGuide(advisor.topics[1]);
      if(other) for(const link of advisorLinks({faq:other.id,intent:other.intent})){
        if(!links.some(x=>x.url===link.url)) links.push(link);
      }
    }
    advisor={...advisor,sources:links};
    state.lastIntent=route.intents[0] || 'UNKNOWN';
    const previousQuery=state.lastProductQuery;
    const isNewProduct=Boolean(route.productQuery&&previousQuery&&normalized(route.productQuery)!==normalized(previousQuery)&&route.intents.some(x=>['PRODUCT_SEARCH','PRINTER_SEARCH'].includes(x)));
    if(isNewProduct){state.currentType=null;state.currentColor=null;state.currentProductId=null;state.selectedProductId=null;state.pendingQuestion=null;}
    if (route.productQuery) state.lastProductQuery=route.productQuery;
    if (commerce?.source==='printer') state.currentPrinter=route.productQuery;
    const explicitlyRequestedTypes=requestedTypes(message);const type=explicitlyRequestedTypes.length===1?explicitlyRequestedTypes[0]:null;const color=requestedColor(message);const wasPendingType=state.pendingQuestion==='product_type';const wasPendingQuantity=state.pendingQuestion==='quantity';
    // Ak zákazník žiada viac typov naraz, nesmieme vetu svojvoľne zúžiť na
    // prvé nájdené slovo. Jediný typ zostáva voľbou pre nákupný dialóg.
    if(explicitlyRequestedTypes.length>1)state.currentType=null;else if(type)state.currentType=type;
    if(color)state.currentColor=color;
    let candidates=commerce?.products||[];
    if(explicitlyRequestedTypes.length>1&&commerce){
      const catalogTypes=new Set(candidates.map((product:any)=>product.type).filter(Boolean));
      const requested=new Set(explicitlyRequestedTypes);
      candidates=candidates.filter((product:any)=>requested.has(product.type));
      commerce={...commerce,products:candidates,presentation:{...(commerce.presentation||{}),sets:(commerce.presentation?.sets||[]).filter((set:any)=>requested.has(set.type)),requestedTypes:explicitlyRequestedTypes,missingRequestedTypes:explicitlyRequestedTypes.filter(productType=>!catalogTypes.has(productType))}};
    }else if(commerce?.presentation){
      commerce={...commerce,presentation:{...commerce.presentation,requestedTypes:explicitlyRequestedTypes}};
    }
    const canBuy=(p:any)=>Number(p?.price||0)>0;
    // Typ produktu patrí do ponuky aj vtedy, keď je konkrétna položka práve
    // vypredaná. Zákazník ju musí vidieť s pravdivou dostupnosťou; iba vloženie
    // do košíka zostáva obmedzené funkciou canBuy.
    const availableTypes=[...new Set(candidates.map((p:any)=>p.type).filter(Boolean))];
    // Pri bežnom hľadaní zobrazíme všetky dostupné typy naraz. Samostatnú
    // otázku na typ potrebujeme iba pri príkaze na nákup, keď by automatický
    // výber kompatibilného/originálneho/renovovaného produktu nebol bezpečný.
    const requiresTypeBeforePurchase=route.intents.includes('BUY_INTENT');
    if(route.needsProducts&&candidates.length&&availableTypes.length>1&&!type&&!state.currentType&&requiresTypeBeforePurchase){
      const savedQty=requestedQuantity(message);state.pendingQuestion='product_type';state.checkoutDraft={...(state.checkoutDraft||{}),guidedQuantity:savedQty||null};
      state.checkoutDraft={...(state.checkoutDraft||{}),guidedSet:wantsCompleteSet(message)};
      const options=['compatible','original','renovated'].filter(productType=>availableTypes.includes(productType));
      const productLabel=customerProductLabel(route.productQuery,message,commerce?.source);
      const answer=`Pre ${productLabel} máme v ponuke ${slovakJoin(options.map(typePlural))} ${productMaterial(candidates)}. Ktorý typ si chcete zobraziť?`;
      state.history=[...state.history,{role:'user' as const,content:rawMessage},{role:'assistant' as const,content:answer}].slice(-20);
      const counts=Object.fromEntries(options.map(productType=>[productType,candidates.filter((p:any)=>p.type===productType).length]));
      return respond({ok:true,route,advisor:{...advisor,answer:[answer]},commerce:null,state,action:{kind:'ASK_PRODUCT_TYPE',options,counts,material:productMaterial(candidates)}},{headers:{'Cache-Control':'no-store'}});
    }
    const candidatesBeforeTypeFilter=[...candidates];
    let requestedTypeUnavailable=false;
    if(state.currentType&&commerce){
      candidates=candidates.filter((p:any)=>p.type===state.currentType);
      requestedTypeUnavailable=candidatesBeforeTypeFilter.length>0&&candidates.length===0;
      commerce={...commerce,products:candidates,presentation:{...(commerce.presentation||{}),sets:(commerce.presentation?.sets||[]).filter((s:any)=>s.type===state.currentType)}};
      if(requestedTypeUnavailable){
        const productLabel=customerProductLabel(route.productQuery||state.lastProductQuery,message,commerce?.source);
        advisor={...advisor,answer:[`Pre ${productLabel} som v presnej produktovej rodine nenašiel ${typePlural(state.currentType)} prevedenie. Inú sériu ani podobný kód vám nenahradím bez vášho výslovného súhlasu.`],products:[],groups:[],intent:'product_search',confidence:1,unanswered:false};
      }
    }
    // Apply a requested single colour before EVERY purchase branch, including
    // a previously selected ID. Never fall back to a different colour.
    const previousSelection=candidates.find((p:any)=>String(p.id)===String(state.selectedProductId||state.currentProductId||''));
    const rememberedSet=!isNewProduct&&!color&&isPackProduct(previousSelection);
    const exactSet=candidates.length===1&&isPackProduct(candidates[0])&&!color;
    const setRequest=wantsCompleteSet(message)||Boolean((state.checkoutDraft as any)?.guidedSet&&wasPendingType)||rememberedSet||exactSet;
    if(state.currentColor&&commerce&&commerce.source!=='calendar'&&!setRequest){
      const beforeColor=candidates;
      candidates=candidates.filter((p:any)=>p.color===state.currentColor&&!isPackProduct(p));
      const ids=new Set(candidates.map((p:any)=>String(p.id)));
      commerce={...commerce,products:candidates,presentation:{...(commerce.presentation||{}),sets:[],colors:[...new Set(candidates.map((p:any)=>p.color))]}};
      if(state.selectedProductId&&!ids.has(String(state.selectedProductId)))state.selectedProductId=null;
      if(state.currentProductId&&!ids.has(String(state.currentProductId)))state.currentProductId=null;
      if(beforeColor.length&&!candidates.length){
        const labels:Record<string,string>={black:'čiernej',cyan:'azúrovej',magenta:'purpurovej',yellow:'žltej'};
        const answer=`Pre zadané označenie nemám potvrdený produkt v požadovanej ${labels[state.currentColor]||state.currentColor} farbe. Inú farbu som nepridal do košíka. Overte, prosím, celý OEM kód a farbu alebo uveďte presný model tlačiarne.`;
        state.pendingQuestion=null;
        state.history=[...state.history,{role:'user' as const,content:rawMessage},{role:'assistant' as const,content:answer}].slice(-20);
        return respond({ok:true,route,advisor:{...advisor,answer:[answer],products:[],groups:[],unanswered:false},commerce,state,action:{kind:'CLARIFY_PRODUCT'}},{headers:{'Cache-Control':'no-store'}});
      }
    }
    // Slovo „chcem“ ešte neznamená, že zákazník vybral konkrétny kalendár.
    // Ak katalóg vrátil viac možností, necháme ich zobrazené a pýtame sa na
    // motív/rozmer. Nikdy svojvoľne neotvoríme množstvo prvého výsledku.
    const ambiguousCalendarSelection = calendarRoute && candidates.filter(canBuy).length > 1;
    const singleCandidates=candidates.filter((p:any)=>!isPackProduct(p));
    const completeSetRequested=setRequest;
    const completeSet=completeSetRequested?chooseCompleteSet(commerce?.presentation?.sets||[],state.currentType,message):null;
    // One identity drives the visible offer, quote, follow-up and cart action.
    // Never quote a single colour while presenting the CMYK pack below it.
    const selected=completeSetRequested ? completeSet?.products[0] || null : singleCandidates.find((p:any)=>canBuy(p)&&String(p.id)===String(state.selectedProductId||state.currentProductId||''))
      || singleCandidates.find((p:any)=>canBuy(p)&&(!state.currentType||p.type===state.currentType)&&(!state.currentColor||p.color===state.currentColor))
      || null;
    if(selected&&!ambiguousCalendarSelection){state.currentProductId=String(selected.id);if((type&&!wasPendingType)||color||route.intents.includes('BUY_INTENT'))state.selectedProductId=String(selected.id);}
    const n=normalized(message);const qty=requestedQuantity(message);let action:any=null;
    if(commerce?.presentation)commerce={...commerce,presentation:{...commerce.presentation,setIntent:completeSetRequested}};
    if(!cartMutationForbidden&&wasPendingQuantity&&qty&&selected){state.pendingQuestion=null;const total=upsertCart(state,selected,qty);action={kind:'ADD_TO_CART',product:selected,quantity:qty};advisor={...advisor,answer:[`Pridal som ${qty} ks produktu ${selected.name} do nákupu. ${fulfilmentSentence(selected,total)}`]};commerce=null;}
    else if(wasPendingType&&type){
      const guidedQty=Number(qty||(state.checkoutDraft as any)?.guidedQuantity||0);
      state.checkoutDraft={...(state.checkoutDraft||{}),guidedQuantity:null,guidedSet:null};
      state.pendingQuestion=null;state.selectedProductId=null;
      const purchasableCandidates=singleCandidates.filter(canBuy);
      if(!cartMutationForbidden&&guidedQty>0&&completeSet){
        const product=completeSet.products[0];const total=upsertCart(state,product,guidedQty);
        action={kind:'ADD_TO_CART',product,quantity:guidedQty};
        advisor={...advisor,answer:[`Pridal som ${guidedQty} ${guidedQty===1?'kompletnú sadu':'kompletné sady'} ${completeSet.label} do nákupu. ${fulfilmentSentence(product,total)}`]};commerce=null;
      }else if(!completeSet&&completeSetRequested){
        const productLabel=customerProductLabel(state.lastProductQuery,message,commerce?.source);
        advisor={...advisor,answer:[`Hotovú CMYK sadu pre ${productLabel} momentálne nemáme v ponuke. Jednotlivé farby si môžete pozrieť nižšie. Do nákupu som zatiaľ nič nepridal.`]};
      }else if(!cartMutationForbidden&&guidedQty>0&&purchasableCandidates.length===1&&selected){
        const total=upsertCart(state,selected,guidedQty);action={kind:'ADD_TO_CART',product:selected,quantity:guidedQty};advisor={...advisor,answer:[`Vybral som ${selected.name} a pridal ${guidedQty} ks do nákupu. ${fulfilmentSentence(selected,total)}`]};commerce=null;
      }else{
        const productLabel=customerProductLabel(state.lastProductQuery,message,commerce?.source);advisor={...advisor,answer:[`Zobrazujem ${typePlural(type)} ${productMaterial(candidates)} pre ${productLabel}. Vyberte konkrétny produkt.`]};
      }
    }
    const explicitAdd=hasExplicitCartAddCommand(message);
    if(!action&&!cartMutationForbidden&&route.intents.includes('BUY_INTENT')&&completeSet&&!ambiguousCalendarSelection){
      const amount=qty||1;
      const product=completeSet.products[0];const total=upsertCart(state,product,amount);action={kind:'ADD_TO_CART',product,quantity:amount};advisor={...advisor,answer:[`Pridal som ${amount} ${amount===1?'kompletnú sadu':'kompletné sady'} ${completeSet.label} do nákupu. ${fulfilmentSentence(product,total)}`]};
      commerce=null;
    } else if(!action&&route.intents.includes('BUY_INTENT')&&completeSetRequested&&!completeSet&&!ambiguousCalendarSelection){
      advisor={...advisor,answer:['Túto hotovú CMYK sadu momentálne nemáme v ponuke. Do nákupu som zatiaľ nič nepridal.']};
    } else if(!action&&!cartMutationForbidden&&route.intents.includes('BUY_INTENT')&&selected&&!ambiguousCalendarSelection){
      if(explicitAdd||qty){const amount=qty||1;const already=state.cart.some((x:any)=>String(x.id)===String(selected.id));if(!already||qty){const total=upsertCart(state,selected,amount);action={kind:'ADD_TO_CART',product:selected,quantity:amount};advisor={...advisor,answer:[`Pridal som ${amount} ks produktu ${selected.name} do nákupu. ${fulfilmentSentence(selected,total)}`]};}else{action={kind:'OPEN_CART'};advisor={...advisor,answer:['Tento produkt už v nákupe máte. Otváram aktuálny nákup.']};}}
      else{state.pendingQuestion='quantity';action={kind:'OPEN_QUANTITY',product:selected};advisor={...advisor,answer:[`Vybrali ste ${selected.name}. Zvoľte množstvo.`]};}
    } else if(route.intents.includes('CART')) {
      action={kind:'OPEN_CART'};const count=state.cart.reduce((sum:number,x:any)=>sum+Number(x.quantity||1),0);advisor={...advisor,answer:[count?`V nákupe máte ${count} ks v ${state.cart.length} položkách.`:'Váš nákup je zatiaľ prázdny.']};
    } else if(route.intents.includes('CHECKOUT')) {
      action=state.cart.length?{kind:'OPEN_CHECKOUT'}:{kind:'OPEN_CART'};advisor={...advisor,answer:[state.cart.length?'Môžeme pokračovať ku kontrole nákupu, adresy, dopravy a platby.':'Nákup je zatiaľ prázdny. Najprv vyberte produkt.']};
    }
    if(!action&&route.needsProducts&&commerce&&!(commerce.products||[]).length&&!requestedTypeUnavailable){
      const answer = calendarRoute
        ? 'Takýto motív som nenašiel. Hľadáte nástenný kalendár, stolový kalendár alebo minidiár? Môžete zadať aj kód produktu.'
        : 'Pod týmto označením som vhodnú náplň nenašiel. Aký je celý model tlačiarne zo štítku alebo presný kód pôvodnej náplne?';
      advisor={...advisor,answer:[answer],products:[],groups:[],intent:calendarRoute?'calendar_search':advisor?.intent,confidence:calendarRoute?1:advisor?.confidence,unanswered:false,handoffSuggested:false};
      action={kind:'CLARIFY_PRODUCT'};
    }
    if(!action&&needsHandoff)action={kind:'OPEN_HANDOFF',reason:wantsHuman?'customer_request':'unanswered'};
    // Pri požiadavke na hotovú sadu neposielame pred ňou ani pod ňou
    // jednotlivé farby. Výstup obsahuje jediný reálny katalógový produkt
    // sady; ak neexistuje, transparentne oznámime nedostupnosť.
    if(!action&&route.needsProducts&&commerce&&completeSetRequested&&commerce.source!=='calendar'){
      if(completeSet){
        const setProduct=completeSet.products[0];
        commerce={...commerce,products:[setProduct],presentation:{...(commerce.presentation||{}),sets:[completeSet],colors:[]}};
      }else{
        const productLabel=customerProductLabel(route.productQuery||state.lastProductQuery,message,commerce?.source);
        commerce={...commerce,products:[],presentation:{...(commerce.presentation||{}),sets:[],colors:[]}};
        if(!requestedTypeUnavailable)advisor={...advisor,answer:[`Hotovú sadu pre ${productLabel} momentálne nemáme v ponuke. Ak máte záujem o jednotlivé farby, napíšte mi, ktoré potrebujete.`],products:[],groups:[],intent:'product_search',confidence:1,unanswered:false};
      }
    }
    if(cartMutationForbidden){
      state.cart=cartBeforeRequest;
      state.pendingQuestion=null;
      if(isCartChangingAction(action?.kind))action=null;
      const safeNotice='Košík som ponechal bez zmien. Produkty si môžete pokojne prezrieť.';
      advisor={...advisor,answer:[...(explicitCartBan?[safeNotice]:[]),...(advisor.answer||[]).filter((line:string)=>!/^Pridal som|^Vybral som.*pridal/i.test(line))]};
    }
    if(cartMutationForbidden && commerce?.products?.length && /\bako\b.*\b(?:objednat|kupit|pridat|vlozit)\b/.test(normalized(message))) {
      advisor={...advisor,answer:[...(advisor.answer||[]),'Pri zvolenom produkte kliknite na Rýchly nákup, vyberte počet kusov a skontrolujte košík. Objednávku dokončíte až v pokladni po výbere dopravy a platby. Touto otázkou ste nákup nepotvrdili; nič som nepridal.']};
    }
    if(/\bzlav\w*\b/.test(n)&&candidates.some((p:any)=>p.type==='compatible')){
      const discountNotice='Pri rovnakom kompatibilnom produkte platí zľava 10 % pri 2–3 ks a 25 % pri 4 a viac kusoch.';
      if(!(advisor.answer||[]).some((line:string)=>/2.?3 ks|4 a viac/.test(normalized(line))))advisor={...advisor,answer:[...(advisor.answer||[]),discountNotice]};
    }
    if((isProductPriceQuestion(message)||/\b(?:cen\w*|kolko|zlav\w*)\b/.test(n))&&/\b[234]\s*(?:ks|kus\w*)\b/.test(n)&&selected?.type==='compatible'&&!action){
      const quantities=[2,3,4].filter(q=>new RegExp(`\\b${q}\\s*(?:ks|kus\\w*)\\b`).test(n));
      const totals=quantities.map(q=>`${q} ks: ${priceForQuantity(selected.price,selected.type,q).totalPrice.toFixed(2).replace('.',',')} € spolu`);
      if(totals.length)advisor={...advisor,answer:[...(advisor.answer||[]),`${selected.name} — ${totals.join('; ')}. Sumy sú po množstevnej zľave, bez dopravy a ďalších zliav.`]};
    }
    if(commerce&&commerce?.source!=='calendar'){
      const productLabel=customerProductLabel(route.productQuery||state.lastProductQuery,message,commerce?.source,commerce?.products);
      commerce={...commerce,queryLabel:productLabel};
    }
    const missingCompatibility=[...(commerce?.products||[]),...(action?.product?[action.product]:[])].filter((p:any)=>!(p.compatible_printers||[]).length&&commerce?.source!=='calendar'&&!calendarRoute);
    if(missingCompatibility.length){
      const names=missingCompatibility.slice(0,3).map((p:any)=>p.name).join('; ');
      advisor={...advisor,answer:[...(advisor.answer||[]),`Pri produkte ${names} nám chýba zoznam kompatibilných tlačiarní. Napíšte nám presný model zo štítku tlačiarne a pred objednaním spolu overíme, či bude pasovať.`]};
    }
    // Opt-in lab evaluation: only public catalogue data, never cart, account,
    // free-form customer text or history. Output does not affect the customer.
    let productModelStatus: 'skipped'|'ok'|'unavailable'|'rejected' = 'skipped';
    if(!attemptedChat&&process.env.OPENAI_PRODUCT_SHADOW_ENABLED==='1'&&process.env.OPENAI_PRODUCT_RECOMMENDATION_ENABLED!=='1'&&!action&&!cartMutationForbidden&&!needsHandoff&&!calendarRoute&&route.needsProducts&&commerce?.products?.length){
      try {
        const facts=productFacts(commerce.products, route.productQuery || '');
        if(facts.length){
          const { evaluateProductClaims } = await import('../../lib/ai-grounding/evaluate-product-claims.ts');
          const result=await evaluateProductClaims(facts);
          productModelStatus=result;
        }
      } catch { productModelStatus='unavailable'; }
    }
    // Optional model recommendation; the server renders verified facts only.
    if(!attemptedChat&&process.env.OPENAI_PRODUCT_RECOMMENDATION_ENABLED==='1'&&!action&&!cartMutationForbidden&&!needsHandoff&&!calendarRoute&&!missingCompatibility.length&&route.needsProducts&&commerce?.products?.length>1&&route.intents.every(i=>['PRODUCT_SEARCH','PRINTER_SEARCH','COMPATIBILITY','ADVICE','COLOR_TYPE_FILTER'].includes(i))&&/\b(?:odporuc\w*|porad\w*|najvyhodnejs\w*)\b/.test(n)&&!/\b(?:zlav\w*|cen\w*|kolko|kup\w*|objedn\w*)\b/.test(n)){
      try{
        const eligible=eligibleOffers(commerce.products, commerce.source==='printer' ? route.productQuery||'' : '');
        const facts=productFacts(eligible,route.productQuery||'');
        const {recommendVerifiedProduct}=await import('../../lib/ai-grounding/product-recommendation.ts');
        const sku=await recommendVerifiedProduct(facts);
        const recommended=eligible.find(p=>p.sku===sku);
        if(recommended){
          identifiedProductSku=recommended.sku;
          state.currentProductId=String(recommended.id);
          state.selectedProductId=null;
          const {productPageYield}=await import('../../lib/ai-page-yield.ts');
          const pages=productPageYield(recommended);
          const unit=pages ? ' Pri deklarovanej výťažnosti '+pages.toLocaleString('sk-SK')+' strán vychádza samotná náplň približne na '+(recommended.price*100/pages).toFixed(2).replace('.',',')+' ct za stranu.' : '';
          advisor={...advisor,answer:[...(advisor.answer||[]),'Odporúčam '+recommended.name+' za '+recommended.price.toFixed(2).replace('.',',')+' € za kus.'+unit],source:'openai-verified-recommendation'};
        }
      }catch{ /* preserve original response */ }
    }
    if(advisor?.unanswered===true||advisor?.intent==='fallback'||Number(advisor?.confidence||0)<0.35){void saveAiUnanswered({message:rawMessage,page,intent:String(advisor?.intent||'fallback'),confidence:Number(advisor?.confidence||0),kind:advisor?.unanswered===true||advisor?.intent==='fallback'?'unknown_question':'low_confidence'}).catch(()=>undefined);}
    state.history=[...state.history,{role:'user' as const,content:rawMessage},{role:'assistant' as const,content:(advisor.answer||[]).join(' ')}].slice(-20);
    return respond({ok:true,route,advisor,commerce,state,action,...(process.env.OPENAI_PRODUCT_SHADOW_ENABLED==='1'?{productModelStatus}:{})},{headers:{'Cache-Control':'no-store'}});
  } catch (error) {
    console.error('[AI Tomas unified]', error);
    return Response.json({ok:false,error:'Teraz sa mi nepodarilo pripraviť odpoveď. Skúste to, prosím, znova.'},{status:500,headers:{'Cache-Control':'no-store'}});
  }
};
