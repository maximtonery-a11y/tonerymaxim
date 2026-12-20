import {sharedExactExclusions} from './shopping-label-shared-exclusions.mjs';

// One atomic, explicitly dispatched migration. There is deliberately no resume operation.
const customer = 'customers/6100997864';
const source = customer + '/campaigns/24552695450';
const sourceGroup = customer + '/adGroups/203891792393';
const budget = customer + '/campaignBudgets/16121417941';
const name = 'TM SK | Atramentové sady s platenou dopravou';
const cap = '300000';
const insist = (ok, reason) => { if (!ok) throw Error(reason); };
const days = ['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY'];
const stable = a => a.map(x => JSON.stringify(x)).sort().join('\n');

// A label path ends in a positive or excluded unit. Empty value = everything else.
export function paths(ink) {
  return [
    ['2:ads-set','1:ink','4:paid-shipping',ink],
    ['2:ads-set','1:ink','4:',!ink],
    ['2:ads-set','1:',!ink],
    ['2:ads-premium',!ink], ['2:ads-standard',!ink], ['2:',false],
  ];
}
export function checkTree(rows, ink) {
  const found = new Map(rows.map(r => [r.resourceName,r]));
  const keys = new Set();
  const leaves = [];
  for (const row of rows) {
    const path = [];
    let item = row;
    while (item.listingGroup.parentAdGroupCriterion) {
      const d = item.listingGroup.caseValue?.productCustomAttribute;
      insist(d && path.length < 3, 'Unexpected dimension or cycle');
      path.unshift(d.index.slice(5) + ':' + (d.value || ''));
      item = found.get(item.listingGroup.parentAdGroupCriterion);
      insist(item?.listingGroup.type === 'SUBDIVISION', 'Invalid parent');
    }
    const key = JSON.stringify(path);
    insist(!keys.has(key), 'Duplicate node');
    keys.add(key);
    if (row.listingGroup.type === 'UNIT') {
      insist(row.status === 'ENABLED', 'Unexpected unit status');
      leaves.push([...path,!row.negative]);
    } else insist(row.listingGroup.type === 'SUBDIVISION' && !row.negative, 'Invalid subdivision');
  }
  insist(rows.length === 9 && stable(leaves) === stable(paths(ink)), 'Wrong Shopping allocation');
}

export function treeOperations(group, ink, next) {
  const nodes = new Map();
  const ops = [];
  for (const path of paths(ink)) {
    let parent;
    for (let i=0; i<path.length; i++) {
      const key = JSON.stringify(path.slice(0,i));
      if (!nodes.has(key)) {
        const unit = i === path.length-1;
        const resourceName = customer + '/adGroupCriteria/' + group.split('/').at(-1) + '~' + next();
        const listingGroup = {type: unit ? 'UNIT' : 'SUBDIVISION'};
        if (parent) {
          const [index,value] = path[i-1].split(':');
          listingGroup.parentAdGroupCriterion = parent;
          listingGroup.caseValue = {productCustomAttribute:{index:'INDEX'+index,...(value && {value})}};
        }
        const create = {adGroup:group,resourceName,status:'ENABLED',negative:unit && !path.at(-1),listingGroup};
        if (unit && !create.negative) create.cpcBidMicros = cap;
        ops.push({adGroupCriterionOperation:{create}});
        nodes.set(key,resourceName);
      }
      parent = nodes.get(key);
    }
  }
  return ops;
}

export function allocation(products, expected) {
  let ink = 0;
  const seen = new Set();
  for (const {shoppingProduct:p} of products) {
    insist(!seen.has(p.itemId) && Object.hasOwn(expected,p.itemId) && expected[p.itemId] === p.customAttribute2
      && ['ink','toner'].includes(p.customAttribute1) && ['paid-shipping','free-shipping'].includes(p.customAttribute4),
      'Unmatched Shopping attributes');
    seen.add(p.itemId);
    if (p.customAttribute2==='ads-set' && p.customAttribute1==='ink' && p.customAttribute4==='paid-shipping') ink++;
  }
  insist(seen.size===Object.keys(expected).length && ink>0 && ink<seen.size, 'Incomplete paid feed');
  return {main:seen.size-ink,ink};
}

