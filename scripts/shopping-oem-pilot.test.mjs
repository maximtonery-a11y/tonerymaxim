import test from 'node:test';
import assert from 'node:assert/strict';
import {pilotFamilies, pilotPaths, routingNegatives, treeOps, verifyPilotTree, describeAllocationDrift, allocatePilot, buildPilot, verifyPilotSettings, verifyRouting, verifyAllLabels, verifyBudgetSnapshot, readOemPreflight, activateOemPilot} from './shopping-oem-pilot.mjs';
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {sharedExactExclusions} from './shopping-label-shared-exclusions.mjs';
import {paths,checkTree,verifySettings} from './shopping-split.mjs';
const main='customers/6100997864/adGroups/203891792393';
const rows=ops=>ops.map(op=>op.adGroupCriterionOperation.create);
function tree(group, path){let n=-1;return rows(treeOps(group,path,()=>n--))}
function matches(path,labels,leaves){
 for(let i=0;i<path.length-1;i++){
  const [dimension,value]=path[i].split(':');
  if(value){if(labels[dimension]!==value)return false;}
  else {
   const alternatives=leaves.filter(p=>p.slice(0,i).join('|')===path.slice(0,i).join('|')&&typeof p[i]==='string')
    .map(p=>p[i].split(':')).filter(([dim,val])=>dim===dimension&&val).map(([,val])=>val);
   if(alternatives.includes(labels[dimension]))return false;
  }
 }
 return true;
}
test('four disjoint OEM groups preserve the original eligible selection, excluding ink split and organic-only',()=>{
 for(const index of [-1,0,1,2])verifyPilotTree(tree(main,pilotPaths(index)),index);
 for(const label of [...pilotFamilies.flatMap(f=>f.labels),'oem-crg064','']){
  for(const kind of ['toner','ink'])for(const segment of ['ads-set','ads-premium','ads-standard','organic-only','']){
   for(const shipping of ['paid-shipping','free-shipping']){
    const labels={1:kind,2:segment,3:label,4:shipping};
    const old=paths(false).filter(p=>matches(p,labels,paths(false)));
    assert.equal(old.length,1);
    const groups=[-1,0,1,2].filter(i=>{
     const leaves=pilotPaths(i), found=leaves.filter(p=>matches(p,labels,leaves));
     assert.equal(found.length,1);
     return found[0].at(-1);
    });
    const target=pilotFamilies.findIndex(f=>f.labels.includes(label));
    assert.deepEqual(groups,old[0].at(-1)?[target]:[],JSON.stringify(labels));
   }
  }
 }
});
test('explicit CRG queries are excluded in all other groups, not own; bare numbers are exact only',()=>{
 for(let i=0;i<pilotFamilies.length;i++)for(const c of pilotFamilies[i].codes){
  for(const j of [-1,0,1,2]){
   const negatives=routingNegatives(j);
   for(const text of ['crg'+c,'crg '+c])assert.equal(negatives.some(k=>k.text===text&&k.matchType==='PHRASE'),i!==j);
   assert.equal(negatives.some(k=>k.text==='canon '+c&&k.matchType==='EXACT'),i!==j);
   for(const suffix of ['bk','c','m','y'])assert.equal(negatives.some(k=>k.text==='crg'+c+suffix&&k.matchType==='PHRASE'),i!==j);
   if(i===0)for(const code of pilotFamilies[0].partNumbers)assert.equal(negatives.some(k=>k.text===code&&k.matchType==='PHRASE'),i!==j);
   assert.ok(negatives.every(k=>k.matchType!=='PHRASE'||(k.text.startsWith('crg')||/^636[2-9]c002$/.test(k.text))));
  }
 }
});
test('allocation includes every selected offer once and rejects drift',()=>{
 const products=[
  ['other','toner','ads-standard','oem-tn2421','paid-shipping'],
  ['075','toner','ads-set','oem-crg075','free-shipping'],
  ['075h','toner','ads-premium','oem-crg075h','free-shipping'],
  ['075hc','toner','ads-premium','oem-crg075hc','free-shipping'],
  ['729','toner','ads-set','oem-crg729','free-shipping'],
  ['731','toner','ads-set','oem-crg731','free-shipping'],
  ['ink','ink','ads-set','oem-pgi580','paid-shipping'],
 ].map(([itemId,customAttribute1,customAttribute2,customAttribute3,customAttribute4])=>({shoppingProduct:{itemId,customAttribute1,customAttribute2,customAttribute3,customAttribute4}}));
 const expected=Object.fromEntries(products.map(({shoppingProduct:p})=>[p.itemId,p.customAttribute2]));
 const routing = Object.fromEntries(products.map(({shoppingProduct: p}) => [
   p.itemId, [p.customAttribute1, p.customAttribute2, p.customAttribute3, p.customAttribute4],
 ]));
 assert.throws(() => allocatePilot(products, expected, null));
 assert.deepEqual(allocatePilot(products,expected,routing),{main:6,ink:1,other:1,pilot:[3,1,1]});
 assert.throws(()=>allocatePilot([...products,products[0]],expected,routing));
 assert.throws(()=>allocatePilot(products.map(r=>r.shoppingProduct.itemId==='075hc'?{shoppingProduct:{...r.shoppingProduct,customAttribute3:'oem-crg075hc-unknown'}}:r),expected,{...routing,'075hc':['toner','ads-premium','oem-crg075hc-unknown','free-shipping']}),/Unrecognized OEM label/);
 assert.throws(()=>allocatePilot(products.slice(0,-1),expected,routing));
});
test('atomic plan only modifies approved main ad groups, copies exclusions and replaces original tree',()=>{
 const before=tree(main,paths(false)),keywords=[{text:'kupit tlaciaren',matchType:'EXACT'}];
 checkTree(before,false);
 const ops=buildPilot(before,keywords);
 assert.equal(ops.filter(op=>op.adGroupOperation).length,3);
 assert.equal(ops.filter(op=>op.adGroupAdOperation).length,3);
 assert.ok(ops.every(op=>['adGroupOperation','adGroupAdOperation','adGroupCriterionOperation'].includes(Object.keys(op)[0])));
 assert.deepEqual(ops.filter(op=>op.adGroupCriterionOperation?.remove).map(op=>op.adGroupCriterionOperation.remove),[before[0].resourceName]);
 const groupIds=ops.filter(op=>op.adGroupOperation).map(op=>op.adGroupOperation.create);
 for(const [index,g] of groupIds.entries()){
  assert.equal(g.campaign,'customers/6100997864/campaigns/24552695450');
  assert.equal(g.cpcBidMicros,'300000');
  const criteria=ops.flatMap(op=>op.adGroupCriterionOperation?.create?[op.adGroupCriterionOperation.create]:[]).filter(c=>c.adGroup===g.resourceName);
  verifyPilotTree(criteria.filter(c=>c.listingGroup),index);
  assert.ok(criteria.some(c=>c.keyword?.text===keywords[0].text&&c.negative));
 }
 const root=ops.flatMap(op=>op.adGroupCriterionOperation?.create?[op.adGroupCriterionOperation.create]:[]).filter(c=>c.adGroup===main&&c.listingGroup);
 verifyPilotTree(root,-1);
 assert.throws(()=>buildPilot(before,routingNegatives(-1)));
 assert.throws(()=>verifyPilotTree(root.slice(0,-1),-1));
});

