export type SourceMeta = Record<string, unknown>;
const val=(m:SourceMeta,k:string)=>String(m[k]??'').trim().toLowerCase();
const hostOf=(r:string)=>{try {const u=new URL(r);return ['http:','https:'].includes(u.protocol)?u.hostname.toLowerCase():''}catch{return ''}};
const domain=(h:string,d:string)=>h===d||h.endsWith('.'+d);
export function classifySource(referrer:string, meta:SourceMeta={}):string {
 const h=hostOf(referrer), s=val(meta,'utm_source'), m=val(meta,'utm_medium');
 const paid=/^(cpc|ppc|paid|paid_search|paid_social|paidsearch|paidsocial|cpm|display|shopping)$/.test(m);
 const google=['google','googleads','google_ads'].includes(s)||['google.com','google.sk','google.cz','google.co.uk','google.de','google.at','google.hu','google.pl'].some(d=>domain(h,d));
 const bing=s==='bing'||domain(h,'bing.com');
 const heureka=['heureka','heureka.sk','heureka.cz'].includes(s)||domain(h,'heureka.sk')||domain(h,'heureka.cz');
 const metaSocial=['facebook','instagram','meta','fb','ig'].includes(s)||['facebook.com','fb.com','instagram.com'].some(d=>domain(h,d));
 const gc=['gclid','gbraid','wbraid'].some(k=>!!val(meta,k)), ms=!!val(meta,'msclkid');
 if(gc&&ms)return 'unknown';
 if(gc||(google&&paid))return 'Google Ads';
 if(ms||(bing&&paid))return 'Bing Ads';
 if(heureka)return paid?'Heureka – platené':'heureka';
 if(metaSocial||val(meta,'fbclid'))return paid&&metaSocial?'Meta Ads':'Meta – neurčené';
 if(/^(email|e-mail|newsletter)$/.test(m))return 'email';
 const ai:[string,string[],string[]][]=[
 ['AI – ChatGPT',['chatgpt','chatgpt.com','openai'],['chatgpt.com','openai.com']],
 ['AI – Perplexity',['perplexity','perplexity.ai'],['perplexity.ai']],
 ['AI – Copilot',['copilot','copilot.microsoft.com'],['copilot.microsoft.com']],
 ['AI – Gemini',['gemini','gemini.google.com'],['gemini.google.com','bard.google.com']],
 ['AI – Claude',['claude','claude.ai','anthropic'],['claude.ai','anthropic.com']],
 ['AI – ostatné',['grok','mistral','phind','you.com'],['grok.com','x.ai','mistral.ai','phind.com','you.com','meta.ai']]
 ];
 for(const [label,sources,domains] of ai)if(sources.includes(s)||domains.some(d=>domain(h,d)))return label;
 if(google)return 'google';
 if(bing)return 'bing';
 if(['tonerymaxim.sk','tonerymaxim.info','coloriq.store','gopay.com','gopay.cz'].some(d=>domain(h,d)))return 'internal';
 if(h)return 'referral';
 return s||m||referrer?'unknown':'direct';
}
export function hasCampaign(meta:SourceMeta={}):boolean {
 return ['utm_source','utm_medium','utm_campaign','gclid','gbraid','wbraid','msclkid','fbclid','campaign_id','campaignid'].some(k=>!!val(meta,k));
}
