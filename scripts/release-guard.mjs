// Runs before npm build in Coolify and CI. No production credentials or HTTP.
// Keep the runtime on a supported LTS line with the December 2026 security fixes.
const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number);
if (![22, 24].includes(nodeMajor) || nodeMinor < 24) {
  throw new Error('Production build requires patched Node.js 22.24.0+ or 24.24.0+ (LTS).');
}
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const temp = await mkdtemp(join(tmpdir(), 'tm-release-guard-'));
const preload = join(temp, 'offline.mjs');
await writeFile(preload, "globalThis.fetch=async()=>{throw new Error('Release guard prohibits external HTTP');};\n");
const tests = ['product-seo-variants', 'abandoned-coupon-regression', 'cart-exit-offer', 'cart-handoff-benefits', 'response-security-headers', 'response-security-headers-hard', 'conversion-system', 'vat-price-integrity', 'account-orders', 'account-read-cache', 'account-navigation-server', 'account-menu', 'account-invoices', 'online-claims', 'printer-api-cache', 'printer-alias-regression', 'printer-capacity-advice', 'hp-printer-name-aliases', 'search-prefix-regression', 'product-cache-streaming', 'product-cache-generation-race',
  'ads-pack-export', 'seo-discovery-regression', 'product-printer-check', 'product-information', 'product-service-evidence', 'heureka-profile', 'memory-v1-regression', 'memory-v1-sync', 'morning-audit-regression', 'checkout-empty-cart',
  'checkout-hard-regression', 'order-attribution', 'gopay-recovery-regression', 'data-attribution-v3', 'ai-price-question-v21', 'ai-tomas-product-context', 'ai-tomas-browser-flow', 'ai-tomas-ui-presentation', 'ai-stability-v2', 'geo-measurement', 'ai-tomas-discounts', 'ai-tomas-product-discounts', 'ai-tomas-context-switching', 'ai-tomas-delivery-quote', 'openai-conversation', 'ai-grounding-product-facts', 'ai-grounding-verify-claims', 'ai-grounding-evaluate-claims', 'ai-grounding-prioritize-advice', 'ai-grounding-general-prose', 'ai-grounding-knowledge', 'ai-grounding-approved-memory', 'ai-grounding-product-recommendation', 'ai-grounding-knowledge-admin', 'ai-grounding-evaluation', 'ai-grounding-knowledge-scan', 'ai-grounding-primary-advice', 'ai-grounding-dialogue', 'hp-toner-help', 'xerox-regional-advice', 'order-workflow'];
const args = ['--import', preload, '--experimental-strip-types', '--test', '--test-concurrency=2', ...tests.map(name => `scripts/${name}.test.ts`), 'scripts/first-visit-performance.test.mjs', 'scripts/live-stability-check.test.mjs', 'scripts/search-client-resilience.test.mjs'];
const env = { PATH: process.env.PATH, NODE_ENV: 'test', TM_CACHE_DIR: temp,
  TM_DISABLE_BACKGROUND_WORKERS: '1', TM_DISABLE_INDEXNOW: '1', OPENAI_ASSISTANT_ENABLED: '0' };
try {
  const child = spawn(process.execPath, args, { env, stdio: 'inherit' });
  const timer = setTimeout(() => child.kill('SIGTERM'), 120000); timer.unref();
  const { code, signal } = await new Promise((resolve, reject) => {
    child.once('error', reject); child.once('exit', (code, signal) => resolve({ code, signal }));
  }).finally(() => clearTimeout(timer));
  if (code !== 0 || signal) throw new Error(`Critical release checks failed (${signal || code}); build stopped.`);
  console.log('Critical release checks passed; production build may continue.');
} finally { await rm(temp, { recursive: true, force: true }); }
