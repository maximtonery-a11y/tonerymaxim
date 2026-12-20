import { request, search } from './ads-request.mjs';
import { createHash } from 'node:crypto';
import { activateLabels } from './shopping-label-groups.mjs';
import { readOemPreflight } from './shopping-oem-pilot.mjs';

// Match the intended customer and campaign without publishing account identifiers.
const customerDigest = '3319f88a3d311d8e1aeff895187b9b23edc0e558ce2518c38920e1310b113ca5';
const shoppingDigest = '8b47cc1891fda7352142e76235e121fcb960f5e97a87097b4da82792c1386ae3';
function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

const accounts = await request('customers:listAccessibleCustomers');
const customer = accounts.resourceNames?.find((name) =>
  /^customers\/\d+$/.test(name) && digest(name) === customerDigest
);
if (!customer) throw new Error('The service account cannot see the expected Google Ads customer.');

const query = "SELECT campaign.resource_name FROM campaign WHERE campaign.advertising_channel_type = 'SHOPPING' AND campaign.status != 'REMOVED'";
const campaigns = await search(customer, query);
const campaign = campaigns.find(r => digest(r.campaign.resourceName) === shoppingDigest)?.campaign;
if (!campaign) throw new Error('The expected Shopping campaign was not found.');
console.log('Verified access to the expected Shopping campaign.');

const mode = process.env.SHOPPING_MODE || 'verify';
if (mode === 'oem-preflight') {
  await readOemPreflight({search, selectionFile: process.env.RUNNER_TEMP + '/paid-selection.json'});
} else if (mode !== 'verify') {
  await activateLabels({
    customer, campaign: campaign.resourceName, mode, search, request,
    selectionFile: process.env.RUNNER_TEMP + '/paid-selection.json',
  });
}
