import { splitShopping } from './shopping-split.mjs';
import { activateOemPilot } from './shopping-oem-pilot.mjs';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const labels = ['ads-set', 'ads-premium', 'ads-standard'];
const expectedGroup = 'ac0f48fc4c5ac81c0b8ca0f5abf6d89d69bdd767d2241010cc479ce45ee5726a';
// Private backup from the pre-change read. Compare status, offer IDs, individual bids and criterion IDs.
const previousTree = '6f79ef45f86f961bbd7fb6e4ba0362445dcf67d4796fe06bdfd6bdc7f36f3e82';
const hash = (value) => createHash('sha256').update(value).digest('hex');
const isStructuralSubdivision = criterion => criterion.listingGroup.type === 'SUBDIVISION' &&
  !criterion.negative && ['ENABLED', 'PAUSED'].includes(criterion.status);

function isPreviousSelection(criteria) {
  const snapshot = criteria.map(c => [c.criterionId, c.listingGroup.type,
    c.listingGroup.caseValue?.productItemId?.value || '', Boolean(c.negative), c.status,
    c.listingGroup.type === 'UNIT' && !c.negative ? String(c.cpcBidMicros ?? '') : '']);
  snapshot.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  return hash(JSON.stringify(snapshot)) === previousTree;
}

// Only exclude reported offers outside the feed. A missing offer can join as soon as Google imports it.
export function feedSelection(expected, products) {
  const excluded = new Map(labels.map(label => [label, new Set()]));
  const seen = new Set();
  let matched = 0;
  for (const { shoppingProduct: p } of products) {
    if (p.languageCode !== 'sk' || p.channel !== 'ONLINE' || seen.has(p.itemId) || !excluded.has(p.customAttribute2)) {
      throw Error('Ambiguous Shopping offer or market.');
    }
    seen.add(p.itemId);
    if (Object.hasOwn(expected, p.itemId) && expected[p.itemId] === p.customAttribute2) matched++;
    else excluded.get(p.customAttribute2).add(p.itemId);
  }
  if (!matched) throw Error('Google has not reported any approved feed offers yet.');
  return excluded;
}

