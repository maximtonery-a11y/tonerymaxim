import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { activateLabels } from './shopping-label-groups.mjs';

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
