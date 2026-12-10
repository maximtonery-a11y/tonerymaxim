import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const labels = ['ads-set', 'ads-premium', 'ads-standard'];
const expectedGroup = 'ac0f48fc4c5ac81c0b8ca0f5abf6d89d69bdd767d2241010cc479ce45ee5726a';
// Private backup from the pre-change read. Compare status, offer IDs, individual bids and criterion IDs.
const previousTree = '6f79ef45f86f961bbd7fb6e4ba0362445dcf67d4796fe06bdfd6bdc7f36f3e82';
const hash = (value) => createHash('sha256').update(value).digest('hex');

export function treePlan(criteria, group) {
  const root = criteria.find(c => !c.listingGroup.parentAdGroupCriterion);
  if (!root || root.listingGroup.type !== 'SUBDIVISION') throw Error('Unexpected Shopping root.');
  const children = criteria.filter(c => c !== root);
  if (!children.every(c => c.listingGroup.parentAdGroupCriterion === root.resourceName && c.listingGroup.type === 'UNIT')) {
    throw Error('Unexpected Shopping tree depth.');
  }

  const dimensions = children.map(c => c.listingGroup.caseValue?.productCustomAttribute);
  if (root.status === 'ENABLED' && children.length === labels.length + 1 &&
      children.every((c, i) => c.status === 'ENABLED' && dimensions[i]?.index === 'INDEX2') &&
      labels.every(label => children.some((c, i) => !c.negative && dimensions[i].value === label)) &&
      children.some((c, i) => c.negative && !dimensions[i].value)) return [];

  const snapshot = criteria.map(c => [c.criterionId, c.listingGroup.type,
    c.listingGroup.caseValue?.productItemId?.value || '', Boolean(c.negative), c.status,
    c.listingGroup.type === 'UNIT' && !c.negative ? String(c.cpcBidMicros ?? '') : '']);
  snapshot.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  if (hash(JSON.stringify(snapshot)) !== previousTree) {
    throw Error('Existing Shopping tree differs from the backed-up selection.');
  }
  const temporary = root.resourceName.replace(/~\d+$/, '~-1');
  if (temporary === root.resourceName) throw Error('Unexpected criterion resource name.');
  // Removing the root removes its descendants. Recreate the complete partition in the same request.
  const operations = [{ remove: root.resourceName }, { create: {
    resourceName: temporary, adGroup: group, status: 'ENABLED', listingGroup: { type: 'SUBDIVISION' },
  } }];
  for (const value of [...labels, undefined]) {
    operations.push({ create: {
      adGroup: group, status: 'ENABLED', negative: value === undefined,
      listingGroup: {
        type: 'UNIT', parentAdGroupCriterion: temporary,
        caseValue: { productCustomAttribute: { index: 'INDEX2', value } },
      },
    } });
  }
  return operations;
}

export function sameSelection(expected, products) {
  const actual = new Map();
  for (const { shoppingProduct: p } of products) {
    if (p.languageCode !== 'sk' || p.channel !== 'ONLINE') return false;
    if (actual.has(p.itemId)) throw Error('Ambiguous Shopping offer ID.');
    actual.set(p.itemId, p.customAttribute2);
  }
  const entries = Object.entries(expected);
  return entries.length > 0 && entries.length === actual.size &&
    entries.every(([id, label]) => actual.get(id) === label);
}

export async function activateLabels({ customer, campaign, search, request, mode, selectionFile }) {
  const groups = await search(customer, `SELECT ad_group.resource_name, ad_group.status, campaign.status,
    campaign.bidding_strategy_type, campaign.shopping_setting.feed_label, campaign.shopping_setting.merchant_id
    FROM ad_group WHERE campaign.resource_name = '${campaign}' AND ad_group.status != 'REMOVED'`);
  const settings = groups[0]?.campaign;
  const group = groups[0]?.adGroup;
  if (groups.length !== 1 || hash(group?.resourceName || '') !== expectedGroup ||
      group.status !== 'ENABLED' || settings.status !== 'ENABLED' ||
      settings.biddingStrategyType !== 'TARGET_SPEND' || settings.shoppingSetting?.feedLabel !== 'SK') {
    throw Error('Unexpected campaign, ad group, feed or bid strategy.');
  }
  const scopes = await search(customer, `SELECT campaign_criterion.resource_name FROM campaign_criterion
    WHERE campaign.resource_name = '${campaign}' AND campaign_criterion.type = 'LISTING_SCOPE'
    AND campaign_criterion.status != 'REMOVED'`);
  if (scopes.length) throw Error('Unexpected campaign inventory filter.');
  const treeQuery = `SELECT ad_group_criterion.resource_name, ad_group_criterion.criterion_id,
    ad_group_criterion.negative, ad_group_criterion.status, ad_group_criterion.cpc_bid_micros,
    ad_group_criterion.listing_group.type, ad_group_criterion.listing_group.parent_ad_group_criterion,
    ad_group_criterion.listing_group.case_value.product_item_id.value,
    ad_group_criterion.listing_group.case_value.product_custom_attribute.index,
    ad_group_criterion.listing_group.case_value.product_custom_attribute.value
    FROM ad_group_criterion WHERE ad_group.resource_name = '${group.resourceName}'
    AND ad_group_criterion.type = 'LISTING_GROUP' AND ad_group_criterion.status != 'REMOVED'`;
  const readPlan = async () => treePlan((await search(customer, treeQuery)).map(r => r.adGroupCriterion), group.resourceName);
  const plan = await readPlan();
  if (!plan.length) {
    console.log('The three approved Shopping label groups are active.');
    return;
  }
  const merchant = settings.shoppingSetting.merchantId;
  if (hash(String(merchant)) !== '8a340aee90785d4ce9c8c20d56c6fe4fc572d2f344bbe1f1be49fed5dcc39d3e') throw Error('Missing Merchant Center account.');
  const products = await search(customer, `SELECT shopping_product.item_id, shopping_product.custom_attribute2, shopping_product.language_code, shopping_product.channel
    FROM shopping_product WHERE shopping_product.merchant_center_id = ${merchant} AND shopping_product.feed_label = 'SK'
    AND shopping_product.custom_attribute2 IN ('ads-set','ads-premium','ads-standard')`);
  const expected = JSON.parse(await readFile(selectionFile, 'utf8'));
  const endpoint = customer + '/adGroupCriteria:mutate';
  const data = { operations: plan, partialFailure: false };
  await request(endpoint, { ...data, validateOnly: true });
  if (!sameSelection(expected, products)) {
    console.log('Validated the proposed rule. Waiting for Google to process the current product feed.');
    return;
  }
  if (mode === 'preview') {
    console.log('Preview successful: Google matches the feed and accepted the rule.');
    return;
  }
  if (mode !== 'activate') throw Error('Unknown activation mode.');
  if (JSON.stringify(await readPlan()) !== JSON.stringify(plan)) throw Error('Shopping tree changed during validation.');
  await request(endpoint, data);
  if ((await readPlan()).length) throw Error('Google did not confirm the requested label groups.');
  console.log('Activated and verified the three approved Shopping label groups.');
}