export function treePlan(criteria, group, excluded, expected) {
  criteria = [...criteria].sort((a, b) => a.resourceName.localeCompare(b.resourceName));
  const roots = criteria.filter(c => !c.listingGroup.parentAdGroupCriterion);
  if (roots.length !== 1 || roots[0].listingGroup.type !== 'SUBDIVISION') throw Error('Unexpected Shopping root.');
  const root = roots[0];
  const operations = [];
  let temporaryId = -1;
  function create(parent, dimension, type, negative = false) {
    const node = { adGroup: group, status: 'ENABLED', negative, listingGroup: { type },
      resourceName: root.resourceName.replace(/~\d+$/, '~' + temporaryId--) };
    if (parent) Object.assign(node.listingGroup, { parentAdGroupCriterion: parent, caseValue: dimension });
    operations.push({ create: node });
    return node.resourceName;
  }
  const byLabel = value => ({ productCustomAttribute: { index: 'INDEX2', ...(value && { value }) } });
  const byItem = value => ({ productItemId: value ? { value } : {} });
  function addLabel(parent, label, blocked) {
    if (!blocked.size) {
      create(parent, byLabel(label), 'UNIT');
      return;
    }
    const branch = create(parent, byLabel(label), 'SUBDIVISION');
    for (const id of [...blocked].sort()) create(branch, byItem(id), 'UNIT', true);
    create(branch, byItem(), 'UNIT');
  }

  if (isPreviousSelection(criteria)) {
    if (criteria.some(c => c !== root && c.listingGroup.parentAdGroupCriterion !== root.resourceName)) {
      throw Error('Unexpected backup tree structure.');
    }
    operations.push({ remove: root.resourceName });
    const newRoot = create(null, null, 'SUBDIVISION');
    for (const label of labels) addLabel(newRoot, label, excluded.get(label));
    create(newRoot, byLabel(), 'UNIT', true);
    return operations;
  }

  // Reconcile only the known label tree. Keep unrelated criteria and existing bids under human control.
  const childrenOf = node => criteria.filter(c => c.listingGroup.parentAdGroupCriterion === node.resourceName);
  const branches = childrenOf(root);
  const visited = new Set([root]);
  // Google can return PAUSED for a structural subdivision while its serving units remain enabled.
  if (!isStructuralSubdivision(root) || branches.length !== labels.length + 1) throw Error('Unrecognized Shopping tree.');
  const foundLabels = new Set();
  for (const branch of branches) {
    const dim = branch.listingGroup.caseValue?.productCustomAttribute;
    const label = dim?.value || '';
    if (dim?.index !== 'INDEX2' || foundLabels.has(label) ||
        (branch.status !== 'ENABLED' && !isStructuralSubdivision(branch))) throw Error('Unexpected label group.');
    foundLabels.add(label);
    visited.add(branch);
    if (!label) {
      if (!branch.negative || branch.listingGroup.type !== 'UNIT') throw Error('The remaining labels must be excluded.');
      continue;
    }
    if (!labels.includes(label) || branch.negative) throw Error('Unexpected paid label.');
    const blocked = new Set(excluded.get(label));
    if (branch.listingGroup.type === 'UNIT') {
      if (blocked.size) {
        operations.push({ remove: branch.resourceName });
        addLabel(root.resourceName, label, blocked);
      }
      continue;
    }
    if (branch.listingGroup.type !== 'SUBDIVISION') throw Error('Unexpected label branch type.');
    const leaves = childrenOf(branch);
    let remaining = 0;
    const ids = new Set();
    for (const leaf of leaves) {
      visited.add(leaf);
      const item = leaf.listingGroup.caseValue?.productItemId;
      if (!item || leaf.status !== 'ENABLED' || leaf.listingGroup.type !== 'UNIT') throw Error('Unexpected offer group.');
      if (!item.value) {
        if (leaf.negative) throw Error('The remaining offers must be enabled.');
        remaining++;
      } else {
        if (!leaf.negative || ids.has(item.value)) throw Error('Unexpected individual offer group.');
        ids.add(item.value);
        if (expected[item.value] === label) operations.push({ remove: leaf.resourceName });
        blocked.delete(item.value);
      }
    }
    if (remaining !== 1) throw Error('Missing or duplicated remaining-offers group.');
    for (const id of [...blocked].sort()) create(branch.resourceName, byItem(id), 'UNIT', true);
  }
  if (visited.size !== criteria.length) throw Error('Unrecognized criteria below label groups.');
  return operations;
}

// Only aggregate catalog data leaves the job. The two campaign reports use
// campaign-scoped eligibility, independent of the account-wide feed check.
export function shoppingSummary(expected, products) {
  const ids = new Set();
  const summary = {
    fromXml: Object.keys(expected).length, fromAds: products.length,
    onlyInAds: 0, changedLabel2: 0, invalidLabel1: 0, invalidLabel4: 0,
  };
  for (const { shoppingProduct: product } of products) {
    ids.add(product.itemId);
    if (!Object.hasOwn(expected, product.itemId)) summary.onlyInAds++;
    else if (expected[product.itemId] !== product.customAttribute2) summary.changedLabel2++;
    if (!['ink', 'toner'].includes(product.customAttribute1)) summary.invalidLabel1++;
    if (!['paid-shipping', 'free-shipping'].includes(product.customAttribute4)) summary.invalidLabel4++;
  }
  summary.onlyInXml = Object.keys(expected).filter(id => !ids.has(id)).length;
  summary.catalogDigest = hash([...ids].sort().join('\n'));
  return summary;
}

async function reportEligibility(customer, campaign, search, segment) {
  const rows = await search(customer, `SELECT shopping_product.item_id, shopping_product.status
    FROM shopping_product WHERE shopping_product.campaign = '${campaign}'
    AND shopping_product.feed_label = 'SK' AND shopping_product.language_code = 'sk'
    AND shopping_product.channel = 'ONLINE'
    AND shopping_product.custom_attribute2 IN ('ads-set','ads-premium','ads-standard')`);
  const statusCounts = {};
  for (const { shoppingProduct } of rows) {
    const status = shoppingProduct.status || 'UNKNOWN';
    statusCounts[status] = (statusCounts[status] || 0) + 1;
  }
  console.log(JSON.stringify({ segment, offers: rows.length, statusCounts }));
}

