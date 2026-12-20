import test from 'node:test';
import assert from 'node:assert/strict';
import {pilotFamilies, pilotPaths, routingNegatives, treeOps, verifyPilotTree, describeAllocationDrift, allocatePilot, buildPilot, verifyPilotSettings, verifyRouting} from './shopping-oem-pilot.mjs';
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
