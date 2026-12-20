import {pathToFileURL} from 'node:url';
import {pilotFamilies} from './shopping-oem-pilot.mjs';

const account = 'customers/6100997864';
const channels = new Map([['24546801525', 'SEARCH'], ['24552695450', 'SHOPPING']]);
const campaignIds = [...channels.keys()].join(', ');
const shoppingGroup = account + '/adGroups/203891792393';
const normalize = text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/gu, ' ').trim();
// Match the entire query. A model, brand, supply, error or support word makes it ineligible.
const printerWords = new Set([
  'aka', 'aku', 'je', 'najlepsia', 'najlepsiu', 'najlacnejsia', 'najlacnejsiu',
  'tlaciaren', 'laserova', 'laserovu', 'atramentova', 'atramentovu',
  'farebna', 'farebnu', 'multifunkcna', 'multifunkcnu', 'ciernobiela', 'ciernobielu',
  'kupa', 'kupit', 'vybrat', 'na', 'doma', 'domov', 'do', 'domacnosti', 'kancelarie',
  's', 'so', 'a', 'skenerom', 'kopirkou',
]);
function hardwareOnly(term) {
  const words = term.split(' ');
  return words.includes('tlaciaren') && words.every(word => printerWords.has(word))
    && /(?:^| )(?:kupit|vybrat|najlepsia|najlepsiu|najlacnejsia|najlacnejsiu|na doma|na domov|do domacnosti|do kancelarie|s kopirkou|so skenerom)(?: |$)/.test(term);
}

export async function reviewDemand(search, request) {
  const day = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Europe/Bratislava'}).format(new Date());
  const previous = new Date(Date.parse(day + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);
  const termsQuery = period => `SELECT campaign.id, campaign.advertising_channel_type,
    ad_group.resource_name, ad_group.name, search_term_view.search_term, metrics.impressions, metrics.conversions
    FROM search_term_view WHERE campaign.id IN (${campaignIds})
    AND campaign.status = 'ENABLED' AND ad_group.status = 'ENABLED'
    AND segments.date ${period} AND metrics.impressions > 0`;
  const recent = await search(account, termsQuery(`BETWEEN '${previous}' AND '${day}'`));
  const candidates = new Map(), converted = new Set();
  for (const row of recent) {
    const group = row.adGroup?.resourceName;
    const channel = channels.get(String(row.campaign?.id));
    const term = row.searchTermView?.searchTerm;
    if (!channel || row.campaign?.advertisingChannelType !== channel || !term ||
        !/^customers\/6100997864\/adGroups\/\d+$/.test(group) ||
        (channel === 'SHOPPING' && group !== shoppingGroup && !pilotFamilies.some(f=>f.name===row.adGroup?.name))) continue;
    const norm = normalize(term);
    if (!hardwareOnly(norm)) continue;
    if (Number(row.metrics?.conversions) > 0) converted.add(norm);
    candidates.set(group + '\n' + term.toLowerCase(), {group, term, norm});
  }
  if (!candidates.size) return {reportedRowsLastTwoDays: recent.length, verifiedNewExclusions: 0};
  for (const row of await search(account, termsQuery('DURING LAST_30_DAYS') + ' AND metrics.conversions > 0')) {
    if (row.searchTermView?.searchTerm) converted.add(normalize(row.searchTermView.searchTerm));
  }
  const criteriaQuery = `SELECT campaign.id, ad_group.resource_name, ad_group_criterion.resource_name, ad_group_criterion.negative,
    ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type, ad_group_criterion.status
    FROM ad_group_criterion WHERE campaign.id IN (${campaignIds}) AND ad_group_criterion.type = 'KEYWORD'
    AND ad_group_criterion.keyword.match_type = 'EXACT' AND ad_group_criterion.status IN ('ENABLED','PAUSED','REMOVED')`;
  const criteria = await search(account, criteriaQuery);
  const known = new Set(), positive = new Set();
  for (const row of criteria) {
    const c = row.adGroupCriterion;
    if (!c?.keyword?.text) continue;
    if (c.negative) known.add(row.adGroup.resourceName + '\n' + c.keyword.text.toLowerCase());
    else if (c.status !== 'REMOVED') positive.add(normalize(c.keyword.text));
  }
  const changes = [...candidates.values()].filter(({group, term, norm}) =>
    !known.has(group + '\n' + term.toLowerCase()) && !positive.has(norm) && !converted.has(norm));
  const applied = [];
  if (changes.length) {
    const data = {operations: changes.map(({group, term}) => ({create: {adGroup: group,
      status: 'ENABLED', negative: true, keyword: {text: term, matchType: 'EXACT'}}})), partialFailure: false};
    const endpoint = account + '/adGroupCriteria:mutate';
    await request(endpoint, {...data, validateOnly: true});
    await request(endpoint, data);
    const enabled = new Map((await search(account, criteriaQuery))
      .filter(r => r.adGroupCriterion.negative && r.adGroupCriterion.status === 'ENABLED')
      .map(r => [r.adGroup.resourceName + '\n' + r.adGroupCriterion.keyword.text.toLowerCase(), r.adGroupCriterion.resourceName]));
    if (changes.some(({group, term}) => !enabled.has(group + '\n' + term.toLowerCase()))) {
      throw new Error('Google Ads did not confirm all new exact exclusions.');
    }
    for (const {group, term} of changes) applied.push({term, resource:enabled.get(group + '\n' + term.toLowerCase())});
  }
  return {reportedRowsLastTwoDays: recent.length, verifiedNewExclusions: changes.length, applied};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {search, request} = await import('./ads-request.mjs');
  console.log(JSON.stringify(await reviewDemand(search, request)));
}
