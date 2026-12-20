import {readFile} from 'node:fs/promises';
import {paths,checkTree,allocation,verifySettings,settings,safeguards} from './shopping-split.mjs';
import {sharedExactExclusions} from './shopping-label-shared-exclusions.mjs';

// Only the approved Slovak campaign. No campaign, budget or strategy mutations.
const customer='customers/6100997864', campaign=customer+'/campaigns/24552695450';
const original=customer+'/adGroups/203891792393';
const inkCampaign=customer+'/campaigns/24624068792';
const cap='300000';
const expectedExamples={'52854':'oem-crg075h','52862':'oem-crg729','55129':'oem-crg731'};
const require=(ok,why)=>{if(!ok)throw Error(why)};
const stable=rows=>rows.map(x=>JSON.stringify(x)).sort().join('\n');
const colorSuffixes=['','bk','c','m','y'];
const family=(name,codes,partNumbers=[])=>({name,codes,partNumbers,
 labels:codes.flatMap(code=>colorSuffixes.map(suffix=>'oem-crg'+code+suffix))});
export const pilotFamilies=[
 family('TM OEM | Canon CRG-075 a 075H',['075','075h'],['6362c002','6363c002','6364c002','6365c002','6366c002','6367c002','6368c002','6369c002']),
 family('TM OEM | Canon CRG-729',['729']),
 family('TM OEM | Canon CRG-731 a 731H',['731','731h']),
];
const allLabels=pilotFamilies.flatMap(f=>f.labels);
export function familyNegatives(family){
 // Negative phrase only for explicit CRG codes; numeric-only and ambiguous phrases are exact.
 const terms=new Map();
 const add=(text,matchType)=>terms.set(matchType+'\n'+text,{text,matchType});
 for(const c of family.codes){
   for(const suffix of colorSuffixes){
    const variant=c+suffix;
    for(const text of ['crg'+variant,'crg '+variant])add(text,'PHRASE');
    if(suffix)for(const text of [variant,'canon '+variant,'canon '+variant+' toner'])add(text,'EXACT');
   }
   for(const text of [c,'canon '+c,c+' canon','canon '+c+' toner','canon cartridge '+c,'canon cartridge '+c+' toner','toner canon '+c,'toner '+c+' canon','cartridge canon '+c,'toner '+c,c+' toner','canon '+c+' toner 4 pack'])add(text,'EXACT');
 }
 for(const code of family.partNumbers) add(code,'PHRASE');
 return [...terms.values()];
}
const key=k=>k.matchType+'\n'+k.text.toLowerCase();
const unique=keywords=>[...new Map(keywords.map(k=>[key(k),k])).values()];
export const routingNegatives=index=>unique(pilotFamilies.flatMap((f,i)=>i===index?[]:familyNegatives(f)));
export function pilotPaths(index){
 const list=[];
 for(const label of allLabels){
   if(index>=0 && pilotFamilies[index].labels.includes(label)) for(const p of paths(false))list.push(['3:'+label,...p]);
   else list.push(['3:'+label,false]);
 }
 if(index===-1)for(const p of paths(false))list.push(['3:',...p]); else list.push(['3:',false]);
 return list;
}
export function treeOps(group,leafPaths,next){
 const nodes=new Map(),ops=[];
 for(const path of leafPaths){
  let parent;
  for(let i=0;i<path.length;i++){
   const k=JSON.stringify(path.slice(0,i));
   if(!nodes.has(k)){
    const unit=i===path.length-1;
    const resourceName=customer+'/adGroupCriteria/'+group.split('/').at(-1)+'~'+next();
    const listingGroup={type:unit?'UNIT':'SUBDIVISION'};
    if(parent){const [index,value]=path[i-1].split(':'); listingGroup.parentAdGroupCriterion=parent; listingGroup.caseValue={productCustomAttribute:{index:'INDEX'+index,...(value&&{value})}};}
    const create={adGroup:group,resourceName,status:'ENABLED',negative:unit&&!path.at(-1),listingGroup};
    if(unit&&!create.negative)create.cpcBidMicros=cap;
    ops.push({adGroupCriterionOperation:{create}});nodes.set(k,resourceName);
   }
   parent=nodes.get(k);
  }
 }
 return ops;
}
export function verifyPilotTree(rows,index){
 const found=new Map(rows.map(r=>[r.resourceName,r])),seen=new Set(),leaves=[];
 require(found.size===rows.length&&rows.filter(r=>!r.listingGroup.parentAdGroupCriterion).length===1,'Ambiguous OEM tree root');
 for(const row of rows){let item=row;const path=[];while(item.listingGroup.parentAdGroupCriterion){
  const d=item.listingGroup.caseValue?.productCustomAttribute;
  require(d&&path.length<5,'Unexpected OEM tree dimension or cycle');path.unshift(d.index.slice(5)+':'+(d.value||''));
  item=found.get(item.listingGroup.parentAdGroupCriterion);require(item?.listingGroup.type==='SUBDIVISION','Invalid OEM parent');
 }
 const k=JSON.stringify(path);require(!seen.has(k),'Duplicate OEM node');seen.add(k);
 if(row.listingGroup.type==='UNIT'){require(row.status==='ENABLED'&&(row.negative||row.cpcBidMicros===cap),'Unexpected OEM unit status or bid');leaves.push([...path,!row.negative]);}
 else require(row.listingGroup.type==='SUBDIVISION'&&!row.negative,'Invalid OEM subdivision');
 }
 require(stable(leaves)===stable(pilotPaths(index)),'Wrong OEM allocation');
}
export function describeAllocationDrift(products,expected){
 const observed=new Set(),counts={duplicate:0,extra:0,label2:0,material:0,shipping:0,missing:0},examples=[];
 const record=(reason,id,actual,wanted)=>{
  counts[reason]++;
  if(examples.length<24)examples.push({reason,id,actual,expected:wanted});
 };
 for(const {shoppingProduct:p} of products){
  const id=p.itemId;
  if(observed.has(id)) record('duplicate',id);
  observed.add(id);
  if(!Object.hasOwn(expected,id)) record('extra',id,p.customAttribute2);
  else if(expected[id]!==p.customAttribute2)record('label2',id,p.customAttribute2,expected[id]);
  if(!['ink','toner'].includes(p.customAttribute1))record('material',id,p.customAttribute1);
  if(!['paid-shipping','free-shipping'].includes(p.customAttribute4))record('shipping',id,p.customAttribute4);
 }
 for(const id of Object.keys(expected))if(!observed.has(id))record('missing',id,undefined,expected[id]);
 return {expectedOffers:Object.keys(expected).length,adsRows:products.length,adsUnique:observed.size,counts,examples};
}
export function allocatePilot(products,expected){
 // The same strict safety invariant as the original allocation, now with actionable product-ID diagnostics.
 const drift=describeAllocationDrift(products,expected);
 require(Object.values(drift.counts).every(n=>n===0),'Shopping XML/Ads attribute mismatch; no write: '+JSON.stringify(drift));
 const base=allocation(products,expected),counts=[0,0,0,0];
 for(const {shoppingProduct:p} of products){
  if(p.customAttribute2==='ads-set'&&p.customAttribute1==='ink'&&p.customAttribute4==='paid-shipping')continue;
  const index=pilotFamilies.findIndex(f=>f.labels.includes(p.customAttribute3));
  if(index<0)require(!pilotFamilies.some(f=>f.codes.some(c=>p.customAttribute3?.startsWith('oem-crg'+c))),'Unrecognized OEM label: '+p.customAttribute3);
  if(index>=0)require(p.customAttribute1==='toner','OEM pilot includes a non-toner offer');
  counts[index+1]++;
 }
 require(counts.every(count=>count>0)&&counts.reduce((a,b)=>a+b,0)===base.main,'Incomplete OEM allocation');
 return {main:base.main,ink:base.ink,other:counts[0],pilot:counts.slice(1)};
}
const rootOf=rows=>rows.find(r=>!r.listingGroup.parentAdGroupCriterion).resourceName;
const createNeg=(group,keyword)=>({adGroupCriterionOperation:{create:{adGroup:group,status:'ENABLED',negative:true,keyword}}});
export function buildPilot(before,keywords){
 // Existing per-group exclusion list is copied verbatim; route-specific negatives are added separately.
 const oldKeys=new Set(keywords.map(key));
 require(routingNegatives(-1).every(k=>!oldKeys.has(key(k))),'Existing OEM routing negatives require manual review');
 let id=-1;const next=()=>id--;
 const ops=[];
 for(const [index,f] of pilotFamilies.entries()){
  const group=customer+'/adGroups/'+next();
  ops.push({adGroupOperation:{create:{resourceName:group,campaign,name:f.name,type:'SHOPPING_PRODUCT_ADS',status:'ENABLED',cpcBidMicros:cap}}});
  ops.push({adGroupAdOperation:{create:{adGroup:group,status:'ENABLED',ad:{shoppingProductAd:{}}}}});
  for(const keyword of unique([...keywords,...routingNegatives(index)]))ops.push(createNeg(group,keyword));
  ops.push(...treeOps(group,pilotPaths(index),next));
 }
 ops.push({adGroupCriterionOperation:{remove:rootOf(before)}});
 ops.push(...treeOps(original,pilotPaths(-1),next));
 for(const keyword of routingNegatives(-1))ops.push(createNeg(original,keyword));
 return ops;
}
const readGroups=(search,resource)=>search(customer,`SELECT ad_group.resource_name, ad_group.name, ad_group.status, ad_group.type FROM ad_group WHERE campaign.resource_name = '${resource}' AND ad_group.status != 'REMOVED'`);
const readTree=async(search,group)=>(await search(customer,`SELECT ad_group_criterion.resource_name, ad_group_criterion.negative, ad_group_criterion.status, ad_group_criterion.cpc_bid_micros, ad_group_criterion.listing_group.type, ad_group_criterion.listing_group.parent_ad_group_criterion, ad_group_criterion.listing_group.case_value.product_custom_attribute.index, ad_group_criterion.listing_group.case_value.product_custom_attribute.value FROM ad_group_criterion WHERE ad_group.resource_name = '${group}' AND ad_group_criterion.type = 'LISTING_GROUP' AND ad_group_criterion.status != 'REMOVED'`)).map(r=>r.adGroupCriterion);
const readNegatives=async(search,group)=>(await search(customer,`SELECT ad_group_criterion.resource_name, ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type FROM ad_group_criterion WHERE ad_group.resource_name = '${group}' AND ad_group_criterion.type = 'KEYWORD' AND ad_group_criterion.negative = TRUE AND ad_group_criterion.status = 'ENABLED'`)).map(r=>r.adGroupCriterion);
const assertAds=async(search,group)=>require((await search(customer,`SELECT ad_group_ad.status FROM ad_group_ad WHERE ad_group.resource_name = '${group}' AND ad_group_ad.ad.type = 'SHOPPING_PRODUCT_AD' AND ad_group_ad.status = 'ENABLED'`)).length===1,'Missing or duplicate Shopping product ad');
// The pilot only mutates group resources. Protect both known campaign snapshots
// independently of the 0.30 EUR bids on the existing listing group units.
export function verifyPilotSettings(rows, baseline) {
  require(rows.length === 2 && rows[0].campaign.resourceName === campaign &&
    rows[1].campaign.resourceName === inkCampaign &&
    rows.every(r => ['ENABLED', 'PAUSED'].includes(r.campaign.status)), 'Unexpected campaign state');
  const ceilings = rows.map(r => r.campaign.targetSpend?.cpcBidCeilingMicros);
  const observed = ceilings[0] === '400000' && ceilings[1] === '500000';
  verifySettings(rows, false, observed ? ['400000', '500000'] : [cap, cap]);
  if (baseline) require(stable(rows) === stable(baseline), 'Campaign settings changed during OEM operation');
  return ceilings;
}