export async function settings(search) {
  const rows = await search(customer, `SELECT campaign.name, campaign.resource_name, campaign.status, campaign.advertising_channel_type,
    campaign.bidding_strategy_type, campaign.target_spend.cpc_bid_ceiling_micros, campaign.shopping_setting.feed_label,
    campaign.shopping_setting.merchant_id, campaign.shopping_setting.campaign_priority, campaign.network_settings.target_search_network,
    campaign.network_settings.target_content_network, campaign.geo_target_type_setting.positive_geo_target_type,
    campaign.contains_eu_political_advertising, campaign_budget.resource_name, campaign_budget.amount_micros,
    campaign_budget.reference_count FROM campaign WHERE campaign.status != 'REMOVED'
    AND campaign.advertising_channel_type = 'SHOPPING'`);
  const relevant = rows.filter(r => r.campaign.resourceName===source || r.campaign.name===name);
  insist(relevant.length <= 2 && relevant.some(r => r.campaign.resourceName===source), 'Unexpected Shopping account');
  return relevant.sort((a,b) => Number(b.campaign.resourceName===source)-Number(a.campaign.resourceName===source));
}

export function verifySettings(rows, paused, expectedCeilings = [cap, cap]) {
  for (const [i,{campaign:c,campaignBudget:b}] of rows.entries()) {
    insist((!paused || c.status==='PAUSED') && c.biddingStrategyType==='TARGET_SPEND' &&
      c.targetSpend?.cpcBidCeilingMicros===expectedCeilings[i] && c.shoppingSetting?.feedLabel==='SK' &&
      String(c.shoppingSetting.merchantId)==='9068319' && !Number(c.shoppingSetting.campaignPriority || 0) &&
      !c.networkSettings?.targetSearchNetwork && !c.networkSettings?.targetContentNetwork &&
      c.geoTargetTypeSetting?.positiveGeoTargetType==='PRESENCE' &&
      c.containsEuPoliticalAdvertising==='DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING' &&
      Number(b.referenceCount)===1 && (i || b.resourceName===budget) &&
      Number(b.amountMicros)===(i ? 2 : rows.length===1 ? 10 : 8)*1e6, 'Unexpected campaign, status, budget or CPC');
  }
}