test('feed mismatch identifies the actual Ads product IDs and keeps the preflight closed',()=>{
 const row=(itemId,customAttribute1='toner',customAttribute2='ads-set',customAttribute4='free-shipping')=>({shoppingProduct:{itemId,customAttribute1,customAttribute2,customAttribute4}});
 const products=[row('A'),row('A'),row('B','drum','ads-standard',''),row('C')];
 const expected={A:'ads-set',B:'ads-premium',D:'ads-set'};
 const drift=describeAllocationDrift(products,expected);
 assert.deepEqual(drift.counts,{duplicate:1,extra:1,label2:1,material:1,shipping:1,missing:1});
 assert.deepEqual(drift.examples.map(x=>[x.reason,x.id]),[['duplicate','A'],['label2','B'],['material','B'],['shipping','B'],['extra','C'],['missing','D']]);
 assert.throws(()=>allocatePilot(products,expected),/attribute mismatch; no write.*"missing":1/);
});

test('OEM pilot pins both campaign ceilings before and after without changing split policy', () => {
  const snapshot = (caps) => caps.map((ceiling, i) => ({
    campaign: {
      resourceName: 'customers/6100997864/campaigns/' + ['24552695450', '24624068792'][i],
      status: 'ENABLED', biddingStrategyType: 'TARGET_SPEND',
      targetSpend: {cpcBidCeilingMicros: ceiling},
      shoppingSetting: {feedLabel: 'SK', merchantId: '9068319'},
      geoTargetTypeSetting: {positiveGeoTargetType: 'PRESENCE'},
      containsEuPoliticalAdvertising: 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING'
    },
    campaignBudget: {referenceCount: 1, amountMicros: i ? 2000000 : 8000000,
      resourceName: 'customers/6100997864/campaignBudgets/16121417941'}
  }));
  const observed = snapshot(['400000', '500000']);
  const standard = snapshot(['300000', '300000']);
  verifyPilotSettings(observed, observed);
  verifyPilotSettings(standard);
  assert.throws(() => verifySettings(observed, false));
  assert.throws(() => verifyPilotSettings(standard, observed));
  assert.throws(() => verifyPilotSettings(snapshot(['500000', '400000'])));
  assert.throws(() => verifyPilotSettings(snapshot(['400000', '300000'])));
  assert.throws(() => verifyPilotSettings(observed.slice().reverse()));
  const paused = structuredClone(observed);
  paused[0].campaign.status = 'PAUSED';
  assert.throws(() => verifyPilotSettings(paused, observed));
  observed[1].campaignBudget.amountMicros = 3000000;
  assert.throws(() => verifyPilotSettings(observed));
});