// Run 50607243288 reported 51906 after removal from both XML and Merchant.
// Tolerate only this row and only while Ads explicitly marks it ineligible.
export function currentOffers(rows, routing) {
  const seen = new Set();
  const current = [];
  const outside = [];
  for (const row of rows) {
    const {itemId, status} = row.shoppingProduct;
    require(itemId && !seen.has(itemId), 'Missing or duplicate shopping_product.item_id: ' + itemId);
    seen.add(itemId);
    if (Object.hasOwn(routing, itemId)) current.push(row);
    else outside.push({itemId, status});
  }
  const missing = Object.keys(routing).filter(id => !seen.has(id));
  if (missing.length || outside.length) {
    console.log(JSON.stringify({xmlCount: Object.keys(routing).length, adsCount: rows.length,
      outsideCount: outside.length, missingCount: missing.length,
      outside: outside.slice(0, 20), missing: missing.slice(0, 20)}));
  }
  require(!missing.length && outside.every(p => p.itemId === '51906' && p.status === 'NOT_ELIGIBLE'),
    'Unexpected shopping_product.item_id or status against XML');
  verifyRouting(current, routing);
  return current;
}

export function verifyRouting(products, routing) {
  require(products.length === Object.keys(routing).length, 'Incomplete XML routing snapshot');
  for (const {shoppingProduct: p} of products) {
    const labels = routing[p.itemId];
    require(Array.isArray(labels) && labels.length === 4, 'Missing routing for ' + p.itemId);
    labels.forEach((value, i) => {
      const field = 'customAttribute' + (i + 1);
      require(value && value === p[field],
        'Shopping product ' + p.itemId + ' differs from XML in ' + field);
    });
  }
}

