import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { activateLabels, shoppingSummary } from './shopping-label-groups.mjs';

const customer = 'customers/6100997864';
const campaign = customer + '/campaigns/24552695450';
const group = customer + '/adGroups/203891792393';
const criteria = customer + '/adGroupCriteria/203891792393~';
const labels = ['ads-set', 'ads-premium', 'ads-standard'];

test('a paused Shopping campaign verifies the tree and defers pending product-group changes', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'shopping-selection-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const selectionFile = join(temp, 'selection.json');
  await writeFile(selectionFile, JSON.stringify({ 'approved-offer': 'ads-set' }));

  const root = {
    resourceName: criteria + '1',
    status: 'PAUSED',
    listingGroup: { type: 'SUBDIVISION' },
  };
  const tree = [root, ...[...labels, ''].map((value, index) => ({
    resourceName: criteria + (index + 2),
    status: 'ENABLED',
    negative: !value,
    listingGroup: {
      type: 'UNIT',
      parentAdGroupCriterion: root.resourceName,
      caseValue: { productCustomAttribute: { index: 'INDEX2', value } },
    },
  }))];
  const queries = [];
  const search = async (_customer, query) => {
    queries.push(query);
    if (query.includes('FROM ad_group WHERE')) {
      return [{
        adGroup: { resourceName: group, status: 'ENABLED' },
        campaign: {
          status: 'PAUSED',
          biddingStrategyType: 'TARGET_SPEND',
          shoppingSetting: { feedLabel: 'SK', merchantId: '9068319' },
        },
      }];
    }
    if (query.includes('FROM campaign_criterion')) return [];
    if (query.includes('FROM shopping_product')) {
      return ['approved-offer', 'stale-offer'].map(itemId => ({
        shoppingProduct: { itemId, customAttribute2: 'ads-set', languageCode: 'sk', channel: 'ONLINE' },
      }));
    }
    assert.match(query, /FROM ad_group_criterion/);
    return tree.map(adGroupCriterion => ({ adGroupCriterion }));
  };
  const request = () => assert.fail('Paused campaigns must never call a mutation endpoint.');

  await activateLabels({ customer, campaign, search, request, mode: 'activate', selectionFile });
  assert.equal(queries.length, 4);

  tree.at(-1).negative = false;
  await assert.rejects(activateLabels({ customer, campaign, search, request, mode: 'activate', selectionFile }),
    /The remaining labels must be excluded/);
});

import {allocation, buildSplit, checkTree, paths, verifySettings} from './shopping-split.mjs';

test('approved partial budget split is atomic and neither campaign is started', () => {
  const keyword = {text:'test',matchType:'EXACT'};
  const ops = buildSplit(criteria+'1',[keyword]);
  assert.equal(ops[0].campaignBudgetOperation.update.amountMicros,'8000000');
  assert.equal(ops[1].campaignBudgetOperation.create.amountMicros,'2000000');
  assert.equal(ops[2].campaignOperation.create.status,'PAUSED');
  assert.equal(ops[2].campaignOperation.create.targetSpend.cpcBidCeilingMicros,'300000');
  assert.equal(ops.filter(o=>o.campaignCriterionOperation?.create.adSchedule?.startHour===1).length,7);
  const nodes=ops.flatMap(o=>o.adGroupCriterionOperation?.create ? [o.adGroupCriterionOperation.create] : []);
  assert.deepEqual(nodes.find(n=>n.keyword)?.keyword,keyword);
  const main=nodes.filter(n=>n.adGroup===group);
  const ink=nodes.filter(n=>n.adGroup!==group && n.listingGroup);
  checkTree(main,false);
  checkTree(ink,true);
  assert.throws(()=>checkTree(ink,false));
  assert.throws(()=>checkTree(main.slice(1),false));
  assert.equal(paths(true).filter(path=>path.at(-1)).length,1);
  assert.deepEqual(paths(true)[0],['2:ads-set','1:ink','4:paid-shipping',true]);
  const invalid = {campaign:{status:'ENABLED'},campaignBudget:{}};
  assert.throws(()=>verifySettings([invalid],true));
});

test('Shopping report distinguishes missing offers from changed and invalid labels', () => {
  const expected = { active: 'ads-set', changed: 'ads-premium', missing: 'ads-standard' };
  const offer = (itemId, customAttribute1, customAttribute4) => ({
    shoppingProduct: { itemId, customAttribute1, customAttribute2: 'ads-set', customAttribute4 },
  });
  const products = [
    offer('active', 'ink', 'paid-shipping'),
    offer('changed', 'toner', 'free-shipping'),
    offer('stale', undefined, 'invalid'),
  ];
  const { catalogDigest, ...summary } = shoppingSummary(expected, products);
  assert.deepEqual(summary, {
    fromXml: 3, fromAds: 3, onlyInAds: 1, onlyInXml: 1,
    changedLabel2: 1, invalidLabel1: 1, invalidLabel4: 1,
  });
  assert.equal(catalogDigest, shoppingSummary(expected, [...products].reverse()).catalogDigest);
  assert.notEqual(catalogDigest, shoppingSummary(expected, products.slice(1)).catalogDigest);
});

