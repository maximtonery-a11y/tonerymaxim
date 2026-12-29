import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';

const client = await readFile(new URL('../public/tm-analytics.js', import.meta.url), 'utf8');
function browser(allowed: boolean, pathname='/pokladna') {
  const values = new Map([['tm_cookie_consent_v10', JSON.stringify({analytics:allowed})], ['tm_cart_v1','[{"sku":"TEST"}]']]);
  const storage = { getItem:(k:string)=>values.get(k)??null, setItem:(k:string,v:string)=>values.set(k,v) };
  const sent:any[] = [];
  const window:any = {addEventListener(){}};
  const document = { visibilityState:'visible', readyState:'complete', title:'private', referrer:'', addEventListener(){}, documentElement:{scrollHeight:1000} };
  vm.runInNewContext(client,{window,document,localStorage:storage,sessionStorage:storage,location:{pathname,search:'',origin:'https://example.test'},navigator:{language:'sk'},innerWidth:1000,innerHeight:800,crypto:{randomUUID}, URL, URLSearchParams, setInterval(){}, setTimeout(){}, fetch(url:string,opts:any){assert.equal(url,'/api/storefront-events');sent.push(JSON.parse(opts.body));return Promise.resolve({ok:true})}});
  return {window,sent};
}
test('consent denied: no request or purchase dedup signal',()=>{
  const {window,sent}=browser(false);
  assert.equal(window.tmTrackAnalytics('cart_exit_v1_offer'),false);
  assert.equal(sent.length,0);
});
test('checkout diagnostics use allowlisted metadata and omit form content',()=>{
  const {window,sent}=browser(true);
  assert.deepEqual(sent.map(e=>e.type),['pageview','checkout_start']);
  window.tmTrackAnalytics('checkout_start');
  window.tmTrackAnalytics('checkout_validation_error',{meta:{step:'delivery',reason:'pickup_missing',email:'private@example.test'},search:'private',product:'private'});
  window.tmTrackAnalytics('shipping_select',{meta:{label:'private@example.test'}});
  window.tmTrackAnalytics('cart_exit_v1_offer',{meta:{name:'private'}});
  assert.equal(sent.filter(e=>e.type==='checkout_start').length,1);
  assert.deepEqual(sent[2].meta,{step:'delivery',reason:'pickup_missing'});
  assert.equal(sent[2].title,'');
  assert.equal(sent[2].search,undefined);
  assert.equal(sent[2].product,undefined);
  assert.deepEqual(sent[3].meta,{});
  assert.deepEqual(sent[4].meta,{});
  assert.ok(!JSON.stringify(sent).includes('private@example.test'));
});
test('cart view with consent: cart state recorded',()=>{
  const {sent}=browser(true,'/kosik');
  assert.equal(sent.find(e=>e.type==='cart_view').meta.state,'nonempty');
});
test('server: encrypted persistence, owner separation, consent, diagnostics and timeline',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'tm-analytics-test-'));
  const prev=process.env.TM_PERSISTENT_DATA_DIR;
  process.env.TM_PERSISTENT_DATA_DIR=dir;
  try {
    const {saveAnalyticsEvent,readAnalyticsEvents,buildVisits,analyticsForDate,bratislavaDate}=await import('../src/lib/tm-analytics.ts');
    const req=(consent=true,owner=true)=>new Request('https://www.tonerymaxim.sk/api/analytics',{headers:{'user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/133.0.0.0 Safari/537.36','x-tm-analytics-consent':'1',cookie:(consent?'tm_analytics_consent=1':'tm_analytics_consent=0')+(owner?'; tm_analytics_owner=1':'')}});
    const base={path:'/pokladna',sessionId:'test-session',visitorId:'test-visitor'};
    const all=[['pageview',{}],['checkout_start',{}],['cart_exit_v1_offer',{email:'private@example.test'}],['cart_exit_v1_accept',{}],['cart_exit_v1_dismiss',{reason:'escape'}],['shipping_select',{label:'dpd_pickup',address:'private@example.test'}],['payment_select',{label:'gopay'}],['pickup_selected',{label:'dpd',id:'private@example.test'}],['checkout_step',{step:'delivery',action:'completed'}],['checkout_validation_error',{step:'billing',reason:'required_fields',email:'private@example.test'}],['checkout_submit_error',{step:'summary',reason:'network',message:'private@example.test'}],['order_submit',{}]];
    for(const [type,meta] of all) assert.equal((await saveAnalyticsEvent(req(),{...base,type,meta})).ignored,undefined);
    assert.equal((await saveAnalyticsEvent(req(false),{...base,type:'pageview'})).ignored,true);
    const events=await readAnalyticsEvents();
    assert.equal(events.length,all.length);
    assert.equal(events[2].type,'cart_exit_v1_offer');
    assert.deepEqual(events[5].meta,{label:'dpd_pickup'});
    assert.deepEqual(events[9].meta,{step:'billing',reason:'required_fields'});
    assert.ok(!JSON.stringify(events).includes('private@example.test'));
    assert.equal(buildVisits(events)[0].shipping,'dpd_pickup');
    assert.equal(buildVisits(events)[0].payment,'gopay');
    assert.equal(buildVisits(events)[0].owner,true);
    const date=bratislavaDate(new Date().toISOString());
    assert.equal(analyticsForDate(events,date,false).totalVisits,0);
    assert.equal(analyticsForDate(events,date,true).totalVisits,1);
    // Read-side reporting: a GCLID may be stored even when legacy source
    // says direct; repeated pageviews are NOT additional ad clicks.
    const {trafficChannel,visitTrafficChannel,summarizeTrafficForDate}=await import('../src/lib/tm-analytics.ts');
    const pv=(sessionId:string,meta:Record<string,unknown>={},referrer='',owner=false,ts='2026-12-29T10:00:00Z')=>({type:'pageview',path:'/produkt/test',ts,sessionId,meta,referrer,owner,source:'direct'});
    const synthetic=[
      pv('a',{gclid:'SYNTHETIC-A'}),pv('a',{gclid:'SYNTHETIC-A'},'',false,'2026-12-29T10:01:00Z'),
      pv('a',{gclid:'SYNTHETIC-B'},'',false,'2026-12-29T10:02:00Z'),
      pv('b',{gbraid:'SYNTHETIC-BRAID'}),pv('c',{utm_source:'google',utm_medium:'cpc'}),
      pv('d',{},'https://www.google.sk/'),pv('e',{},'https://www.heureka.sk/'),
      pv('f',{},'https://chatgpt.com/'),pv('g',{},''),
      pv('h',{gclid:'SYNTHETIC-OWNER'},'',true),
      pv('i',{gclid:'SYNTHETIC-YESTERDAY'},'',false,'2026-12-28T22:00:00Z'),
      pv('i',{gclid:'SYNTHETIC-YESTERDAY'},'',false,'2026-12-29T10:10:00Z'),
    ];
    const visits=buildVisits(synthetic);
    assert.equal(visitTrafficChannel(visits.find(v=>v.sessionId==='a')!),'google_ads_tagged');
    assert.equal(trafficChannel(pv('x',{wbraid:'SYNTHETIC'})),'google_ads_tagged');
    assert.equal(trafficChannel(pv('x',{utm_source:'facebook',utm_medium:'paid_social'})),'meta_ads_tagged');
    assert.equal(trafficChannel(pv('x',{},'https://gemini.google.com/')),'ai_referral');
    assert.equal(trafficChannel(pv('x',{},'https://google.com.evil.test/')),'other_referral');
    const traffic=summarizeTrafficForDate(visits,'2026-12-29',false);
    assert.equal(traffic.totalVisitStarts,7);
    assert.equal(traffic.googleAdsTaggedVisitStarts,3);
    assert.equal(traffic.googleAdsTaggedSessionsObserved,4);
    assert.equal(traffic.googleAdsTaggedPageviews,6);
    assert.equal(traffic.distinctGclidsObserved,3);
    assert.equal(traffic.channels.google_unattributed,1);
    assert.equal(traffic.channels.heureka,1);
    assert.equal(traffic.channels.ai_referral,1);
    assert.equal(traffic.channels.direct_or_internal,1);
    assert.equal(traffic.googleAdsReportedClicks,null);
    assert.equal(traffic.isGoogleAdsClickTotal,false);
    assert.ok(!JSON.stringify(traffic).includes('SYNTHETIC'));
    assert.equal(summarizeTrafficForDate(visits,'2026-12-29',true).distinctGclidsObserved,4);

    const {POST}=await import('../src/pages/api/storefront-events.ts');
    const oldFlag=process.env.TM_ANALYTICS_ENABLED;
    const endpoint=(consent=true,payload:any={...base,type:'order_submit'},headers:Record<string,string>={})=>POST({request:new Request('https://www.tonerymaxim.sk/api/storefront-events',{method:'POST',headers:{...Object.fromEntries(req(consent).headers),'content-type':'application/json',...headers},body:JSON.stringify(payload)})} as any);
    try {
      process.env.TM_ANALYTICS_ENABLED='true';
      assert.equal((await endpoint(false)).status,200);
      assert.equal((await readAnalyticsEvents()).length,all.length);
      assert.equal((await endpoint(true,{...base,type:'pageview',extra:'x'.repeat(17000)})).status,413);
      assert.equal((await endpoint(true)).status,200);
      assert.equal((await readAnalyticsEvents()).length,all.length+1);
      process.env.TM_ANALYTICS_ENABLED='false';
      const disabled=await endpoint(true);
      assert.equal((await disabled.json()).ignored,true);
      assert.equal((await readAnalyticsEvents()).length,all.length+1);
    } finally { if(oldFlag===undefined)delete process.env.TM_ANALYTICS_ENABLED;else process.env.TM_ANALYTICS_ENABLED=oldFlag; }
    const disk=await readFile(join(dir,'analytics','events.jsonl'),'utf8');
    assert.ok(!disk.includes('test-session'));
  } finally { if(prev===undefined)delete process.env.TM_PERSISTENT_DATA_DIR;else process.env.TM_PERSISTENT_DATA_DIR=prev;await rm(dir,{recursive:true,force:true}); }
});
test('integration: deferred script, hooks and payment states are present',async()=>{
  const read=(name:string)=>readFile(new URL('../'+name,import.meta.url),'utf8');
  const middleware=await read('src/middleware.ts');
  assert.match(middleware,/storefront-events/);
  assert.match(middleware,/url\.pathname === '\/api\/analytics'/);
  const endpoint=await read('src/pages/api/storefront-events.ts');
  assert.match(endpoint,/saveAnalyticsEvent\(request, payload\)/);
  assert.match(endpoint,/MAX_BODY_BYTES = 16_000/);
  assert.match(await read('src/components/Header.astro'),/includeAnalytics && <script is:inline defer src="\/tm-analytics.js"/);
  const panel=await read('src/scripts/cart-exit-panel.js');
  assert.match(panel,/dialog\.showModal\(\);\s*ownTrack\('cart_exit_v1_offer'\)/);
  assert.match(panel,/ownTrack\('cart_exit_v1_accept'\)/);
  const checkout=await read('src/scripts/checkout.js');
  assert.match(checkout,/trackCheckout\("order_submit"\);\s*const response = await fetch/);
  assert.match(checkout,/trackCheckout\("checkout_submit_error"/);
  assert.match(await read('src/pages/platba-dokoncena.astro'),/trackPaymentState/);
  assert.match(await read('src/scripts/smart-search.js'),/trackSearch\("search_submit"\)/);
});

test('unified summary: cohort funnel, errors, offer, sources, privacy and request-only timing',async()=>{
  const { buildVisits }=await import('../src/lib/tm-analytics.ts');
  const { storefrontAnalyticsReport }=await import('../src/lib/tm-analytics-report.ts');
  const pv=(sessionId:string,type:string,path:string,meta:Record<string,unknown>={},extra:any={})=>({sessionId,type,path,meta,ts:'2026-12-29T10:00:00Z',visitorId:'PRIVATE-BROWSER-'+sessionId,...extra});
  const rows=[
    pv('A','pageview','/produkt/toner-067',{gclid:'PRIVATE-CLICK',campaign_id:'12345'}),pv('A','page_load','/produkt/toner-067',{}, {durationMs:1200}),
    pv('A','add_to_cart','/produkt/toner-067'),pv('A','cart_exit_v1_offer','/kosik'),pv('A','cart_exit_v1_accept','/kosik'),
    pv('A','pageview','/pokladna'),pv('A','checkout_start','/pokladna'),pv('A','checkout_progress','/pokladna',{step:'delivery'}),
    pv('A','shipping_select','/pokladna',{label:'dpd_pickup'}),pv('A','payment_select','/pokladna',{label:'gopay'}),
    pv('A','checkout_validation_error','/pokladna',{step:'delivery',reason:'pickup_missing',email:'private@example.test'}),
    pv('B','pageview','/kosik',{}, {referrer:'https://www.heureka.sk/'}),pv('B','cart_view','/kosik',{state:'nonempty'}),pv('B','cart_exit_v1_control','/kosik'),
    pv('C','pageview','/'),pv('C','search_submit','/'),pv('C','search_result','/',{state:'empty'}),pv('C','client_error','/',{reason:'script'}),
    pv('D','pageview','/pokladna'),pv('D','checkout_start','/pokladna'),pv('D','order_submit','/pokladna'),pv('D','order_created','/pokladna'),pv('D','payment_state','/platba-dokoncena',{state:'failed'}),
    pv('OWNER','pageview','/produkt/test',{}, {owner:true}),
  ];
  const report=storefrontAnalyticsReport(buildVisits(rows),'2026-12-29',false,Date.parse('2026-12-29T11:00:00Z'));
  assert.equal(report.audience.visits,4);
  assert.equal(report.conversion.observedStages.checkout,2);
  assert.equal(report.conversion.observedStages.created,1);
  assert.equal(report.conversion.observedStages.confirmed,0);
  assert.equal(report.conversion.inactiveCheckoutWithoutCreated,1);
  assert.equal(report.conversion.inactiveCartWithoutCheckout,1);
  assert.equal(report.conversion.observedErrorsInInactiveCheckouts[0].key,'pickup_missing');
  assert.equal(report.checkout.exitOffer.shown,1);
  assert.equal(report.checkout.exitOffer.accepted,1);
  assert.equal(report.checkout.exitOffer.control,1);
  assert.equal(report.search.resultStateEvents[0].key,'empty');
  assert.equal(report.technical.pageLoad.p50Ms,1200);
  assert.equal(report.acquisition.byTaggedCampaignId[0].campaignId,'12345');
  assert.ok(report.acquisition.bySource.some(s=>s.channel==='google_ads_tagged'&&s.visits===1));
  assert.ok(!JSON.stringify(report).includes('PRIVATE-'));
  assert.ok(!JSON.stringify(report).includes('private@example.test'));
  assert.equal(storefrontAnalyticsReport([],'2026-12-29').technical.pageLoad.p95Ms,null);
});

test('unified auxiliary report: reads existing encrypted sources without writes or raw text',async()=>{
  const {mkdir,writeFile,access}=await import('node:fs/promises');
  const {encryptPrivateLine}=await import('../src/lib/secure-persistence.ts');
  const {readAuxiliaryAnalytics}=await import('../src/lib/tm-analytics-auxiliary.ts');
  const root=await mkdtemp(join(tmpdir(),'tm-unified-report-'));
  const time=Date.parse('2026-12-29T10:00:00Z'), a=randomUUID(),b=randomUUID(),c=randomUUID(),session=randomUUID();
  const photo=join(root,'photo-metrics'),ai=join(root,'ai','response-audit'),cache=join(root,'cache');
  try{
    await mkdir(photo,{recursive:true});await mkdir(ai,{recursive:true});await mkdir(cache,{recursive:true});
    const old=join(photo,'2020-01-01.jsonl');await writeFile(old,'old file must not be deleted');
    const write=async(path:string,rows:any[])=>writeFile(path,rows.map(r=>encryptPrivateLine(JSON.stringify(r))).join('\n')+'\n');
    await write(join(photo,'2026-12-29.jsonl'),[{id:a,step:'start',time},{id:b,step:'start',time},{id:a,step:'offers',time:time+10}]);
    await write(join(ai,'2026-12-29.jsonl'),[{time,turn:a,session,test:false,type:'question'},{time:time+10,turn:a,session,test:false,type:'answer',status:'answered',answer:'PRIVATE-TEXT'},{time,turn:b,session,test:false,type:'question'},{time,turn:c,session,test:true,type:'question'}]);
    await writeFile(join(cache,'checkout-profiler.json'),JSON.stringify([{ts:new Date(time).toISOString(),ok:true,totalMs:100,context:{email:'PRIVATE-TEXT'}},{ts:new Date(time).toISOString(),ok:false,totalMs:200,error:'PRIVATE-TEXT'}]));
    const out=await readAuxiliaryAnalytics('2026-12-29',false,root,cache);
    assert.ok('photo' in out&&out.photo&&out.aiTomas&&out.checkoutServer);
    assert.equal(out.photo.attempts,2);assert.equal(out.photo.withResults,1);
    assert.equal(out.aiTomas.questions,2);assert.equal(out.aiTomas.answered,1);assert.equal(out.aiTomas.noRecordedAnswer,1);
    assert.equal(out.checkoutServer.samples,2);assert.ok('failed' in out.checkoutServer);assert.equal(out.checkoutServer.failed,1);
    assert.ok(!JSON.stringify(out).includes('PRIVATE-TEXT'));
    assert.ok(!JSON.stringify(out).includes(session));
    await access(old);
    assert.equal((await readAuxiliaryAnalytics('../bad',false,root,cache)).status,'invalid_date');
  }finally{await rm(root,{recursive:true,force:true});}
});
