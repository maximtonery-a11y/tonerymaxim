import { visitTrafficChannel, type TMAnalyticsEvent, type TMVisit } from './tm-analytics.ts';

// This module only analyzes existing consented telemetry. It never writes to
// disk, fetches external services, starts workers, or runs on storefront pages.
const EVENT_TYPES = new Set([
  'pageview','page_duration','page_load','heartbeat','scroll','click','client_error',
  'product_view','add_to_cart','remove_from_cart','cart_view','cart_quantity','cart_cleared',
  'search','search_submit','search_select','search_result','checkout_start','checkout_step',
  'checkout_progress','checkout_validation_error','checkout_submit_error','shipping_select',
  'payment_select','pickup_selected','coupon_result','cart_exit_v1_offer','cart_exit_v1_control',
  'cart_exit_v1_accept','cart_exit_v1_dismiss','order_submit','order_created','order_complete',
  'payment_state','payment_failed',
]);
const STEPS = ['contact','delivery','billing','summary','details_valid','none'] as const;
const REASONS = ['required_fields','pickup_missing','terms_missing','empty_cart','benefits_unavailable',
  'benefits_changed','offer_changed','coupon_unavailable','validation','server','payment','network','unknown'];
const SHIPPING = ['dpd_courier','dpd_pickup','dpd_box','gls_courier','gls_pickup'];
const PAYMENT = ['gopay','applepay','googlepay','bank_prepaid','cod','invoice_org'];
const STATES = ['paid','authorized','canceled','timeouted','failed','created','payment_method_chosen','converted_to_offline','unverified'];
const IDLE_MS = 30 * 60_000;
const dateFormat = new Intl.DateTimeFormat('en-CA', {timeZone:'Europe/Bratislava',year:'numeric',month:'2-digit',day:'2-digit'});
const hourFormat = new Intl.DateTimeFormat('en-GB', {timeZone:'Europe/Bratislava',hour:'2-digit',hourCycle:'h23'});
type Counter = Map<string, number>;
const count = (m: Counter, k: string) => m.set(k, (m.get(k) || 0) + 1);
const rows = (m: Counter, limit = 100) => Array.from(m, ([key, count])=>({key,count})).sort((a,b)=>b.count-a.count || a.key.localeCompare(b.key)).slice(0,limit);
function allowed(raw: unknown, values: readonly string[]): string {
  return typeof raw==='string' && values.includes(raw) ? raw : 'unknown';
}
function pageGroup(path: unknown): string {
  if (typeof path !== "string") return "other";
  const clean = path.split(/[?#]/,1)[0].replace(/\/$/,'') || '/';
  if (clean === '/') return 'home';
  if (/^\/produkt\//.test(clean)) return 'product';
  if (/^\/tlaciarne(?:\/|$)/.test(clean)) return 'printer';
  if (/^\/(produkty|tonery|atramentove-naplne|opticke-valce|komponenty-do-tlaciarni)(?:\/|$)/.test(clean)) return 'catalog';
  if (/^\/poradna(?:\/|$)/.test(clean)) return 'advice';
  if (clean === '/hladat-fotkou') return 'photo_search';
  if (clean === '/kosik') return 'cart';
  if (clean === '/pokladna') return 'checkout';
  if (clean === '/platba-dokoncena') return 'payment_return';
  if (/^\/(ucet|prihlasenie|registracia|reset-hesla|zabudnute-heslo)(?:\/|$)/.test(clean)) return 'account';
  return 'other';
}
function productPath(path: unknown): string | null {
  if (typeof path !== "string") return null;
  const clean = path.replace(/\/$/,'');
  return /^\/produkt\/[a-z0-9][a-z0-9-]{0,180}$/i.test(clean) ? clean : null;
}
function numericId(value: unknown): string | null {
  return typeof value === 'string' && /^\d{1,20}$/.test(value) ? value : null;
}
function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a,b)=>a-b);
  return Math.round(sorted[Math.max(0,Math.ceil(sorted.length*p)-1)]);
}
const msStats = (values: number[]) => ({samples:values.length,p50Ms:percentile(values,.5),p95Ms:percentile(values,.95)});
function validMs(value: unknown): value is number {
  return typeof value==='number' && Number.isFinite(value) && value>=0 && value<=8*60*60_000;
}
function isDay(iso: string, date: string) {
  return Number.isFinite(Date.parse(iso)) && dateFormat.format(new Date(iso))===date;
}
function funnel(v: TMVisit) {
  const e=v.events, has=(t:string)=>e.some(x=>x.type===t);
  const loadedCheckout = v.pages.some(p=>pageGroup(p.path)==='checkout');
  return {
    product:has('product_view')||v.pages.some(p=>pageGroup(p.path)==='product'),
    added:has('add_to_cart'), cart:has('add_to_cart')||e.some(x=>x.type==='cart_view'&&x.meta?.state==='nonempty'),
    checkoutPage:loadedCheckout, checkoutStart:has('checkout_start'), submit:has('order_submit'),
    created:has('order_created')||has('order_complete'), confirmed:has('order_complete'),
    checkout:loadedCheckout||has('checkout_start')||has('order_submit')||has('order_created')||has('order_complete'),
    paid:e.some(x=>x.type==='payment_state'&&x.meta?.state==='paid'),
  };
}
type Funnel = ReturnType<typeof funnel>;
const newFunnel = () => ({visits:0,product:0,added:0,cart:0,checkoutPage:0,checkoutStart:0,checkout:0,submit:0,created:0,confirmed:0,paid:0});
function addFunnel(total:ReturnType<typeof newFunnel>, f:Funnel) {
  total.visits++;
  for(const key of Object.keys(f) as Array<keyof Funnel>) if(f[key])total[key]++;
}
function stage(f:Funnel, v:TMVisit) {
  if(f.confirmed)return 'confirmation_observed';
  if(f.created)return 'order_created';
  if(f.submit)return 'order_submit';
  if(f.checkout) {
    const progress=[...v.events].reverse().find(e=>e.type==='checkout_step'||e.type==='checkout_progress');
    return 'checkout_'+allowed(progress?.meta?.step,STEPS);
  }
  if(f.cart)return 'cart';
  if(f.product)return 'product';
  return 'browsing';
}
function observedReason(e: TMAnalyticsEvent): string {
  return allowed(e.meta?.reason,REASONS);
}
export function storefrontAnalyticsReport(allVisits:TMVisit[], date:string, includeOwner=false, now=Date.now()) {
  const selected=allVisits.filter(v=>(includeOwner||!v.owner)&&isDay(v.startedAt,date));
  const totals=newFunnel(), bySource=new Map<string,ReturnType<typeof newFunnel>>(), byCampaign=new Map<string,ReturnType<typeof newFunnel>>();
  const uniqueBrowsers=new Set<string>(), entries:Counter=new Map(), exits:Counter=new Map(), visited:Counter=new Map(), products:Counter=new Map(), devices:Counter=new Map(), browsers:Counter=new Map();
  const events:Counter=new Map(), checkoutStages:Counter=new Map(), lastStages:Counter=new Map(), stalledStages:Counter=new Map(), stalledReasons:Counter=new Map();
  const shipping:Counter=new Map(), payment:Counter=new Map(), paymentStates:Counter=new Map(), pickup:Counter=new Map(), coupons:Counter=new Map(), errors:Counter=new Map(), searchStates:Counter=new Map(), searchSelections:Counter=new Map(), technicalErrors:Counter=new Map();
  const duration:number[]=[], active:number[]=[], loadTimes:number[]=[], pageLoads=new Map<string,number[]>(), hours=Array.from({length:24},(_,hour)=>({hour,visits:0,checkout:0,created:0}));
  let returning=0,singlePage=0,pageviews=0,ongoing=0,inactiveCartWithoutCheckout=0,inactiveCheckoutWithoutCreated=0,observedUnfinishedWithError=0;
  let unknownEvents=0,clicks=0,searchVisits=0,searchSubmissions=0,viewedPhotoSearch=0,scrollKnown=0,scroll75=0;
  const offer={shown:0,control:0,accepted:0,dismissed:0,shownNoRecordedDecision:0,shownCreated:0,controlCreated:0};
  for(const v of selected) {
    const f=funnel(v), channel=visitTrafficChannel(v); addFunnel(totals,f);
    const group=bySource.get(channel)||newFunnel();addFunnel(group,f);bySource.set(channel,group);
    const campaign=numericId(v.campaign.campaignId);if(campaign){const c=byCampaign.get(campaign)||newFunnel();addFunnel(c,f);byCampaign.set(campaign,c);}
    if(v.visitorId)uniqueBrowsers.add(v.visitorId);
    if(v.returning)returning++;
    pageviews+=v.pageviews;if(v.pageviews===1)singlePage++;
    count(entries,pageGroup(v.landingPage));count(exits,pageGroup(v.exitPage));
    count(devices,allowed(v.device,['mobile','desktop','tablet']));count(browsers,allowed(v.browser,['Edge','Opera','Chrome','Firefox','Safari','Iný']));
    if(validMs(v.durationMs))duration.push(v.durationMs);if(validMs(v.activeMs))active.push(v.activeMs);
    const hour=Number(hourFormat.format(new Date(v.startedAt)));if(hours[hour]){hours[hour].visits++;if(f.checkout)hours[hour].checkout++;if(f.created)hours[hour].created++;}
    const last=stage(f,v);count(lastStages,last);
    const idle=now-Date.parse(v.lastSeenAt)>=IDLE_MS;
    if(!idle)ongoing++;
    const reasons=new Set<string>();
    const seenSteps=new Set<string>(), seenShipping=new Set<string>(), seenPayment=new Set<string>(), seenPaymentStates=new Set<string>(), seenPickup=new Set<string>();
    let searched=false,shown=false,control=false,accepted=false,dismissed=false,sawScroll=false;
    for(const e of v.events) {
      if(EVENT_TYPES.has(e.type))count(events,e.type);else unknownEvents++;
      if(e.type==='click')clicks++;
      if(e.type==='scroll')sawScroll=true;
      if(e.type==='pageview'){
        count(visited,pageGroup(e.path));const product=productPath(e.path);if(product)count(products,product);
      }
      if(e.type==='checkout_step'||e.type==='checkout_progress')seenSteps.add(allowed(e.meta?.step,STEPS));
      if(e.type==='checkout_validation_error'||e.type==='checkout_submit_error'){const reason=observedReason(e);count(errors,e.type+':'+reason);reasons.add(reason);}
      if(e.type==='shipping_select')seenShipping.add(allowed(e.meta?.label,SHIPPING));
      if(e.type==='payment_select')seenPayment.add(allowed(e.meta?.label,PAYMENT));
      if(e.type==='payment_state')seenPaymentStates.add(allowed(e.meta?.state,STATES));
      if(e.type==='pickup_selected')seenPickup.add(allowed(e.meta?.label,['dpd','gls']));
      if(e.type==='coupon_result')count(coupons,allowed(e.meta?.state,['accepted','rejected','unavailable']));
      if(e.type==='search_submit'){searchSubmissions++;searched=true;}
      if(e.type==='search'||e.type==='search_result'||e.type==='search_select')searched=true;
      if(e.type==='search_result')count(searchStates,allowed(e.meta?.state,['found','empty','error']));
      if(e.type==='search_select')count(searchSelections,allowed(e.meta?.state,['product','printer','other']));
      if(e.type==='cart_exit_v1_offer')shown=true;
      if(e.type==='cart_exit_v1_control')control=true;
      if(e.type==='cart_exit_v1_accept')accepted=true;
      if(e.type==='cart_exit_v1_dismiss')dismissed=true;
      if(e.type==='client_error')count(technicalErrors,allowed(e.meta?.reason,['script','resource','promise']));
      if(e.type==='page_load'&&validMs(e.durationMs)&&e.durationMs>0){loadTimes.push(e.durationMs);const k=pageGroup(e.path), samples=pageLoads.get(k)||[];samples.push(e.durationMs);pageLoads.set(k,samples);}
    }
    if(v.pages.some(p=>pageGroup(p.path)==='photo_search'))viewedPhotoSearch++;
    if(sawScroll){scrollKnown++;if(v.maxScroll>=75)scroll75++;}
    if(searched)searchVisits++;
    for(const s of seenSteps)count(checkoutStages,s);
    for(const s of seenShipping)count(shipping,s);
    for(const s of seenPayment)count(payment,s);
    for(const s of seenPaymentStates)count(paymentStates,s);
    for(const s of seenPickup)count(pickup,s);
    if(idle&&f.cart&&!f.checkout)inactiveCartWithoutCheckout++;
    if(idle&&f.checkout&&!f.created){inactiveCheckoutWithoutCreated++;count(stalledStages,last);if(reasons.size)observedUnfinishedWithError++;for(const r of reasons)count(stalledReasons,r);}
    if(shown){offer.shown++;if(accepted)offer.accepted++;if(dismissed)offer.dismissed++;if(!accepted&&!dismissed)offer.shownNoRecordedDecision++;if(f.created)offer.shownCreated++;}
    if(control){offer.control++;if(f.created)offer.controlCreated++;}
  }
  return {
    schemaVersion:1,date,timeZone:'Europe/Bratislava',
    scope:'consented_visits_started_on_date_with_observed_events', includeOwner,
    coverage:{boundedRecentEvents:true,notAllVisitors:true,idleAfterMinutes:30,source:'internal_storefront_events',unknownEvents},
    audience:{visits:totals.visits,observedDistinctBrowserIds:uniqueBrowsers.size,returning,singlePage,pageviews,ongoing,device:rows(devices),browser:rows(browsers),hours},
    navigation:{entryGroups:rows(entries),exitGroups:rows(exits),pageviewGroups:rows(visited),topPublicProductPaths:rows(products,50),recordedButtonOrLinkClicks:clicks,scrollRecordedVisits:scrollKnown,scrollAtLeast75:scroll75,duration:msStats(duration),active:msStats(active)},
    acquisition:{bySource:[...bySource].map(([channel,funnel])=>({channel,...funnel})),byTaggedCampaignId:[...byCampaign].map(([campaignId,funnel])=>({campaignId,...funnel})).sort((a,b)=>b.visits-a.visits).slice(0,50)},
    search:{visits:searchVisits,submitEvents:searchSubmissions,resultStateEvents:rows(searchStates),selectionEvents:rows(searchSelections),photoSearchPageVisits:viewedPhotoSearch},
    conversion:{observedStages:totals,lastObservedStageVisits:rows(lastStages),inactiveCartWithoutCheckout,inactiveCheckoutWithoutCreated,observedUnfinishedWithError,inactiveCheckoutStages:rows(stalledStages),observedErrorsInInactiveCheckouts:rows(stalledReasons)},
    checkout:{stepVisits:rows(checkoutStages),validationAndSubmitErrorEvents:rows(errors),shippingChoiceVisits:rows(shipping),paymentChoiceVisits:rows(payment),pickupChoiceVisits:rows(pickup),paymentStateVisits:rows(paymentStates),couponResultEvents:rows(coupons),exitOffer:offer},
    technical:{pageLoad:msStats(loadTimes),pageLoadByGroup:[...pageLoads].map(([group,samples])=>({group,...msStats(samples)})),clientErrorEvents:rows(technicalErrors)},
    eventCounts:rows(events),
    independentSources:{
      googleAds:{status:'read_separately',metrics:['clicks','invalid_clicks','impressions','cost','conversions']},
      searchConsole:{status:'read_separately',metrics:['organic_clicks','impressions','position','ctr']},
      woo:{status:'read_separately',metrics:['orders','paid','canceled','revenue','cost','margin']},
      merchant:{status:'read_separately',metrics:['product_status','feed_issues']},
      photo:{status:'see_auxiliary',metrics:['attempts','with_results']},
      aiTomas:{status:'see_auxiliary',metrics:['questions','answers','errors','feedback']},
      infrastructure:{status:'read_separately',metrics:['availability','server_errors','resource_usage']},
    },
  };
}