test('same offer count cannot mask a change in family, selection, type or shipping', () => {
  const labels = ['toner', 'ads-set', 'oem-crg075h', 'free-shipping'];
  const products = [{shoppingProduct: {itemId: '52854', customAttribute1: labels[0],
    customAttribute2: labels[1], customAttribute3: labels[2], customAttribute4: labels[3]}}];
  verifyRouting(products, {52854: labels});
  for (const i of labels.keys()) {
    const changed = [...labels];
    changed[i] = 'other';
    assert.throws(() => verifyRouting(products, {52854: changed}));
  }
  assert.throws(() => verifyRouting(products, {52862: labels}));
});

test('no exception for ineligible or stale IDs outside the XML', () => {
  const xml = {52854: ['toner', 'ads-set', 'oem-crg075h', 'free-shipping']};
  const item = {shoppingProduct: {itemId: '52854', customAttribute1: 'toner',
    customAttribute2: 'ads-set', customAttribute3: 'oem-crg075h', customAttribute4: 'free-shipping'}};
  const expected = {52854: 'ads-set'};
  for (const status of ['NOT_ELIGIBLE', 'ELIGIBLE', 'ELIGIBLE_LIMITED', 'UNKNOWN', undefined]) {
    const extra = {shoppingProduct: {...item.shoppingProduct, itemId: '51906', status}};
    assert.throws(() => verifyRouting([item, extra], xml));
    assert.throws(() => verifyRouting([extra], xml));
    assert.throws(() => allocatePilot([item, extra], expected, xml), /"extra":1/);
  }
  assert.throws(() => verifyRouting([item, item], {...xml, other: xml[52854]}));
});

test('diagnose missing or stale OEM labels before all offers fall into the default group', () => {
  const expected = {52854: 'ads-set', 52862: 'ads-set'};
  const routing = {
    52854: ['toner', 'ads-set', 'oem-crg075h', 'free-shipping'],
    52862: ['toner', 'ads-set', 'oem-crg729', 'free-shipping'],
  };
  const products = Object.keys(expected).map(itemId => ({shoppingProduct: {
    itemId, customAttribute1: 'toner', customAttribute2: 'ads-set', customAttribute4: 'free-shipping',
  }}));
  products[1].shoppingProduct.customAttribute3 = 'old';
  assert.throws(() => allocatePilot(products, expected, routing), error => {
    const details = JSON.parse(error.message.split('differs from XML: ')[1]);
    assert.deepEqual(details.mismatches, [0, 0, 2, 0]);
    assert.equal(details.affected, 2);
    assert.equal(details.missingOem, 1);
    assert.deepEqual(details.examples.map(x => x.actual), [null, 'old']);
    return true;
  });
  assert.throws(() => allocatePilot(products.slice(1), expected, routing), /"missing":1/);
});

