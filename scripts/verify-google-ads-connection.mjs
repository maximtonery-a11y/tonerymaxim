import { createHash } from 'node:crypto';
import { activateLabels } from './shopping-label-groups.mjs';

// Match the intended customer and campaign without publishing account identifiers.
const customerDigest = '3319f88a3d311d8e1aeff895187b9b23edc0e558ce2518c38920e1310b113ca5';
const shoppingDigest = '8b47cc1891fda7352142e76235e121fcb960f5e97a87097b4da82792c1386ae3';
const token = process.env.ADS_ACCESS_TOKEN;
if (!token) throw new Error('Missing short-lived Google Ads access token.');

function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

async function request(path, data) {
  const response = await fetch('https://googleads.googleapis.com/v26/' + path, {
    method: data ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) {
    const error = (await response.json().catch(() => ({}))).error;
    const fields = (error?.details || []).flatMap(d => (d.errors || []).map(e => {
      const code = Object.values(e.errorCode || {}).find(c => typeof c === 'string' && /^[A-Z0-9_]+$/.test(c)) || 'UNKNOWN';
      const path = (e.location?.fieldPathElements || []).map(part => part.fieldName).filter(name => /^[a-zA-Z_]+$/.test(name));
      return {code, path};
    }));
    const descriptions = fields.map(({code, path}) => [code, path.join('.')].filter(Boolean).join(' '));
    const failure = new Error('Google Ads HTTP ' + response.status + ' ' + [...new Set(descriptions)].join(', '));
    failure.fields = fields;
    throw failure;
  }
  return response.json();
}

const accounts = await request('customers:listAccessibleCustomers');
const customer = accounts.resourceNames?.find((name) =>
  /^customers\/\d+$/.test(name) && digest(name) === customerDigest
);
if (!customer) throw new Error('The service account cannot see the expected Google Ads customer.');

const query = "SELECT campaign.resource_name FROM campaign WHERE campaign.advertising_channel_type = 'SHOPPING' AND campaign.status != 'REMOVED'";
async function search(account, query) {
  const results = [];
  let pageToken;
  do {
    const page = await request(account + '/googleAds:search', { query, pageToken });
    results.push(...(page.results || []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return results;
}

const campaigns = await search(customer, query);
const campaign = campaigns.find(r => digest(r.campaign.resourceName) === shoppingDigest)?.campaign;
if (!campaign) throw new Error('The expected Shopping campaign was not found.');
console.log('Verified access to the expected Shopping campaign.');

const mode = process.env.SHOPPING_MODE || 'verify';
if (mode !== 'verify') {
  await activateLabels({
    customer, campaign: campaign.resourceName, mode, search, request,
    selectionFile: process.env.RUNNER_TEMP + '/paid-selection.json',
  });
}
