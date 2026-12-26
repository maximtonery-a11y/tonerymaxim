// Marketing attribution is independent of the sales-channel marker and checkout pricing.
// Only bounded, non-identifying campaign data is accepted. No full URL, click identifier,
// query/search text, account identifier or device fingerprint is stored on the order.
export const ATTRIBUTION_KEY = 'tm_order_attribution_v1';
export const ATTRIBUTION_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const channelLabels = {
  google_ads: 'Google reklama', google_shopping_ads: 'Google Nákupy – reklama',
  google_search_ads: 'Google Vyhľadávanie – reklama', google_pmax: 'Google Performance Max',
  google_organic: 'Google – organické vyhľadávanie', google_free_shopping: 'Google Nákupy – bezplatné',
  organic_search: 'Iné organické vyhľadávanie', paid_search: 'Iná platená reklama',
  ai: 'AI asistent', email: 'E-mail', comparison: 'Porovnávač cien', paid_social: 'Platené sociálne siete',
  social: 'Sociálne siete', referral: 'Odkaz z iného webu', campaign: 'Označená kampaň',
  direct_unknown: 'Priamy alebo nezistiteľný zdroj', unknown: 'Nezistené',
} as const;
export type AttributionChannel = keyof typeof channelLabels;
export type AttributionTouch = {
  at: number; channel: AttributionChannel; source: string; medium: string; evidence: string;
  referrer?: string; landing?: string; campaign?: string; campaignId?: string;
  adGroupId?: string; adId?: string; productId?: string; keywordId?: string;
  content?: string; network?: string; campaignType?: string; device?: string; clickSignal?: 'google'|'microsoft'|'meta';
};
export type OrderAttribution = { version: 1; first?: AttributionTouch; last?: AttributionTouch; lastNonDirect?: AttributionTouch; status: 'observed'|'unavailable'|'no_consent' };
const own = (h: string) => /(^|\.)tonerymaxim\.(sk|info)$/.test(h) || /(^|\.)coloriq\.store$/.test(h);
const ignored = (h: string) => own(h) || /(^|\.)(gopay\.(com|cz|sk)|gopayments\.com|paypal\.com|stripe\.com|3dsecure\.sk|trustpay\.eu|bankid\.cz|accounts\.google\.com|tagassistant\.google\.com)$/.test(h);
const hostMatch = (h: string, root: string) => h===root || h.endsWith('.'+root);
const searchHost = (h: string) => /^(?:www\.|m\.)?google\.(?:com|sk|cz|de|at|hu|pl|co\.uk|fr|it|es|com\.au)$/.test(h) ? 'google'
  : ['bing.com','search.yahoo.com','duckduckgo.com','seznam.cz','search.brave.com','ecosia.org','yandex.com','kagi.com','qwant.com','startpage.com'].find(x=>hostMatch(h,x)) || '';
