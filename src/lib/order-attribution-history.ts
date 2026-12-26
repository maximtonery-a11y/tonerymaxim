import {attributionMeta,captureTouch, type OrderAttribution} from './order-attribution.ts';

type Meta={key?:string;value?:unknown};
export type HistoricalWooOrder={id:number;date_created:string;status?:string;meta_data?:Meta[]};
export type HistoricalGa4Row={transactionId:string;date:string;sessionSource:string;sessionMedium:string;sessionCampaignName?:string;sessionDefaultChannelGroup:string;ecommercePurchases:number};
const usable=(s:string)=>!!s&&!/^\((not set|none|direct)\)$/i.test(s);
const dateKey=(s:string)=>s.slice(0,10).replace(/-/g,'');
const read=(o:HistoricalWooOrder,k:string)=>o.meta_data?.find(m=>m.key===k)?.value;
const hasSource=(o:HistoricalWooOrder)=>o.meta_data?.some(m=>/^(?:_tm_attribution_|_wc_order_attribution_)/.test(m.key||'')&&m.value!==''&&m.value!=null);
export function planHistoricalAttribution(orders:HistoricalWooOrder[],rows:HistoricalGa4Row[]){
  const byId=new Map<string,HistoricalGa4Row[]>(), orderCounts=new Map<string,number>();
  for(const row of rows){const a=byId.get(row.transactionId)||[];a.push(row);byId.set(row.transactionId,a);}
  for(const order of orders){const id=String(read(order,'tm_order_number')||'');if(id)orderCounts.set(id,(orderCounts.get(id)||0)+1);}
  const plans:Array<{id:number;meta_data:Array<{key:string;value:string}>}>=[];
  const counts={total:orders.length,existing:0,missing:0,ambiguous:0,unknown:0,matched:0};
  for(const o of orders){
    if(hasSource(o)){counts.existing++;continue;}
    const id=String(read(o,'tm_order_number')||''),found=byId.get(id);
    if(!/^\d{6,12}$/.test(id)||!found){counts.missing++;continue;}
    if(orderCounts.get(id)!==1||found.length!==1){counts.ambiguous++;continue;}
    const r=found[0], ordered=dateKey(o.date_created);
    if(!/^\d{8}$/.test(ordered)||ordered!==r.date||r.ecommercePurchases!==1){counts.ambiguous++;continue;}
    if(!usable(r.sessionSource)||!usable(r.sessionMedium)||/^(direct|unassigned)$/i.test(r.sessionDefaultChannelGroup)||/gopay|paypal|stripe|bankid|trustpay|tagassistant\.google\.com|coloriq\.store|tonerymaxim\.(sk|info)/i.test(r.sessionSource)){counts.unknown++;continue;}
    const url=new URL('https://www.tonerymaxim.sk/');
    url.searchParams.set('utm_source',r.sessionSource);url.searchParams.set('utm_medium',r.sessionMedium);
    if(usable(r.sessionCampaignName||''))url.searchParams.set('utm_campaign',r.sessionCampaignName!);
    if(r.sessionSource.toLowerCase()==='google'){
      const c=({'Paid Search':'search','Paid Shopping':'shopping','Cross-network':'pmax'} as Record<string,string>)[r.sessionDefaultChannelGroup];
      // Cross-network is broader than PMax; never infer campaign type solely from this label.
      if(c&&c!=='pmax')url.searchParams.set('campaign_type',c);
    }
    const t=captureTouch(url.href,'',Date.parse(r.date.slice(0,4)+'-'+r.date.slice(4,6)+'-'+r.date.slice(6,8)+'T00:00:00Z'));
    if(!t||t.channel==='direct_unknown'||t.channel==='unknown'||!Number.isFinite(t.at)){counts.unknown++;continue;}
    const attr:OrderAttribution={version:1,status:'observed',last:t};
    // GA4 session evidence is not a recorded browser touch or first/last order journey.
    const meta=attributionMeta(attr).filter(m=>!['_tm_attribution_first','_tm_attribution_last','_tm_attribution_credited','_wc_order_attribution_session_entry','_wc_order_attribution_referrer','_tm_attribution_evidence','_tm_attribution_method','_tm_attribution_status'].includes(m.key));
    meta.push({key:'_tm_attribution_evidence',value:'ga4_exact_transaction_session'},{key:'_tm_attribution_method',value:'historical_ga4_session'},{key:'_tm_attribution_status',value:'historical'},{key:'_tm_attribution_ga4_channel',value:r.sessionDefaultChannelGroup.slice(0,60)});
    plans.push({id:o.id,meta_data:meta});counts.matched++;
  }
  return {counts,plans};
}