function readbackFixture() {
 const labels={
  52854:['compatible','toner','ads-set','oem-crg075h','free-shipping'],
  52862:['renovated','toner','ads-premium','oem-crg729','free-shipping'],
  55129:['compatible','toner','ads-set','oem-crg731','free-shipping'],
  100:['compatible','toner','ads-standard','oem-other','paid-shipping'],
  101:['compatible','ink','ads-set','oem-other','paid-shipping']
 };
 const expected=Object.fromEntries(Object.entries(labels).map(([id,l])=>[id,l[2]]));
 const routing=Object.fromEntries(Object.entries(labels).map(([id,l])=>[id,l.slice(1)]));
 const products=Object.entries(labels).map(([itemId,l])=>({shoppingProduct:{itemId,status:'ELIGIBLE',
  languageCode:'sk',channel:'ONLINE',...Object.fromEntries(l.map((v,i)=>['customAttribute'+i,v]))}}));
 const customer='customers/6100997864';
 const mainCampaign=customer+'/campaigns/24552695450', inkCampaign=customer+'/campaigns/24624068792';
 const ink=customer+'/adGroups/201137457285';
 const budgets=[
  ...[mainCampaign,inkCampaign].map((resourceName,i)=>({campaign:{resourceName,name:i?'TM SK | Atramentové sady s platenou dopravou':'Main',status:'ENABLED',biddingStrategyType:'TARGET_SPEND',
   targetSpend:{cpcBidCeilingMicros:i?'500000':'400000'},shoppingSetting:{feedLabel:'SK',merchantId:'9068319'},
   geoTargetTypeSetting:{positiveGeoTargetType:'PRESENCE'},containsEuPoliticalAdvertising:'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING'},
   campaignBudget:{resourceName:customer+'/campaignBudgets/'+(i?'2':'16121417941'),amountMicros:i?2000000:8000000,referenceCount:1}})),
  {campaign:{resourceName:customer+'/campaigns/24546801525',status:'ENABLED',biddingStrategyType:'MAXIMIZE_CONVERSIONS'},campaignBudget:{resourceName:customer+'/campaignBudgets/3',amountMicros:20000000,referenceCount:1}}
 ];
 const targeting=[{campaignCriterion:{type:'LOCATION',location:{geoTargetConstant:'geoTargetConstants/2703'}}},
  ...['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY'].map(dayOfWeek=>({campaignCriterion:{type:'AD_SCHEDULE',adSchedule:{dayOfWeek,startHour:1,endHour:24,startMinute:'ZERO',endMinute:'ZERO'}}}))];
 const calls=[];
 const search=async (_,q)=>{
  calls.push(q);
  if(q.includes('FROM campaign WHERE'))return q.includes('advertising_channel_type')?budgets.slice(0,2):budgets;
  if(q.includes('FROM shopping_product')) {
   if(q.includes('shopping_product.campaign')) return products.filter(({shoppingProduct:p})=>q.includes(inkCampaign)?p.itemId==='101':p.itemId!=='101');
   assert.match(q,/shopping_product.custom_attribute0/);
   return products;
  }
  if(q.includes('FROM campaign_criterion'))return targeting;
  if(q.includes('FROM ad_group_ad')) return [{adGroupAd:{status:'ENABLED'}}];
  if(q.includes('FROM ad_group_criterion')) {
   if(q.includes('LISTING_GROUP'))return tree(q.includes(ink)?ink:main,paths(q.includes(ink))).map(adGroupCriterion=>({adGroupCriterion}));
   if(q.includes('KEYWORD'))return sharedExactExclusions.map(text=>({adGroupCriterion:{keyword:{text,matchType:'EXACT'}}}));
  }
  if(q.includes('FROM ad_group WHERE'))return [{adGroup:{resourceName:q.includes(inkCampaign)?ink:main,status:'ENABLED',type:'SHOPPING_PRODUCT_ADS',name:'Existing'}}];
  throw Error('Unexpected mocked query '+q);
 };
 return {labels,expected,routing,products,budgets,calls,search};
}

