import fs from 'node:fs/promises';
import {request, search} from './ads-request.mjs';
import {bestseller} from './search-catalog-bestsellers.mjs';
import {groupName, isCatalogGroup, keywordRoute, sameProductAd, searchAd, selectKeywords} from './search-catalog-plan.mjs';

const customer = 'customers/6100997864';
const campaign = customer + '/campaigns/24546801525';
const condition = 'campaign.id = 24546801525';
const mode = process.env.SEARCH_MODE;
if (!['search-preview','search-activate','search-pause'].includes(mode)) throw new Error('Invalid Search mode.');
const [campaignRow] = await search(customer, `SELECT campaign.resource_name, campaign.status,
  campaign.advertising_channel_type, campaign.campaign_budget, campaign.bidding_strategy_type,
  campaign_budget.amount_micros FROM campaign WHERE ${condition}`);
if (campaignRow?.campaign.resourceName !== campaign || campaignRow.campaign.advertisingChannelType !== 'SEARCH'
    || campaignRow.campaign.status !== 'ENABLED') throw new Error('Expected enabled Search campaign.');
const budget = campaignRow.campaignBudget.amountMicros;
const bidding = campaignRow.campaign.biddingStrategyType;
const query = statement => search(customer, statement);
const loadGroups = () => query(`SELECT ad_group.name, ad_group.resource_name, ad_group.status
  FROM ad_group WHERE ${condition} AND ad_group.status != 'REMOVED'`);
const loadAds = () => query(`SELECT ad_group.name, ad_group_ad.status, ad_group_ad.ad.type,
  ad_group_ad.ad.final_urls, ad_group_ad.ad.responsive_search_ad.headlines,
  ad_group_ad.ad.responsive_search_ad.descriptions, ad_group_ad.primary_status, ad_group_ad.policy_summary.approval_status
  FROM ad_group_ad WHERE ${condition} AND ad_group_ad.status != 'REMOVED' AND ad_group.status != 'REMOVED'`);
const loadKeywords = () => query(`SELECT ad_group.name, ad_group.status, ad_group_criterion.resource_name,
  ad_group_criterion.status, ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type,
  ad_group_criterion.final_urls FROM ad_group_criterion WHERE ${condition} AND ad_group_criterion.type = 'KEYWORD'
  AND ad_group_criterion.negative = FALSE AND ad_group_criterion.status != 'REMOVED' AND ad_group.status != 'REMOVED'`);