export async function safeguards(search, campaign, group) {
  const targeting = await search(customer, `SELECT campaign_criterion.type, campaign_criterion.negative,
    campaign_criterion.device.type, campaign_criterion.bid_modifier, campaign_criterion.location.geo_target_constant, campaign_criterion.ad_schedule.day_of_week,
    campaign_criterion.ad_schedule.start_hour, campaign_criterion.ad_schedule.end_hour,
    campaign_criterion.ad_schedule.start_minute, campaign_criterion.ad_schedule.end_minute
    FROM campaign_criterion WHERE campaign.resource_name = '${campaign}' AND campaign_criterion.status = 'ENABLED'`);
  const schedule = [];
  let locations = 0;
  for (const {campaignCriterion:c} of targeting) {
    insist(!c.negative,'Unexpected campaign exclusion');
    // Google adds device criteria by default. Preserve real adjustments by refusing the migration.
    if (c.type==='DEVICE' && ['DESKTOP','MOBILE','TABLET'].includes(c.device?.type) &&
        (c.bidModifier == null || c.bidModifier===1)) continue;
    if (c.type==='LOCATION' && c.location.geoTargetConstant==='geoTargetConstants/2703') locations++;
    else if (c.type==='AD_SCHEDULE' && c.adSchedule.startHour===1 && c.adSchedule.endHour===24 &&
      c.adSchedule.startMinute==='ZERO' && c.adSchedule.endMinute==='ZERO') schedule.push(c.adSchedule.dayOfWeek);
    else throw Error('Unexpected targeting: '+c.type);
  }
  insist(locations===1 && stable(schedule)===stable(days),'Unexpected geo or hours');
  const exclusions = await search(customer, `SELECT ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type
    FROM ad_group_criterion WHERE ad_group.resource_name = '${group}' AND ad_group_criterion.type='KEYWORD'
    AND ad_group_criterion.negative = TRUE AND ad_group_criterion.status='ENABLED'`);
  return exclusions.map(({adGroupCriterion:{keyword:k}})=>({text:k.text,matchType:k.matchType}))
    .sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

export function buildSplit(root, negatives) {
  const campaign = customer+'/campaigns/-2', group=customer+'/adGroups/-3', newBudget=customer+'/campaignBudgets/-1';
  let id=-4;
  const next=()=>id--;
  const targets = [{location:{geoTargetConstant:'geoTargetConstants/2703'}},...days.map(dayOfWeek=>({
    adSchedule:{dayOfWeek,startHour:1,endHour:24,startMinute:'ZERO',endMinute:'ZERO'}}))];
  return [
    {campaignBudgetOperation:{update:{resourceName:budget,amountMicros:'8000000'},updateMask:'amount_micros'}},
    {campaignBudgetOperation:{create:{resourceName:newBudget,name,amountMicros:'2000000',explicitlyShared:false,deliveryMethod:'STANDARD'}}},
    {campaignOperation:{create:{resourceName:campaign,name,campaignBudget:newBudget,status:'PAUSED',
      advertisingChannelType:'SHOPPING',shoppingSetting:{merchantId:'9068319',feedLabel:'SK',campaignPriority:0},
      targetSpend:{cpcBidCeilingMicros:cap},geoTargetTypeSetting:{positiveGeoTargetType:'PRESENCE'},
      networkSettings:{targetGoogleSearch:true,targetSearchNetwork:false,targetContentNetwork:false},
      containsEuPoliticalAdvertising:'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING'}}},
    ...targets.map(target=>({campaignCriterionOperation:{create:{campaign,...target}}})),
    {adGroupOperation:{create:{resourceName:group,name,campaign,type:'SHOPPING_PRODUCT_ADS',status:'ENABLED',cpcBidMicros:cap}}},
    {adGroupAdOperation:{create:{adGroup:group,status:'ENABLED',ad:{shoppingProductAd:{}}}}},
    ...negatives.map(keyword=>({adGroupCriterionOperation:{create:{adGroup:group,status:'ENABLED',negative:true,keyword}}})),
    ...treeOperations(group,true,next),
    {adGroupCriterionOperation:{remove:root}},
    ...treeOperations(sourceGroup,false,next),
  ];
}

export async function splitShopping({search,request,mode,expected,products,before,treeQuery,planFor}) {
  const migrate = mode==='split-paused';
  const rows = await settings(search);
  verifySettings(rows,migrate);
  const counts = allocation(products, expected);
  const readTree = async group => (await search(customer,treeQuery.replace(sourceGroup,group))).map(r=>r.adGroupCriterion);
  async function verify(current, migratedExclusions) {
    insist(current.length===2, 'Second campaign missing');
    verifySettings(current,migrate);
    const second = current[1].campaign;
    const groups = await search(customer,`SELECT ad_group.resource_name, ad_group.status FROM ad_group
      WHERE campaign.resource_name='${second.resourceName}' AND ad_group.status!='REMOVED'`);
    insist(groups.length===1 && groups[0].adGroup.status==='ENABLED','Unexpected ink groups');
    const inkGroup = groups[0].adGroup.resourceName;
    const ads = await search(customer,`SELECT ad_group_ad.status FROM ad_group_ad WHERE ad_group.resource_name='${inkGroup}'
      AND ad_group_ad.ad.type='SHOPPING_PRODUCT_AD' AND ad_group_ad.status='ENABLED'`);
    insist(ads.length===1, 'Missing Shopping ad');
    checkTree(await readTree(sourceGroup),false);
    checkTree(await readTree(inkGroup),true);
    const original = await safeguards(search,source,sourceGroup);
    const copied = await safeguards(search,second.resourceName,inkGroup);
    for (const [label, exclusions] of [['main', original], ['ink', copied]]) {
      const exact = new Set(exclusions.filter(k=>k.matchType==='EXACT').map(k=>k.text));
      const missing = sharedExactExclusions.filter(term=>!exact.has(term)).length;
      insist(!missing, `Missing ${missing} shared exact exclusions in ${label} Shopping`);
      if (migratedExclusions) {
        insist(stable(exclusions)===stable(migratedExclusions), `Shopping split exclusion copy mismatch in ${label}`);
      }
    }
    console.log(JSON.stringify({verified:true, ...counts, budgets:[8,2], statuses:current.map(r=>r.campaign.status),
      inkCampaign:second.resourceName.split('/').at(-1),inkGroup:inkGroup.split('/').at(-1),
      mainExclusions:original.length,exclusions:copied.length,sharedExclusions:sharedExactExclusions.length}));
  }
  if (rows.length===2) return verify(rows);
  insist(migrate && counts.main===2042 && counts.ink===61,'Unexpected starting allocation');
  insist(!planFor(before).length && !before.some(r=>r.listingGroup.caseValue?.productItemId?.value),
    'Review original exclusions before splitting');
  const root=before.find(r=>!r.listingGroup.parentAdGroupCriterion);
  const negatives=await safeguards(search,source,sourceGroup);
  insist(sharedExactExclusions.every(term=>negatives.some(k=>k.matchType==='EXACT'&&k.text===term)),
    'Missing shared exact exclusions before splitting');
  const data = {partialFailure:false,mutateOperations:buildSplit(root.resourceName,negatives)};
  const endpoint=customer+'/googleAds:mutate';
  await request(endpoint,{...data,validateOnly:true});
  insist(stable(rows)===stable(await settings(search)) && stable(before)===stable(await readTree(sourceGroup))
    && stable(negatives)===stable(await safeguards(search,source,sourceGroup)), 'Shopping changed during validation');
  await request(endpoint,data);
  console.log('Committed atomic paused split. Verifying both campaigns.');
  await verify(await settings(search),negatives);
}
