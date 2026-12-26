import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {captureTouch,normalizeAttribution,updateAttribution,requestOrderAttribution,attributionMeta,ATTRIBUTION_WINDOW_MS} from '../src/lib/order-attribution.ts';
const now=Date.now(),base='https://www.tonerymaxim.sk';
const get=(params='',ref='')=>captureTouch(base+'/produkt/brother-tn-2421'+params,ref,now,'mobile');
const scenarios=[
 ['?gclid=synthetic-test-id','https://google.sk/','google_ads'],
 ['?gbraid=synthetic-test-id','','google_ads'],
 ['?utm_source=google&utm_medium=cpc&network=g','','google_ads'],
 ['?utm_source=google&utm_medium=cpc&campaign_type=shopping','','google_shopping_ads'],
 ['?utm_source=google&utm_medium=cpc&campaign_type=search','','google_search_ads'],
 ['?utm_source=google&utm_medium=cpc&campaign_type=pmax','','google_pmax'],
 ['','https://www.google.sk/','google_organic'],
 ['?utm_source=google&utm_medium=organic','','google_organic'],
 ['?utm_source=google&utm_medium=organic_shopping','','google_free_shopping'],
 ['','https://www.bing.com/','organic_search'],
 ['','https://chatgpt.com/c/PRIVATE','ai'],
 ['?utm_source=chatgpt.com','','ai'],
 ['','https://gemini.google.com/','ai'],
 ['','https://perplexity.ai/','ai'],
 ['?utm_source=gmail&utm_medium=email&utm_campaign=vianoce_2026','','email'],
 ['','https://www.heureka.sk/','comparison'],
 ['?utm_source=facebook&utm_medium=paid_social','','paid_social'],
 ['?fbclid=synthetic-test-id','https://facebook.com/','social'],
 ['','https://www.example.org/private?email=secret@example.org','referral'],
 ['','https://google.sk.example.org/','referral'],
 ['','','direct_unknown'],
 ['?utm_source=google','','campaign']
] as const;
test('attribution channel is retained after client and server normalization, without fabricated Shopping inference',()=>{
 for(const [query,ref,expected] of scenarios){
  const touch=get(query,ref);assert.equal(touch?.channel,expected,query+' '+ref);
  const a=normalizeAttribution(updateAttribution(null,touch,now),true,now);assert.equal(a.last?.channel,expected,query+' '+ref);
 }
});
test('first and last non-direct touch stay through internal navigation, direct return and payment',()=>{
 const a=updateAttribution(null,get('?utm_source=google&utm_medium=cpc'),now);
 const b=updateAttribution(a,captureTouch(base+'/produkt/x','https://chatgpt.com/',now+5000),now+5000);
 const c=updateAttribution(b,captureTouch(base+'/','',now+10000),now+10000);
 assert.equal(c.first?.channel,'google_ads');assert.equal(c.last?.channel,'direct_unknown');assert.equal(c.lastNonDirect?.channel,'ai');
 for(const ref of ['https://www.tonerymaxim.sk/produkt/x','https://gate.gopay.com/','https://accounts.google.com/','https://tagassistant.google.com/']){
  assert.equal(get('',ref),undefined);
 }
 assert.equal(captureTouch(base+'/platba-dokoncena?id=secret','https://gate.gopay.com/',now),undefined);
 assert.equal(normalizeAttribution(c,true,now+ATTRIBUTION_WINDOW_MS+20000).status,'unavailable');
 const meta=Object.fromEntries(attributionMeta(c).map(x=>[x.key,x.value]));
 assert.equal(meta._tm_attribution_channel,'ai');assert.equal(meta._wc_order_attribution_utm_source,'chatgpt.com');
 assert.equal(meta._wc_order_attribution_source_type,'referral');
});
test('no consent, malicious strings, raw click IDs and private URL paths never persist',()=>{
 const a=updateAttribution(null,get('?gclid=synthetic-test-id&utm_campaign=person%40example.org&utm_term=private%20search&utm_content=%3Cscript%3E','https://google.sk/'),now);
 const denied=requestOrderAttribution(new Request(base+'/api/order-create'),a);
 assert.equal(denied.status,'no_consent');assert.equal(attributionMeta(denied).some(x=>x.key.startsWith('_wc_order_attribution_')),false);
 const ok=requestOrderAttribution(new Request(base+'/api/order-create',{headers:{cookie:'tm_analytics_consent=1'}}),a);
 const json=JSON.stringify(attributionMeta(ok));for(const bad of ['synthetic-test-id','person@example.org','private search','<script>'])assert(!json.includes(bad));
 assert.equal(ok.last?.channel,'google_ads');
 assert.equal(captureTouch(base+'/ucet/objednavky/100','https://google.sk/',now),undefined);
 assert.equal(normalizeAttribution({version:1,last:{at:now,source:'evil@example.org',medium:'cpc',referrer:'x@y.com'}},true,now).last?.source,'unknown');
});
test('both checkout creation paths capture source before queue/redirect and payment changes do not replace it',()=>{
 const read=(p:string)=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 for(const p of ['src/pages/api/order-create.ts','src/pages/api/gopay-create.ts'])assert.match(read(p),/attribution: requestOrderAttribution\(request, body\?\.attribution\)/);
 assert.match(read('src/lib/checkout-order.ts'),/\.\.\.attributionMeta\(source\.attribution\)/);
 assert.match(read('src/scripts/checkout.js'),/JSON\.stringify\(\{ \.\.\.orderPreview, attribution: checkoutAttribution\(\) \}\)/);
 assert.match(read('src/lib/checkout-submission.ts'),/key !== "createdAt" && key !== "attribution"/);
 assert.match(read('src/components/Header.astro'),/import "\.\.\/scripts\/order-attribution-client\.ts"/);
});

import {planHistoricalAttribution} from '../src/lib/order-attribution-history.ts';
test('history matches only unique exact transaction with same day and no prior source; direct/payment and duplicates are not guessed',()=>{
 const order=(id:number,n:string,meta:any[]=[])=>({id,date_created:'2026-12-26T14:00:00',meta_data:[{key:'tm_order_number',value:n},...meta]});
 const row=(id:string,source='google',medium='cpc',group='Paid Search')=>({transactionId:id,date:'20261226',sessionSource:source,sessionMedium:medium,sessionDefaultChannelGroup:group,ecommercePurchases:1});
 const x=planHistoricalAttribution([order(1,'300123'),order(2,'300124',[{key:'_wc_order_attribution_utm_source',value:'bing'}]),order(3,'300125'),order(4,'300126'),order(5,'300127'),order(6,'300128'),order(7,'300129')],[row('300123'),row('300124'),row('300125'),row('300125','bing','organic'),row('300126','(direct)','(none)','Direct'),row('300127','gopay.com','referral','Referral'),{...row('300128'),date:'20261225'},row('300129','tagassistant.google.com','referral','Referral')]);
 assert.deepEqual(x.counts,{total:7,existing:1,missing:0,ambiguous:2,unknown:3,matched:1});
 assert.equal(x.plans[0].id,1);const m=Object.fromEntries(x.plans[0].meta_data.map(m=>[m.key,m.value]));
 assert.equal(m._tm_attribution_channel,'google_search_ads');assert.equal(m._tm_attribution_method,'historical_ga4_session');assert.equal(m._tm_attribution_first,undefined);
});