const aiHost = (h: string) => ['chatgpt.com','chat.openai.com','perplexity.ai','copilot.microsoft.com','gemini.google.com','claude.ai','grok.com','meta.ai','deepseek.com','chat.mistral.ai','poe.com','you.com','phind.com'].find(x=>hostMatch(h,x)) || '';
const aiSources: Record<string,string> = {chatgpt:'chatgpt.com',openai:'chatgpt.com',perplexity:'perplexity.ai',copilot:'copilot.microsoft.com',gemini:'gemini.google.com',claude:'claude.ai',grok:'grok.com',deepseek:'deepseek.com',mistral:'chat.mistral.ai',poe:'poe.com'};
const socialHost = (h: string) => ['facebook.com','fb.com','instagram.com','linkedin.com','tiktok.com','youtube.com','reddit.com','pinterest.com','x.com','twitter.com'].find(x=>hostMatch(h,x)) || '';
const comparisonHost = (h: string) => ['heureka.sk','heureka.cz','najnakup.sk','pricemania.sk','zbozi.cz','glami.sk'].find(x=>hostMatch(h,x)) || '';
const isObject = (v: unknown): v is Record<string,unknown> => !!v && typeof v==='object' && !Array.isArray(v);
const token = (v: unknown,n=100) => typeof v==='string' && v.length<=n && /^[A-Za-z0-9._ -]+$/.test(v) && !/\b\d{7,}\b/.test(v) && !/(?:https?|www\.)/i.test(v) ? v.trim() : '';
const identifier = (v:unknown) => typeof v==='string' && /^\d{1,20}$/.test(v)?v:'';
const domain = (v: unknown) => typeof v==='string' && v.length<=120 && /^(?:[a-z0-9-]+\.)+[a-z]{2,24}$/.test(v) ? v : '';
function refHost(value: string) {
  try { const u=new URL(value); return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password?domain(u.hostname.toLowerCase()):''; } catch { return ''; }
}
function publicLanding(path: unknown) {
  if(typeof path!=='string' || path.length>240 || !/^\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]*$/i.test(path))return '';
  // Paths carrying account, contact or payment identifiers are not collected.
  return /^\/(?:produkt|produkty|tlaciarne|tonery|atramentove-naplne|komponenty-do-tlaciarni|poradna|kalendare|firemna-tlac)(?:\/|$)/.test(path)||path==='/'?path:'';
}
function privatePath(path: string) { return /^\/(?:admin|api|ucet|prihlasenie|registracia|zabudnute-heslo|reset-hesla|platba-dokoncena|kosik|pokladna)(?:\/|$)/.test(path); }
function classify(source: string, medium: string, host: string, click?: AttributionTouch['clickSignal'], network='', campaignType=''): {channel:AttributionChannel;source:string;medium:string;evidence:string} {
  const s=source.toLowerCase(),m=medium.toLowerCase();
  const result=(channel:AttributionChannel,source:string,medium:string,evidence:string)=>({channel,source,medium,evidence});
  const google=s==='google'||searchHost(s)==='google'||(!s&&searchHost(host)==='google');
  const ai=(Object.hasOwn(aiSources,s)?aiSources[s]:'')||aiHost(s)||(!s&&aiHost(host));
  const paid=/^(cpc|ppc|paid|paidsearch|paid_search|paid-social|paid_social|display|cpm|shopping|paid-shopping|paid_shopping)$/.test(m);
  if(click==='google'||(google&&paid)){
    const c=campaignType.toLowerCase();
    const group=c==='shopping'||m==='shopping'||m==='paid-shopping'||m==='paid_shopping'?'google_shopping_ads'
      : c==='search'?'google_search_ads':c==='pmax'||c==='performance_max'||c==='performance max'?'google_pmax':'google_ads';
    return result(group,'google','cpc',click==='google'?'google_click_signal':'utm');
  }
  if(m==='email'||m==='e-mail'||m==='newsletter')return result('email',s||'newsletter','email','utm');
  if(ai&&!paid)return result('ai',ai,'referral',s?'utm':'referrer');
  if(google&&/^(organic_shopping|free_shopping|free_listing|free_listings)$/.test(m))return result('google_free_shopping','google','organic_shopping','utm');
  if(google&&(m==='organic'||(!s&&searchHost(host)==='google')))return result('google_organic','google','organic',s?'utm':'referrer');
  if(click==='microsoft')return result('paid_search','bing','cpc','microsoft_click_signal');
  const social=socialHost(s)||socialHost(host)||(['facebook','instagram','tiktok','linkedin','youtube','reddit','pinterest'].includes(s)?s:'');
  if(paid&&social)return result('paid_social',social,m,'utm');
  if(paid)return result('paid_search',s||host||'unknown',m,'utm');
  const comparison=comparisonHost(s)||(!s&&comparisonHost(host))||(['heureka','najnakup','pricemania','zbozi'].includes(s)?s:'');
  if(comparison)return result('comparison',comparison,m||'referral',s?'utm':'referrer');
  const search=searchHost(s)||(!s&&searchHost(host))||(['bing','seznam','yahoo','duckduckgo','brave','ecosia'].includes(s)?s:'');
  if(m==='organic'||search&&!s)return result('organic_search',search||s||'unknown','organic',s?'utm':'referrer');
  if(social)return result('social',social,m||'referral',s?'utm':'referrer');
  // fbclid alone is not proof of an ad. Referrer-less tagged links are labelled
  // as tagged campaigns, never silently attributed to Google organic.
  if(m==='referral'&&(domain(s)||host)&&!ignored(s||host))return result('referral',s||host,'referral',s?'utm':'referrer');
  if(s||m)return result('campaign',s||'unknown',m||'unknown','utm');
  if(host&&!ignored(host)) return result('referral',host,'referral','referrer');
  return result('direct_unknown','(direct)','(none)','no_referrer');
}
export function captureTouch(href:string,referrer:string,now=Date.now(),device=''):AttributionTouch|undefined {
  try {
    const u=new URL(href);
    if(!own(u.hostname)||privatePath(u.pathname))return;
    const host=refHost(referrer);
    const get=(k:string)=>token(u.searchParams.get(k));
    const signal=(k:string)=> /^[A-Za-z0-9_-]{6,300}$/.test(u.searchParams.get(k)||'');
    const clickSignal=signal('gclid')||signal('gbraid')||signal('wbraid')?'google':signal('msclkid')?'microsoft':signal('fbclid')?'meta':undefined;
    const source=get('utm_source'),medium=get('utm_medium'),network=get('network'),campaignType=get('campaign_type')||get('utm_campaign_type');
    if(ignored(host))return; // neither own navigation nor payment return owns attribution
    const base=classify(source,medium,host,clickSignal,network,campaignType);
    const campaign=get('utm_campaign'),content=get('utm_content');
    return {...base,at:now,referrer:host||undefined,landing:publicLanding(u.pathname)||undefined,campaign:campaign||undefined,content:content||undefined,
      campaignId:identifier(u.searchParams.get('campaign_id')||u.searchParams.get('campaignid'))||undefined,
      adGroupId:identifier(u.searchParams.get('ad_group_id')||u.searchParams.get('adgroupid'))||undefined,
      adId:identifier(u.searchParams.get('ad_id')||u.searchParams.get('creative'))||undefined,
      keywordId:identifier(u.searchParams.get('keyword_id')||u.searchParams.get('keywordid'))||undefined,
      productId:identifier(u.searchParams.get('product_id')||u.searchParams.get('productid'))||undefined,
      network:network||undefined,campaignType:campaignType||undefined,device:/^(mobile|tablet|desktop)$/.test(device)?device:undefined,clickSignal};
  } catch{return;}
}
const validChannel=(v:unknown):v is AttributionChannel=>typeof v==='string'&&Object.hasOwn(channelLabels,v);
function cleanTouch(v:unknown,now:number):AttributionTouch|undefined{
  if(!isObject(v)||typeof v.at!=='number'||!Number.isFinite(v.at)||v.at>now+5*60_000||now-v.at>ATTRIBUTION_WINDOW_MS)return;
  // Reclassify from safe evidence fields, not a caller-supplied label. For known
  // Google subtypes accept only explicit campaign-type/network evidence captured in browser.
  const source=token(v.source)|| (v.source==='(direct)'?'':domain(v.source)),medium=token(v.medium)||'',host=domain(v.referrer);
  const clickSignal=['google','microsoft','meta'].includes(String(v.clickSignal))?v.clickSignal as AttributionTouch['clickSignal']:undefined;
  const network=token(v.network,20);
  const type=token(v.campaignType,30);
  const base=classify(source,medium,host,clickSignal,network,type);
  // A normalized referrer or organic label should keep its original evidence.
  const evidence=v.evidence==='referrer'&&host&&!ignored(host)?'referrer':base.evidence;
  return {...base,evidence,at:v.at,referrer:host||undefined,landing:publicLanding(v.landing)||undefined,
    campaign:token(v.campaign)||undefined,content:token(v.content)||undefined,campaignId:identifier(v.campaignId)||undefined,
    adGroupId:identifier(v.adGroupId)||undefined,adId:identifier(v.adId)||undefined,keywordId:identifier(v.keywordId)||undefined,
    productId:identifier(v.productId)||undefined,network:network||undefined,campaignType:type||undefined,device:/^(mobile|tablet|desktop)$/.test(String(v.device))?String(v.device):undefined,clickSignal};
}
export function normalizeAttribution(value:unknown,consent:boolean,now=Date.now()):OrderAttribution {
  if(!consent)return {version:1,status:'no_consent'};
  if(!isObject(value)||value.version!==1)return {version:1,status:'unavailable'};
  const first=cleanTouch(value.first,now),last=cleanTouch(value.last,now),candidate=cleanTouch(value.lastNonDirect,now);
  const lastNonDirect=candidate&&candidate.channel!=='direct_unknown'?candidate:undefined;
  return first||last||lastNonDirect?{version:1,status:'observed',first,last,lastNonDirect}:{version:1,status:'unavailable'};
}
export function updateAttribution(previous:unknown,touch:AttributionTouch|undefined,now=Date.now()):OrderAttribution{
  const prev=normalizeAttribution(previous,true,now);
  if(!touch)return prev;
  return {version:1,status:'observed',first:prev.first||touch,last:touch,lastNonDirect:touch.channel==='direct_unknown'?prev.lastNonDirect:touch};
}
export function requestOrderAttribution(request:Request,value:unknown):OrderAttribution{
  const consent=/(?:^|;\s*)tm_analytics_consent=1(?:;|$)/.test(request.headers.get('cookie')||'');
  return normalizeAttribution(value,consent);
}
export function attributionMeta(value:OrderAttribution|undefined):Array<{key:string;value:string}> {
  const attr=value||{version:1,status:'unavailable'} as OrderAttribution;
  const t=attr.lastNonDirect||attr.last||attr.first;
  const channel=t?.channel&&validChannel(t.channel)?t.channel:'unknown';
  const fields:Record<string,string>={_tm_attribution_version:'1',_tm_attribution_status:attr.status,
    _tm_attribution_channel:channel,_tm_attribution_label:channelLabels[channel],_tm_attribution_method:'last_non_direct_30d',
    _tm_attribution_source:t?.source||'',_tm_attribution_medium:t?.medium||'',_tm_attribution_evidence:t?.evidence||''};
  if(t){
    Object.assign(fields,{_tm_attribution_first:JSON.stringify(attr.first||t),_tm_attribution_last:JSON.stringify(attr.last||t),_tm_attribution_credited:JSON.stringify(t),
      _wc_order_attribution_source_type:channel==='direct_unknown'?'typein':t.evidence==='referrer'?(t.medium==='organic'?'organic':'referral'):'utm',
      _wc_order_attribution_utm_source:t.source,_wc_order_attribution_utm_medium:t.medium,_wc_order_attribution_utm_campaign:t.campaign||'',
      _wc_order_attribution_utm_content:t.content||'',_wc_order_attribution_referrer:t.referrer?'https://'+t.referrer+'/' : '',
      _wc_order_attribution_session_entry:t.landing?'https://www.tonerymaxim.sk'+t.landing:'',
      _wc_order_attribution_device_type:t.device||'',_tm_attribution_campaign_id:t.campaignId||'',_tm_attribution_ad_group_id:t.adGroupId||'',
      _tm_attribution_ad_id:t.adId||'',_tm_attribution_product_id:t.productId||'',_tm_attribution_keyword_id:t.keywordId||''});
  }
  return Object.entries(fields).filter(([,v])=>v!=='').map(([key,value])=>({key,value}));
}
