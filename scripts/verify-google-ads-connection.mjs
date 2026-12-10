import { createHash } from 'node:crypto';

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
  if (!response.ok) throw new Error('Google Ads API returned HTTP ' + response.status);
  return response.json();
}

const accounts = await request('customers:listAccessibleCustomers');
const customer = accounts.resourceNames?.find((name) =>
  /^customers\/\d+$/.test(name) && digest(name) === customerDigest
);
if (!customer) throw new Error('The service account cannot see the expected Google Ads customer.');

const query = "SELECT campaign.resource_name FROM campaign WHERE campaign.advertising_channel_type = 'SHOPPING' AND campaign.status != 'REMOVED'";
let pageToken;
do {
  const page = await request(customer + '/googleAds:search', { query, pageToken });
  if (page.results?.some(({ campaign }) => digest(campaign.resourceName) === shoppingDigest)) {
    console.log('Verified access to the expected Shopping campaign.');
    break;
  }
  pageToken = page.nextPageToken;
  if (!pageToken) throw new Error('The expected Shopping campaign was not found.');
} while (pageToken);
