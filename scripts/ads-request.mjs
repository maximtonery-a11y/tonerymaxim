const token = process.env.ADS_ACCESS_TOKEN;
if (!token) throw new Error('Missing short-lived Google Ads access token.');

export async function request(path, data) {
  const response = await fetch('https://googleads.googleapis.com/v26/' + path, {
    method: data ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(90000),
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

export async function search(account, query) {
  const results = [];
  let pageToken;
  do {
    const page = await request(account + '/googleAds:search', { query, pageToken });
    results.push(...(page.results || []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return results;
}