test('all five exact labels are checked, including label0 on unchanged IDs; family counts diagnose drift',()=>{
 const f=readbackFixture();
 const good=verifyAllLabels(f.products,f.labels,f.expected,f.routing);
 assert.deepEqual(good.mismatches,[0,0,0,0,0]);
 assert.deepEqual(good.familyCounts,{expected:[1,1,1],ads:[1,1,1]});
 for(let i=0;i<5;i++){
  const bad=structuredClone(f.products);delete bad[0].shoppingProduct['customAttribute'+i];
  assert.throws(()=>verifyAllLabels(bad,f.labels,f.expected,f.routing),error=>{
   const d=JSON.parse(error.message.split('no write: ')[1]);
   assert.equal(d.adsSyncVerified,false);assert.equal(d.mismatches[i],1);assert.equal(d.examples[0].field,'customAttribute'+i);return true;
  });
 }
 assert.throws(()=>verifyAllLabels([...f.products,f.products[0]],f.labels,f.expected,f.routing),/"duplicateCount":1/);
 const stale=structuredClone(f.products);stale[0].shoppingProduct.itemId='51906';
 assert.throws(()=>verifyAllLabels(stale,f.labels,f.expected,f.routing),/"missingCount":1,"extraCount":1/);
 assert.throws(()=>verifyAllLabels(f.products,{...f.labels,52854:['compatible','toner','ads-set','oem-other','free-shipping']},f.expected,f.routing),/Inconsistent/);
});

test('budget preflight refuses a changed, paused, duplicate, shared or fourth campaign',()=>{
 const f=readbackFixture();assert.deepEqual(verifyBudgetSnapshot(f.budgets).map(r=>r.budgetEUR),[8,2,20]);
 for(const mutate of [
  b=>b[2].campaignBudget.amountMicros=21000000,
  b=>b[0].campaign.status='PAUSED',
  b=>b[0].campaignBudget.referenceCount=2,
  b=>b[1].campaignBudget.resourceName=b[0].campaignBudget.resourceName,
  b=>b.push(b[0]),b=>b.pop()
 ]) {const bad=structuredClone(f.budgets);mutate(bad);assert.throws(()=>verifyBudgetSnapshot(bad),/no write/);}
});

test('read-only OEM workflow actually checks both trees, 20+8+2, repeats inventory read, and cannot mutate',async()=>{
 const f=readbackFixture(),dir=await mkdtemp(join(tmpdir(),'oem-readback-'));
 const selectionFile=join(dir,'paid.json');
 try {
  await writeFile(selectionFile,JSON.stringify(f.expected));
  await writeFile(selectionFile+'.routing.json',JSON.stringify(f.routing));
  await writeFile(selectionFile+'.all-labels.json',JSON.stringify(f.labels));
  await readOemPreflight({search:f.search,selectionFile});
  assert.equal(f.calls.filter(q=>q.includes('shopping_product.custom_attribute0')).length,2);
  assert.ok(f.calls.every(q=>q.trim().startsWith('SELECT ')));
  assert.ok(f.calls.some(q=>q.includes('201137457285')&&q.includes('LISTING_GROUP')));
  let requests=0;
  f.products[0].shoppingProduct.customAttribute0='wrong';
  await assert.rejects(activateOemPilot({mode:'oem-activate',selectionFile,search:f.search,
   request:async()=>{requests++;throw Error('must not call mutate');}}),/all-five-label mismatch/);
  assert.equal(requests,0);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('OEM preflight dispatch does not fall through to activation or Search/demand modes',async()=>{
 const workflow=await readFile(new URL('../.github/workflows/google-ads.yml',import.meta.url),'utf8');
 assert.match(workflow,/OEM_PREFLIGHT:.*Shopping OEM preflight:/);
 assert.match(workflow,/if \[\[ "\$OEM_PREFLIGHT" == "true" \]\]; then\s+gh workflow run google-ads.yml --repo "\$GITHUB_REPOSITORY" --ref main -f mode=oem-preflight\s+exit 0/);
 const entry=await readFile(new URL('./verify-google-ads-connection.mjs',import.meta.url),'utf8');
 assert.match(entry,/if \(mode === 'oem-preflight'\) \{\s+await readOemPreflight\(/);
});
