import { readFileSync } from 'node:fs';

/**
 * Aggregate line coverage for domain folders. Jest's own thresholds apply per
 * file, so this script sums apps/<service>/src/**\/domain/** files instead.
 */
const summaryPath = new URL('../coverage/coverage-summary.json', import.meta.url);
const summary = JSON.parse(readFileSync(summaryPath, 'utf8'));

let total = 0;
let covered = 0;
for (const [path, metrics] of Object.entries(summary)) {
  if (path === 'total') continue;
  if (/\/apps\/[^/]+\/src\/.*\/domain\//.test(path)) {
    total += metrics.lines.total;
    covered += metrics.lines.covered;
  }
}

const percent = total === 0 ? 0 : (100 * covered) / total;
console.log(`domain line coverage ${percent.toFixed(2)}% (${covered}/${total})`);
if (percent < 70) {
  console.error('Domain line coverage is below the 70% gate.');
  process.exit(1);
}
