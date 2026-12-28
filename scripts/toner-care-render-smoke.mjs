// Built Astro/API integration with disposable customer fixtures. External HTTP and SMTP are disabled.
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHmac, randomBytes } from 'node:crypto';
import http from 'node:http';
import assert from 'node:assert/strict';

const directory = await mkdtemp(join(tmpdir(), 'tm-guard-render-'));
const secret = randomBytes(32).toString('hex');
const payload = Buffer.from(JSON.stringify({ id: 7, email: 'test@example.invalid', first_name: 'Test', last_name: 'Zákazník', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
const cookie = 'tm_customer_session=' + payload + '.' + createHmac('sha256', secret).update(payload).digest('base64url');
const port = Number(process.env.PORT || 4397);
// The manual-disable scenario needs an active, unexpired cycle on every run.
const fixtureMonth = new Intl.DateTimeFormat('en-CA', {timeZone:'Europe/Bratislava',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()).slice(0,7);
const fixtureInstalled = fixtureMonth + '-01';
const replacement = new Date(fixtureInstalled + 'T12:00:00Z');
replacement.setUTCMonth(replacement.getUTCMonth()+3);
const fixtureReplacement = replacement.toISOString().slice(0,10);
const printer = (title, enabled = true) => ({ title, brand: title.split(' ')[0], url: '/produkty', product_count: 34,
  added_at: fixtureInstalled + 'T09:00:00Z', custom_label: 'Kancelária', care_enabled: enabled, installed_at: fixtureInstalled, expected_months: 3,
  expected_replacement_at: fixtureReplacement, reminder_days: 30, preferred_type: 'compatible',
  customer_reminder_sent_for: '', admin_reminder_sent_for: '', last_reminder_at: '', care_cycle_id: title, care_ended_at: '', care_reminders: [], care_history: [] });
const customer = { id: 7, email: 'test@example.invalid', first_name: 'Test', last_name: 'Zákazník',
  billing: { first_name: 'Test', last_name: 'Zákazník', address_1: 'Testovacia 12', city: 'Testovacie mesto', postcode: '12345', country: 'SK', phone: '0900000000' },
  shipping: { address_1: 'Testovacia 34', city: 'Iné mesto', postcode: '54321', country: 'SK' },
  meta_data: [
    { key: 'tm_saved_printers', value: JSON.stringify([printer('Brother DCP-L3517CDW'), { ...printer('HP LaserJet M110w', false), expected_months: 5 }]) },
    { key: 'tm_saved_products', value: JSON.stringify([{ id: 11, sku: 'TEST-11', title: 'Uložený toner' }]) },
    { key: 'tm_saved_shipping_addresses', value: JSON.stringify([{ id: 'office', address_1: 'Testovacia 34' }]) },
    { key: 'tm_loyalty_points', value: 250 }, { key: 'tm_loyalty_lifetime_points', value: 250 },
    { key: 'tm_customer_preference_fixture', value: 'zachovať' },
  ],
};
await writeFile(join(directory, 'products.json'), JSON.stringify({ ok: true, version: 4, total: 0, generated_at: new Date().toISOString(), products: [] }));
const preload = join(directory, 'preload.mjs');
await writeFile(preload, `
import os from 'node:os';import {Server} from 'node:http';
os.networkInterfaces=()=>({lo:[{address:'127.0.0.1',netmask:'255.0.0.0',family:'IPv4',mac:'00:00:00:00:00:00',internal:true,cidr:'127.0.0.1/8'}]});
const original=${JSON.stringify(customer)};let customer=structuredClone(original);const writes=[];
const emit=Server.prototype.emit;Server.prototype.emit=function(name,...args){if(name==='request'){
  if(args[0].url.startsWith('/__guard_fixture_mobile')){const width=Number(new URL(args[0].url,'http://fixture.local').searchParams.get('width')||375);const safe=[320,375,768].includes(width)?width:375;args[1].writeHead(200,{'Content-Type':'text/html; charset=utf-8'});args[1].end('<!doctype html><html lang="sk"><meta charset="utf-8"><title>Test mobilného účtu</title><style>body{font:16px Arial;background:#eef2f7;padding:15px}nav{margin:0 0 14px;display:flex;gap:14px}iframe{display:block;width:'+safe+'px;height:812px;border:1px solid #ccd6e3;border-radius:12px;background:#fff}</style><nav><a href="/__guard_fixture_mobile?width=320">320 px</a><a href="/__guard_fixture_mobile?width=375">375 px</a><a href="/__guard_fixture_mobile?width=768">768 px</a><a href="/__guard_fixture_session">Desktop</a></nav><iframe title="Mobilný zákaznícky účet" src="/__guard_fixture_session"></iframe></html>');return true}
  if(args[0].url==='/__guard_fixture_session'||args[0].url==='/'){args[1].writeHead(302,{'Set-Cookie':${JSON.stringify(cookie + '; Path=/; HttpOnly; SameSite=Lax')},Location:'/ucet/tlaciarne'});args[1].end();return true}
  if(args[0].url==='/__guard_fixture_customer'){args[1].writeHead(200,{'Content-Type':'application/json'});args[1].end(JSON.stringify({customer,writes}));return true}
  if(args[0].url==='/__guard_fixture_reset'){customer=structuredClone(original);writes.length=0;args[1].writeHead(200);args[1].end('ok');return true}
}return emit.call(this,name,...args)};
globalThis.fetch=async(input,options={})=>{const url=new URL(String(input));if(url.hostname!=='woo.example.invalid')throw new Error('Fixture blocks external HTTP');
if(url.pathname.endsWith('/customers/7')){if((options.method||'GET')==='GET')return Response.json(customer);
if(options.method==='PUT'){const update=JSON.parse(options.body);writes.push(update);for(const field of ['first_name','last_name','billing','shipping'])if(field in update)customer[field]=update[field];
for(const item of update.meta_data||[]){const old=customer.meta_data.find(entry=>entry.key===item.key);if(old)old.value=item.value;else customer.meta_data.push(item)}return Response.json(customer)}}
if(url.pathname.endsWith('/customers'))return Response.json([customer]);
if(url.pathname.endsWith('/orders')||url.pathname.endsWith('/products')||url.pathname.endsWith('/coupons'))return Response.json([],{headers:{'X-WP-Total':'0','X-WP-TotalPages':'0'}});
if(url.pathname.endsWith('/invoices'))return Response.json({ok:true,documents:[],page:1,has_more:false});
return Response.json([])};
`);
const env = { PATH: process.env.PATH, NODE_ENV: 'production', HOST: '127.0.0.1', PORT: String(port), AUTH_SECRET: secret,
  WOO_URL: 'https://woo.example.invalid', WOO_CONSUMER_KEY: 'fixture', WOO_CONSUMER_SECRET: 'fixture',
  TM_CACHE_DIR: directory, TM_PERSISTENT_DATA_DIR: directory, TM_TONER_CARE_ENABLED: '0',
  TM_DISABLE_BACKGROUND_WORKERS: '1', TM_DISABLE_INDEXNOW: '1', OPENAI_ASSISTANT_ENABLED: '0' };
const { seedStoreProducts, verifyStoreServices } = await import('./verify-store-services.mjs');
await seedStoreProducts(directory);
const child = spawn(process.execPath, ['--import', preload, './dist/server/entry.mjs'], { cwd: process.cwd(), env, stdio: ['ignore', 'pipe', 'pipe'] });
let logs = ''; child.stdout.on('data', data => { logs += data; if (process.argv.includes('--serve')) process.stdout.write(data); }); child.stderr.on('data', data => logs += data);
function request(path, body, method = 'GET', options = {}) {
  return new Promise((resolve, reject) => {
    const isForm = body instanceof URLSearchParams;
    const data = body ? (isForm ? body.toString() : JSON.stringify(body)) : '';
    const req = http.request({ hostname: '127.0.0.1', port, path, method, headers: { ...(options.guest ? {} : { Cookie: cookie }), // Astro 7.5+ uses the server-controlled localhost origin for untrusted direct Host headers.
      Origin: options.origin || 'http://localhost:' + port,
      ...(body ? { 'Content-Type': isForm ? 'application/x-www-form-urlencoded' : 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}), ...(options.headers || {}) } }, res => {
      let text = ''; res.setEncoding('utf8'); res.on('data', chunk => text += chunk); res.on('end', () => resolve({ status: res.statusCode, text, headers: res.headers }));
    });
    req.on('error', reject); if (data) req.write(data); req.end();
  });
}
try {
  for (let i = 0; i < 100 && !logs.includes('Server listening'); i++) { if (child.exitCode != null) throw new Error(logs); await new Promise(resolve => setTimeout(resolve, 100)); }
  assert.match(logs, /Server listening/);
  const page = await request('/ucet/tlaciarne'); assert.equal(page.status, 200);
  assert.match(page.text, /Vypnúť strážcu/); assert.match(page.text, /data-account-more/); assert.match(page.text, /Rýchle menu účtu/);
  assert.match(page.text, /Prvý e-mail mesiac vopred/);
  const paths = ['/ucet', '/ucet/objednavky', '/ucet/faktury', '/ucet/tlaciarne', '/ucet/upozornenia', '/ucet/produkty', '/ucet/reklamacie', '/ucet/vernost', '/ucet/odmeny', '/ucet/adresy', '/ucet/newsletter', '/ucet/profil'];
  for (const path of paths) assert.ok(page.text.includes(`href="${path}"`), 'Existing account route missing: ' + path);
  const reminderPage = await request('/ucet/upozornenia');
  assert.equal(reminderPage.status, 200); assert.match(reminderPage.headers['cache-control'], /no-store/);
  assert.match(reminderPage.text, /toner-care-editor[^>]*open/); assert.match(reminderPage.text, /name="installed_at"/);
  assert.match(reminderPage.text, /name="expected_months"/); assert.match(reminderPage.text, /name="preferred_type"/);
  assert.match(reminderPage.text, /Toner som vymenil dnes/);
  const proxyHeaders = host => ({ Host: 'tm-container.internal:4321', 'X-Forwarded-Host': host, 'X-Forwarded-Proto': 'https', 'X-Forwarded-Port': '443' });
  const proxyOptions = { origin: 'https://www.tonerymaxim.sk', headers: proxyHeaders('www.tonerymaxim.sk') };
  const emptyForm = () => new URLSearchParams({ title: '', return_to: '/ucet/upozornenia' });
  for (const host of ['www.tonerymaxim.sk', 'tonerymaxim.sk', 'www.tonerymaxim.info', 'tonerymaxim.info']) {
    const response = await request('/api/account/toner-care', emptyForm(), 'POST', { guest: true, origin: 'https://' + host, headers: proxyHeaders(host) });
    assert.equal(response.status, 303, 'Trusted HTTPS proxy must reach authentication rather than fail CSRF: ' + host);
    assert.match(response.headers.location, /^\/ucet\/upozornenia\?error=/);
  }
  for (const options of [
    { ...proxyOptions, origin: 'https://evil.example.invalid' },
    { ...proxyOptions, headers: proxyHeaders('www.tonerymaxim.sk.evil.example.invalid') },
    { ...proxyOptions, headers: { ...proxyOptions.headers, 'X-Forwarded-Proto': 'http' } },
    { ...proxyOptions, headers: { ...proxyOptions.headers, 'X-Forwarded-Proto': 'javascript' } },
    { ...proxyOptions, origin: 'https://www.tonerymaxim.sk:444', headers: { ...proxyOptions.headers, 'X-Forwarded-Port': '444' } },
  ]) {
    const response = await request('/api/account/toner-care', new URLSearchParams({ title: 'Brother DCP-L3517CDW', action: 'disable' }), 'POST', options);
    assert.equal(response.status, 403, 'Untrusted proxy/origin must not change a signed-in customer');
  }
  const ignoredPort = await request('/api/account/toner-care', emptyForm(), 'POST', { ...proxyOptions, guest: true, headers: { ...proxyOptions.headers, 'X-Forwarded-Port': '444' } });
  assert.equal(ignoredPort.status, 303, 'Unconfigured forwarded port must not replace the canonical HTTPS port');
  const before = JSON.parse((await request('/__guard_fixture_customer')).text).customer;
  assert.equal(JSON.parse((await request('/__guard_fixture_customer')).text).writes.length, 0);
  const disabled = await request('/api/account/saved-printers', { title: 'Brother DCP-L3517CDW', action: 'disable' }, 'PUT');
  assert.equal(disabled.status, 200);
  const after = JSON.parse((await request('/__guard_fixture_customer')).text).customer;
  for (const field of ['billing', 'shipping', 'email', 'first_name', 'last_name']) assert.deepEqual(after[field], before[field], field);
  for (const item of before.meta_data.filter(item => item.key !== 'tm_saved_printers')) assert.deepEqual(after.meta_data.find(entry => entry.key === item.key), item, item.key);
  const saved = JSON.parse(after.meta_data.find(item => item.key === 'tm_saved_printers').value);
  assert.equal(saved.length, 2); assert.equal(saved[0].care_enabled, false); assert.equal(saved[0].care_history.length, 1); assert.equal(saved[0].care_history[0].reason, 'disabled');
  assert.equal(saved[0].custom_label, 'Kancelária');
  assert.deepEqual(saved[1], JSON.parse(before.meta_data.find(item => item.key === 'tm_saved_printers').value)[1]);
  const refreshed = await request('/ucet/tlaciarne'); assert.match(refreshed.text, /Brother DCP-L3517CDW/); assert.match(refreshed.text, /Vypnutý ručne/);
  // Native forms exercise the exact API validation, origin gate and preservation path.
  const native = (fields, options) => request('/api/account/toner-care', new URLSearchParams({ title: 'Brother DCP-L3517CDW', return_to: '/ucet/upozornenia', ...fields }), 'POST', options);
  const savedForm = await native({ care_enabled: 'on', installed_at: fixtureInstalled, expected_months: '6', preferred_type: 'original' }, proxyOptions);
  assert.equal(savedForm.status, 303); assert.equal(savedForm.headers.location, '/ucet/upozornenia?saved=1');
  let state = JSON.parse((await request('/__guard_fixture_customer')).text);
  let firstPrinter = JSON.parse(state.customer.meta_data.find(item => item.key === 'tm_saved_printers').value)[0];
  assert.equal(firstPrinter.care_enabled, true); assert.equal(firstPrinter.expected_months, 6); assert.equal(firstPrinter.preferred_type, 'original');
  const writeCount = state.writes.length;
  // Keep the new origin boundary exercised: a raw direct form requesting a different host must fail.
  const mismatchedLoopback = await native({ action: 'disable' }, { origin: 'http://127.0.0.1:' + port });
  assert.equal(mismatchedLoopback.status, 403);
  assert.equal(JSON.parse((await request('/__guard_fixture_customer')).text).writes.length, writeCount);
  const invalid = await native({ care_enabled: 'on', installed_at: '2999-01-01', expected_months: '3' });
  assert.equal(invalid.status, 303); assert.match(invalid.headers.location, /error=/);
  const crossSite = await request('/api/account/toner-care', new URLSearchParams({ title: 'Brother DCP-L3517CDW', action: 'disable' }), 'POST', { origin: 'https://evil.example.invalid' });
  assert.equal(crossSite.status, 403);
  const guest = await request('/api/account/toner-care', new URLSearchParams({ title: 'Brother DCP-L3517CDW', action: 'disable' }), 'POST', { guest: true });
  assert.equal(guest.status, 303); assert.match(guest.headers.location, /error=/);
  state = JSON.parse((await request('/__guard_fixture_customer')).text); assert.equal(state.writes.length, writeCount);
  const formDisabled = await native({ action: 'disable', return_to: 'https://evil.example.invalid' });
  assert.equal(formDisabled.headers.location, '/ucet/upozornenia?saved=1');
  const replaced = await native({ action: 'replaced', expected_months: '3', preferred_type: 'compatible' });
  assert.equal(replaced.status, 303);
  state = JSON.parse((await request('/__guard_fixture_customer')).text);
  firstPrinter = JSON.parse(state.customer.meta_data.find(item => item.key === 'tm_saved_printers').value)[0];
  assert.equal(firstPrinter.care_enabled, true); assert.equal(firstPrinter.installed_at, new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bratislava', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()));
  for (const field of ['billing', 'shipping', 'email', 'first_name', 'last_name']) assert.deepEqual(state.customer[field], before[field], field);
  for (const item of before.meta_data.filter(item => item.key !== 'tm_saved_printers')) assert.deepEqual(state.customer.meta_data.find(entry => entry.key === item.key), item, item.key);
  assert.deepEqual(JSON.parse(state.customer.meta_data.find(item => item.key === 'tm_saved_printers').value)[1], JSON.parse(before.meta_data.find(item => item.key === 'tm_saved_printers').value)[1]);
  if (process.argv.includes('--responsive')) {
    const { verifySavedTonerCare } = await import('./verify-account-reminders.mjs');
    await verifySavedTonerCare('http://127.0.0.1:' + port);
  }
  const guide = await request('/toner-bez-starosti'); assert.equal(guide.status, 200); assert.match(guide.text, /každých 7 dní/);
  await verifyStoreServices(request, 'http://127.0.0.1:' + port, process.argv.includes('--responsive'));
  console.log(JSON.stringify({ ok: true, existingRoutes: paths.length, trustedProxyHosts: 4, rejectedProxyOriginCases: 5, proxyFormSave: true, unrelatedCustomerSettingsPreserved: true, otherPrinterUnchanged: true, disableSurvivesReload: true, historyRetained: true }));
  if (process.argv.includes('--serve')) {
    await request('/__guard_fixture_reset');
    console.log('Guard fixture ready at http://127.0.0.1:' + port + '/');
    await new Promise(resolve => { process.once('SIGINT', resolve); process.once('SIGTERM', resolve); });
  }
} catch (error) { console.error(logs); throw error; }
finally { child.kill('SIGTERM'); await rm(directory, { recursive: true, force: true }); }