async function mutate(ops, validateOnly) {
  if (ops.length) await request(customer + '/googleAds:mutate', {mutateOperations:ops, validateOnly, partialFailure:false});
}
const managed = rows => rows.filter(r => isCatalogGroup(r.adGroup.name));
const groups = managed(await loadGroups());
if (mode === 'search-pause') {
  const ops = groups.filter(r=>r.adGroup.status === 'ENABLED').map(r => ({
    adGroupOperation:{update:{resourceName:r.adGroup.resourceName,status:'PAUSED'},updateMask:'status'},
  }));
  await mutate(ops,true);
  await mutate(ops,false);
  if (managed(await loadGroups()).some(r=>r.adGroup.status==='ENABLED')) throw new Error('Pause readback failed.');
  console.log('Verified paused catalog groups: ' + groups.length);
} else {
  const manifest = JSON.parse(await fs.readFile(process.env.RUNNER_TEMP + '/search-products.json','utf8'));
  if (!manifest.products.length || manifest.products.some(p => !/^https:\/\/www\.tonerymaxim\.sk\/produkt\/[a-zA-Z0-9%-]+\/?$/.test(p.url))) {
    throw new Error('Invalid product destinations.');
  }
  if (groups.some(r=>r.adGroup.status !== 'ENABLED')) throw new Error('A catalog group was manually paused. Preserving that choice.');
  const keywords = await loadKeywords();
  const owned = managed(keywords);
  const external = keywords.filter(r => !isCatalogGroup(r.adGroup.name) && r.adGroup.status === 'ENABLED' &&
    r.adGroupCriterion.status === 'ENABLED' && r.adGroupCriterion.keyword.matchType === 'EXACT');
  const selection = selectKeywords(manifest.products, external.map(r=>r.adGroupCriterion.keyword.text));
  const matchedProducts = new Set([...selection.values()].filter(p=>!p.choice).map(p => p.url)).size;
  if (matchedProducts < 0.95 * manifest.feedCount) throw new Error('Fewer than 95% of the selected offers have distinct suitable queries.');
  const representatives = new Map([...selection.values()].map(p => [groupName(p),p]));
  const groupResources = new Map(groups.map(r=>[r.adGroup.name,r.adGroup.resourceName]));
  const ads = managed(await loadAds());
  const route = keywordRoute(selection, owned, ads);
  const setup = [];
  let temporaryId = -1;
  for (const [name, product] of representatives) {
    if (!groupResources.has(name)) {
      const resourceName = customer + '/adGroups/' + temporaryId--;
      groupResources.set(name,resourceName);
      setup.push({adGroupOperation:{create:{resourceName,name,campaign,type:'SEARCH_STANDARD',status:'ENABLED'}}});
    }
    const groupAds = ads.filter(r=>r.adGroup.name === name);
    if (!groupAds.length) setup.push({adGroupAdOperation:{create:searchAd(product,groupResources.get(name))}});
    else if (!groupAds.some(r=>r.adGroupAd.status === 'ENABLED' && r.adGroupAd.ad.type === 'RESPONSIVE_SEARCH_AD')) {
      throw new Error('A catalog text ad was manually paused. Preserving that choice.');
    }
  }
  const key = (name,term) => name + '\n' + term;
  const planned = new Map([...selection].map(([term,p])=>[key(route(term,p),term),p.url]));
  const operations = [...setup];
  for (const row of owned) {
    const c = row.adGroupCriterion;
    if (c.keyword.matchType !== 'EXACT') throw new Error('Unexpected non-exact keyword in a managed group.');
    const k = key(row.adGroup.name,c.keyword.text);
    const target = planned.get(k);
    if (c.status !== 'ENABLED') throw new Error('A catalog keyword was manually paused. Preserving that choice.');
    if (!target) {
      // Retire only feed-owned keywords whose product/term is no longer in scope.
      operations.push({adGroupCriterionOperation:{remove:c.resourceName}});
    } else {
      if (c.finalUrls?.length !== 1 || c.finalUrls[0] !== target) {
        operations.push({adGroupCriterionOperation:{update:{resourceName:c.resourceName,finalUrls:[target]},updateMask:'final_urls'}});
      }
      planned.delete(k);
    }
  }
  for (const [term,p] of selection) {
    const name = route(term,p);
    if (planned.has(key(name,term))) operations.push({adGroupCriterionOperation:{create:{
      adGroup:groupResources.get(name),status:'ENABLED',keyword:{text:term,matchType:'EXACT'},finalUrls:[p.url],
    }}});
  }
  console.log(JSON.stringify({feed:manifest.feedCount,matchedProducts,plannedExactKeywords:selection.size,managedGroups:representatives.size,
    mutations:operations.length,existingActiveExactWords:external.length,budgetMicros:budget,bidding}));
  if (operations.length > 2600) throw new Error('Operation size exceeds the configured Explorer allowance.');
  // Check all representative ad text and group references and one keyword per group first.
  // The actual transaction validates every operation and either commits them all or rolls back.
  const seenGroups = new Set();
  const sample = operations.filter(op => {
    const create = op.adGroupCriterionOperation?.create;
    if (!create) return !op.adGroupCriterionOperation || operations.length < 100;
    if (seenGroups.has(create.adGroup)) return false;
    seenGroups.add(create.adGroup);
    return true;
  });
  // Validate both sides of a route change together when the daily operation allowance permits.
  await mutate(operations.length <= 550 ? operations : sample,true);
  if (mode === 'search-activate') {
    await mutate(operations,false);
    const liveGroups = managed(await loadGroups()).filter(r=>r.adGroup.status==='ENABLED');
    const liveAds = managed(await loadAds()).filter(r=>r.adGroupAd.status==='ENABLED' && r.adGroupAd.ad.type==='RESPONSIVE_SEARCH_AD');
    const liveWords = managed(await loadKeywords()).filter(r=>r.adGroupCriterion.status==='ENABLED');
    const enabled = new Set(liveGroups.map(r=>r.adGroup.name));
    const withAd = new Set(liveAds.map(r=>r.adGroup.name));
    const actual = new Map(liveWords.map(r=>[key(r.adGroup.name,r.adGroupCriterion.keyword.text),r.adGroupCriterion.finalUrls?.[0]]));
    for (const [term,p] of selection) {
      const name = route(term,p);
      if (!enabled.has(name) || !withAd.has(name) || actual.get(key(name,term)) !== p.url) throw new Error('Catalog product readback mismatch.');
    }
    if (actual.size !== selection.size) throw new Error('Unexpected additional catalog keywords.');
    const priorityReadback = [];
    for (const [name, product] of representatives) {
      const offer = bestseller(product);
      if (!offer) continue;
      const rows = liveAds.filter(r => r.adGroup.name === name);
      const ad = rows[0]?.adGroupAd;
      const expected = searchAd(product, groupResources.get(name)).ad;
      if (rows.length !== 1 || !sameProductAd(ad.ad, expected)) {
        throw new Error('Product-specific Search ad readback mismatch for ' + product.id);
      }
      const assigned = [...selection].filter(([,p])=>p.id === product.id);
      const direct = assigned.filter(([term,p])=>route(term,p) === name).length;
      priorityReadback.push({id:product.id,code:offer.code,direct,retained:assigned.length-direct,approval:ad.policySummary?.approvalStatus || 'UNKNOWN',
        primaryStatus:ad.primaryStatus || 'UNKNOWN'});
    }
    const approvals = {};
    for (const r of liveAds) {
      const status = r.adGroupAd.policySummary?.approvalStatus || 'UNKNOWN';
      approvals[status] = (approvals[status] || 0) + 1;
    }
    console.log(JSON.stringify({verifiedProductUrls:new Set([...actual.values()].filter(u=>u.startsWith("https://www.tonerymaxim.sk/produkt/"))).size,enabledCatalogAds:liveAds.length,approvals,priorityReadback}));
  }
}
