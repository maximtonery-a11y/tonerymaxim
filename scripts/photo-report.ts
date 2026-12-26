// In the running shop container: node --experimental-strip-types scripts/photo-report.ts 7 [YYYY-MM-DD]
import { photoReport } from '../src/lib/photo-metrics.ts';

const report = await photoReport(Number(process.argv[2] || 7), process.argv[3]);
console.log(JSON.stringify(report, null, 2));
if (report.unreadable) process.exitCode = 1;