async function reportCampaignOffers(search, resource, routing) {
  const rows = await search(customer, `SELECT shopping_product.item_id, shopping_product.status
    FROM shopping_product WHERE shopping_product.campaign = '${resource}'
    AND shopping_product.feed_label = 'SK' AND shopping_product.language_code = 'sk'
    AND shopping_product.channel = 'ONLINE'
    AND shopping_product.custom_attribute2 IN ('ads-set','ads-premium','ads-standard')`);
  const statusCounts = {};
  let unexpected = 0;
  for (const {shoppingProduct: p} of rows) {
    const status = p.status || 'UNKNOWN';
    statusCounts[status] = (statusCounts[status] || 0) + 1;
    if (status !== 'ELIGIBLE' && status !== 'ELIGIBLE_LIMITED') continue;
    const labels = routing[p.itemId];
    const ink = labels && labels[0] === 'ink' && labels[1] === 'ads-set' && labels[3] === 'paid-shipping';
    if (!labels || ink !== (resource === inkCampaign)) unexpected++;
  }
  console.log(JSON.stringify({segment: resource === campaign ? 'main' : 'ink', statusCounts, unexpected}));
  require(!unexpected, 'Unexpected eligible Shopping offers for campaign');
}

export async function activateOemPilot({search,request,mode,selectionFile,copiedKeywords,baseline}){
 const expected=JSON.parse(await readFile(selectionFile,'utf8'));
 const readProducts=async()=>currentOffers(await search(customer,`SELECT shopping_product.item_id, shopping_product.status, shopping_product.custom_attribute1, shopping_product.custom_attribute2, shopping_product.custom_attribute3, shopping_product.custom_attribute4, shopping_product.language_code, shopping_product.channel FROM shopping_product WHERE shopping_product.merchant_center_id = 9068319 AND shopping_product.feed_label = 'SK' AND shopping_product.language_code = 'sk' AND shopping_product.channel = 'ONLINE' AND shopping_product.custom_attribute2 IN ('ads-set','ads-premium','ads-standard')`), routing);
 const routing = JSON.parse(await readFile(selectionFile + '.routing.json', 'utf8'));
 const products = await readProducts();
 const counts=allocatePilot(products,expected);
 if(mode==='oem-activate')for(const [id,label] of Object.entries(expectedExamples)){
  require(products.some(({shoppingProduct:p})=>p.itemId===id&&p.customAttribute3===label),'Expected screenshot offer missing or wrongly mapped: '+id);
 }
 const current = await settings(search);
 const campaignCeilings = verifyPilotSettings(current, baseline);
 if (mode === 'oem-activate' || mode === 'oem-verify') {
   await reportCampaignOffers(search, campaign, routing);
   await reportCampaignOffers(search, inkCampaign, routing);
 }
 const inkGroups=await readGroups(search,inkCampaign);require(inkGroups.length===1&&inkGroups[0].adGroup.resourceName===customer+'/adGroups/201137457285'&&inkGroups[0].adGroup.status==='ENABLED','Unexpected ink campaign');
 const inkGroup = inkGroups[0].adGroup.resourceName;
 const inkTree = await readTree(search, inkGroup);
 checkTree(inkTree, true);
 await assertAds(search,inkGroups[0].adGroup.resourceName);
 const inkNeg=await safeguards(search,inkCampaign,inkGroups[0].adGroup.resourceName);
 require(sharedExactExclusions.every(text=>inkNeg.some(k=>k.text===text&&k.matchType==='EXACT')),'Missing ink exclusions');
 const groups=(await readGroups(search,campaign)).map(r=>r.adGroup);
 const main=groups.find(g=>g.resourceName===original);require(main?.status==='ENABLED','Original Shopping group missing');
 const before=await readTree(search,original),originalKeywords=await safeguards(search,campaign,original);
 require(sharedExactExclusions.every(text=>originalKeywords.some(k=>k.text===text&&k.matchType==='EXACT')),'Missing main exclusions');
 await assertAds(search,original);
 async function recheckBeforeWrite() {
   const latest = await readProducts();
   allocatePilot(latest, expected);
   require(stable(inkGroups) === stable(await readGroups(search, inkCampaign)) &&
     stable(inkTree) === stable(await readTree(search, inkGroup)) &&
     stable(inkNeg) === stable(await safeguards(search, inkCampaign, inkGroup)),
     'Ink settings changed during validation');
   await assertAds(search, inkGroup);
   await assertAds(search, original);
   verifyPilotSettings(await settings(search), current);
 }
 if(groups.length===4){
  const active=pilotFamilies.map(f=>groups.find(g=>g.name===f.name));require(active.every(g=>g&&g.type==='SHOPPING_PRODUCT_ADS'),'Unexpected OEM pilot groups');
  if(active.every(g=>g.status==='PAUSED')){
   checkTree(before,false);
   const set=new Set(originalKeywords.map(key));require(routingNegatives(-1).every(k=>!set.has(key(k))),'Rollback exclusions remain');
   require(mode!=='oem-activate'&&mode!=='oem-verify','Pilot paused after rollback; manual review required');
   console.log(JSON.stringify({oemPilot:'rolled back',...counts,writes:0}));return;
  }
  require(active.every(g=>g.status==='ENABLED'),'Unexpected mixed pilot status');
  verifyPilotTree(before,-1);
  for(const [index,g] of active.entries()){
   await assertAds(search,g.resourceName);verifyPilotTree(await readTree(search,g.resourceName),index);
   const set=new Set((await readNegatives(search,g.resourceName)).map(r=>key(r.keyword)));
   require([...sharedExactExclusions.map(text=>({text,matchType:'EXACT'})),...routingNegatives(index),...(copiedKeywords||[])].every(k=>set.has(key(k))),'Missing pilot exclusions');
  }
  const set=new Set(originalKeywords.map(key));require(routingNegatives(-1).every(k=>set.has(key(k))),'Missing original OEM exclusions');
  if(mode==='oem-rollback'){
   const old=await readNegatives(search,original), routeKeys=new Set(routingNegatives(-1).map(key));
   const remove=old.filter(r=>routeKeys.has(key(r.keyword)));
   require(remove.length===routeKeys.size,'Rollback routing keywords mismatch');
   let id=-1;
   const data={partialFailure:false,mutateOperations:[
    ...active.map(g=>({adGroupOperation:{update:{resourceName:g.resourceName,status:'PAUSED'},updateMask:'status'}})),
    {adGroupCriterionOperation:{remove:rootOf(before)}},
    ...treeOps(original,paths(false),()=>id--),
    ...remove.map(r=>({adGroupCriterionOperation:{remove:r.resourceName}}))
   ]};
   const endpoint=customer+'/googleAds:mutate';
   await request(endpoint,{...data,validateOnly:true});
   require(stable(groups)===stable((await readGroups(search,campaign)).map(r=>r.adGroup))&&stable(before)===stable(await readTree(search,original))&&stable(old)===stable(await readNegatives(search,original)),'Live Shopping settings changed during rollback validation');
   await recheckBeforeWrite();
   await request(endpoint,data);
   await activateOemPilot({search,request,mode:'rollback-verify',selectionFile,baseline:current});return;
  }
  require(mode!=='rollback-verify','Rollback failed to pause pilot groups');
  if(copiedKeywords)require(copiedKeywords.every(k=>set.has(key(k))),'Missing original exclusions after activation');
  console.log(JSON.stringify({oemPilot:'verified',...counts,groups:active.map(g=>({name:g.name,id:g.resourceName.split('/').at(-1)})),budgets:[8,2],strategy:'TARGET_SPEND',campaignCeilings,unitBid:cap}));return;
 }
 require(groups.length===1&&mode!=='oem-verify'&&mode!=='rollback-verify'&&mode!=='oem-rollback','Unexpected group count; no mutation');
 checkTree(before,false);
 if(mode!=='oem-activate'){console.log(JSON.stringify({oemPilot:'not yet activated',...counts,writes:0}));return;}
 require(current.every(r=>r.campaign.status==='ENABLED'),'Campaign paused; no activation');
 require(before.every(r=>r.listingGroup.type!=='UNIT'||r.negative||r.cpcBidMicros===cap),'Original bid differs from expected cap');
 const data={mutateOperations:buildPilot(before,originalKeywords),partialFailure:false};
 const endpoint=customer+'/googleAds:mutate';
 await request(endpoint,{...data,validateOnly:true});
 require(stable(groups)===stable((await readGroups(search,campaign)).map(r=>r.adGroup))&&stable(before)===stable(await readTree(search,original))&&stable(originalKeywords)===stable(await safeguards(search,campaign,original)),'Live Shopping settings changed during validation');
 await recheckBeforeWrite();
 await request(endpoint,data);
 console.log('OEM pilot committed atomically. Verifying live allocation.');
 await activateOemPilot({search,request,mode:'oem-verify',selectionFile,copiedKeywords:originalKeywords,baseline:current});
}