export async function activateLabels({ customer, campaign, search, request, mode, selectionFile }) {
  const groups = await search(customer, `SELECT ad_group.resource_name, ad_group.name, ad_group.status, campaign.status,
    campaign.bidding_strategy_type, campaign.shopping_setting.feed_label, campaign.shopping_setting.merchant_id
    FROM ad_group WHERE campaign.resource_name = '${campaign}' AND ad_group.status != 'REMOVED'`);
  if (['oem-activate','oem-rollback'].includes(mode) || groups.length > 1) {
    return activateOemPilot({ search, request, mode, selectionFile });
  }
  const settings = groups[0]?.campaign;
  const group = groups[0]?.adGroup;
  if (groups.length !== 1 || hash(group?.resourceName || '') !== expectedGroup ||
      group.status !== 'ENABLED' || !['ENABLED', 'PAUSED'].includes(settings.status) ||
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
  const merchant = settings.shoppingSetting.merchantId;
  if (hash(String(merchant)) !== '8a340aee90785d4ce9c8c20d56c6fe4fc572d2f344bbe1f1be49fed5dcc39d3e') throw Error('Missing Merchant Center account.');
  const products = await search(customer, `SELECT shopping_product.item_id, shopping_product.custom_attribute1, shopping_product.custom_attribute2, shopping_product.custom_attribute4, shopping_product.language_code, shopping_product.channel
    FROM shopping_product WHERE shopping_product.merchant_center_id = ${merchant} AND shopping_product.feed_label = 'SK'
    AND shopping_product.custom_attribute2 IN ('ads-set','ads-premium','ads-standard')`);
  const expected = JSON.parse(await readFile(selectionFile, 'utf8'));
  const excluded = feedSelection(expected, products);
  const readCriteria = async () => (await search(customer, treeQuery)).map(r => r.adGroupCriterion);
  const planFor = criteria => treePlan(criteria, group.resourceName, excluded, expected);
  const before = await readCriteria();
  if (mode === 'split-paused' ||
      before.some(row => row.listingGroup.caseValue?.productCustomAttribute?.index === 'INDEX4')) {
    if (mode === 'activate') {
      console.log(JSON.stringify({ shopping: shoppingSummary(expected, products) }));
      await reportEligibility(customer, campaign, search, 'main');
      await reportEligibility(customer, customer + '/campaigns/24624068792', search, 'ink');
    }
    return splitShopping({search,request,mode,expected,products,before,treeQuery,planFor});
  }
  const plan = planFor(before);
  if (settings.status === 'PAUSED') {
    console.log(JSON.stringify({
      campaignStatus: settings.status,
      pendingListingGroupOperations: plan.length,
      writes: 0,
    }));
    return;
  }
  if (!plan.length) {
    console.log('Verified the three active feed labels and exclusions.');
    return;
  }
  const endpoint = customer + '/adGroupCriteria:mutate';
  const data = { operations: plan, partialFailure: false };
  try {
    await request(endpoint, { ...data, validateOnly: true });
  } catch (error) {
    const fields = error.fields || [];
    if (!fields.length || !fields.every(f => f.code === 'REQUIRED' &&
      /^(?:cpc_?bid_?micros|create|operations)?$/i.test(f.path.at(-1) || ''))) throw error;
    // If the API requires an explicit bid on a positive unit, reuse the lowest existing
    // positive product-group bid. The campaign's automated strategy and cap stay in force.
    const bids = before.filter(c => c.listingGroup.type === 'UNIT' && !c.negative)
      .map(c => Number(c.cpcBidMicros)).filter(bid => Number.isSafeInteger(bid) && bid > 0);
    if (!bids.length) throw Error('There is no existing positive bid to use for the required Shopping field.');
    const bid = String(Math.min(...bids));
    data.operations = plan.map(op => op.create?.listingGroup.type === 'UNIT' && !op.create.negative
      ? { create: { ...op.create, cpcBidMicros: bid } } : op);
    await request(endpoint, { ...data, validateOnly: true });
  }
  if (mode === 'preview') {
    console.log('Preview successful: Google validated the feed label groups and exclusions.');
    return;
  }
  if (mode !== 'activate') throw Error('Unknown activation mode.');
  if (JSON.stringify(planFor(await readCriteria())) !== JSON.stringify(plan)) throw Error('Shopping tree changed during validation.');
  await request(endpoint, data);
  if (planFor(await readCriteria()).length) throw Error('Google did not confirm the requested label groups.');
  console.log('Activated and verified the three approved Shopping label groups.');
}