test('feed matches paid sets with shipping, does not drop single inks or count duplicates', () => {
  const p = (itemId,customAttribute1,customAttribute2,customAttribute4)=>({
    shoppingProduct:{itemId,customAttribute1,customAttribute2,customAttribute4}
  });
  const expected={a:'ads-set',b:'ads-set',c:'ads-standard',d:'ads-set'};
  const products=[p('a','ink','ads-set','paid-shipping'),p('b','ink','ads-set','free-shipping'),
    p('c','ink','ads-standard','paid-shipping'),p('d','toner','ads-set','paid-shipping')];
  assert.deepEqual(allocation(products,expected),{main:3,ink:1});
  assert.throws(()=>allocation(products.slice(1),expected));
  assert.throws(()=>allocation([...products,products[0]],expected));
});

test('migration validates, checks snapshot, writes once and verifies both paused trees', async () => {
  const {splitShopping} = await import('./shopping-split.mjs');
  const {sharedExactExclusions} = await import('./shopping-label-shared-exclusions.mjs');
  const second=customer+'/campaigns/2', otherGroup=customer+'/adGroups/2';
  const products=Array.from({length:2103},(_,i)=>({shoppingProduct:{itemId:String(i),customAttribute2:i<61?'ads-set':'ads-standard',
    customAttribute1:i<61?'ink':'toner',customAttribute4:'paid-shipping'}}));
  const expected=Object.fromEntries(products.map(({shoppingProduct:p})=>[p.itemId,p.customAttribute2]));
  const before = [{resourceName:criteria+'1',listingGroup:{type:'SUBDIVISION'}}];
  let committed=false, drift=false, mainOnly=[], inkOnly=[], missingInkExact=false;
  const calls=[];
  const row = (resourceName,amountMicros)=>({campaign:{resourceName,name:resourceName===second?'TM SK | Atramentové sady s platenou dopravou':'SK',
    status:drift?'ENABLED':'PAUSED',biddingStrategyType:'TARGET_SPEND',targetSpend:{cpcBidCeilingMicros:'300000'},
    shoppingSetting:{feedLabel:'SK',merchantId:'9068319'},geoTargetTypeSetting:{positiveGeoTargetType:'PRESENCE'},
    containsEuPoliticalAdvertising:'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING'},campaignBudget:{referenceCount:1,
      resourceName:customer+'/campaignBudgets/'+(resourceName===second?'2':'16121417941'),amountMicros}});
  const search=async (_,q)=>{
    if(q.includes('FROM campaign WHERE')) return committed?[row(campaign,8000000),row(second,2000000)]:[row(campaign,10000000)];
    if(q.includes('FROM campaign_criterion')) return [{campaignCriterion:{type:'DEVICE',device:{type:'MOBILE'}}},...buildSplit('root',[]).filter(o=>o.campaignCriterionOperation)
      .map(o=>({campaignCriterion:{type:o.campaignCriterionOperation.create.location?'LOCATION':'AD_SCHEDULE',...o.campaignCriterionOperation.create}}))];
    if(q.includes("type='KEYWORD'")) {
      const shared=sharedExactExclusions.map(text=>({text,matchType:'EXACT'}));
      if (missingInkExact && !q.includes(group)) shared[0].matchType='PHRASE';
      const keywords=q.includes(group) ? [...shared,...mainOnly] : [...shared,...inkOnly];
      return keywords.map(keyword=>({adGroupCriterion:{keyword}}));
    }
    if(q.includes('FROM ad_group') && !q.includes('FROM ad_group_')) return [{adGroup:{resourceName:otherGroup,status:'ENABLED'}}];
    if(q.includes('FROM ad_group_ad')) return [{adGroupAd:{status:'ENABLED'}}];
    assert.ok(q.startsWith('tree '));
    if (!committed) return before.map(adGroupCriterion=>({adGroupCriterion}));
    return calls[1].mutateOperations.map(o=>o.adGroupCriterionOperation?.create)
      .filter(c=>c?.listingGroup && (c.adGroup===group)===q.includes(group)).map(adGroupCriterion=>({adGroupCriterion}));
  };
  const ctx={mode:'split-paused',expected,products,before,treeQuery:'tree '+group,planFor:()=>[],search,
    request:async (_,data)=>{calls.push(data);if (!data.validateOnly) committed=true;}};
  await splitShopping(ctx);
  mainOnly=['farebne tlaciarne','nay sk','planeo elektro','faxcopy zvolen','planeo elektro vrable',
    'brother dcp l3560cdw recenze','nay nitra','alza sk rýchly a pohodlný nákup odkiaľkoľvek alza sk',
    'farebné tlačiarne hp','iné vylúčenie'].map(text=>({text,matchType:'EXACT'}));
  inkOnly=[{text:'tlaciaren na fotky',matchType:'EXACT'}];
  await splitShopping({...ctx,mode:'activate'});
  missingInkExact=true;
  await assert.rejects(splitShopping({...ctx,mode:'activate'}),/Missing 1 shared exact exclusions in ink Shopping/);
  missingInkExact=false;
  assert.equal(calls.length,2);
  assert.deepEqual(calls[0],{...calls[1],validateOnly:true});
  assert.equal(calls[1].partialFailure,false);
  committed=false;
  await assert.rejects(splitShopping({...ctx,request:async(_,data)=>{assert.ok(data.validateOnly);drift=true;}}),/changed/);
});
