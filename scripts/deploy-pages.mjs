import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { retainReleaseAssets } from './retain-release-assets.mjs';
import { runInNewContext } from 'node:vm';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
if (args.some(arg => !['--beta', '--prepare-only', '--dry-run'].includes(arg))) {
  throw new Error('Supported options: --beta, --prepare-only, --dry-run. Deployment targets are fixed.');
}
const beta = args.includes('--beta');
const target = beta ? 'https://github.com/KuhnMn/DiceAlly-Beta.git' : 'https://github.com/KuhnMn/DiceAlly.git';
const domain = beta ? 'kuhnmn.github.io' : 'diceally.pages.mxkuhn.de';
const baseHref = beta ? '/DiceAlly-Beta/' : '/';
const siteUrl = `https://${domain}${baseHref}`;
const outputRoot = beta ? 'dist/dice-ally-beta' : 'dist/dice-ally-pages';
const output = `${outputRoot}/browser`;
function run(script, arguments_ = []) {
  const result = spawnSync(process.execPath, [script, ...arguments_], { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run('scripts/generate-runtime-config.mjs');
const context = { window: {} };
runInNewContext(readFileSync(new URL('../public/runtime-config.js', import.meta.url), 'utf8'), context, { timeout: 1000 });
const config = context.window.__ALLY_APP_CONFIG__;
if (!config?.firebase?.apiKey || !config.firebase.databaseURL) throw new Error('Firebase must be configured in .env or the build environment before deployment.');
if (config.siteUrl?.replace(/\/$/, '') !== siteUrl.replace(/\/$/, '')) {
  throw new Error(`Set APP_SITE_URL=${siteUrl} before preparing this deployment.`);
}

run('scripts/generate-content-schemas.mjs');
run('scripts/generate-about.mjs', ['--release']);
run('node_modules/@angular/cli/bin/ng.js', ['build', '--configuration=production', `--base-href=${baseHref}`, `--output-path=${outputRoot}`]);
// Ship the CLI's actual dependency report alongside supplemental notices.
if (!readFileSync(`${output}/third-party-notices.txt`, 'utf8').includes('Firebase JavaScript SDK')) throw new Error('Missing supplemental license notices');
appendFileSync(`${output}/third-party-notices.txt`, '\nAngular build report\n' + readFileSync(`${outputRoot}/3rdpartylicenses.txt`, 'utf8'));
// Keep assets from prior releases for still-open tabs. Only a new beta can start without gh-pages.
const preparingBeta = beta && args.includes('--prepare-only');
const previousRef = beta && !preparingBeta ? spawnSync('git', ['ls-remote', '--exit-code', target, 'refs/heads/gh-pages'], { cwd: root, stdio: 'inherit' }) : undefined;
const firstBeta = preparingBeta || previousRef?.status === 2;
if (previousRef && previousRef.status !== 0 && !firstBeta) {
  throw new Error('Could not inspect the beta Pages branch.');
}
if (!firstBeta) {
  const fetch = spawnSync('git', ['fetch', '--depth=1', target, 'gh-pages'], { cwd: root, stdio: 'inherit' });
  if (fetch.status !== 0) throw new Error('Could not fetch the previous release assets. Deployment stopped.');
}
const previous = arguments_ => {
  const result = spawnSync('git', arguments_, { cwd: root, maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) throw new Error('Could not read the previous release assets.');
  return result.stdout;
};
const previousFiles = firstBeta ? [] : previous(['ls-tree', '-r', '--name-only', 'FETCH_HEAD']).toString('utf8').trim().split('\n');
// Generation 1 excludes legacy bundles that embedded the repository address.
const retained = retainReleaseAssets(new URL(`../${output}/`, import.meta.url), previousFiles,
  file => previous(['show', `FETCH_HEAD:${file}`]), 1);
console.log(`Retained ${retained} hashed assets from up to two previous releases for open tabs.`);
const fallback = readFileSync(new URL('../public/404.html', import.meta.url), 'utf8');
const redirect = beta ? fallback
  .replace("var repoBase = '';", `var repoBase = '${baseHref.slice(0, -1)}';`)
  .replace('content="0; url=/"', `content="0; url=${baseHref}"`) : fallback;
writeFileSync(new URL(`../${output}/404.html`, import.meta.url), redirect);
if (!beta) writeFileSync(new URL(`../${output}/CNAME`, import.meta.url), `${domain}\n`);
writeFileSync(new URL(`../${output}/.nojekyll`, import.meta.url), '');
console.log(`Prepared ${output} for ${siteUrl}. Target: ${target}, branch gh-pages.`);
if (args.includes('--prepare-only')) {
  console.log('Preparation only: nothing was pushed.');
} else {
  run('node_modules/angular-cli-ghpages/angular-cli-ghpages', [
    `--dir=${output}`, `--repo=${target}`, '--branch=gh-pages', '--no-notfound',
    ...(!beta ? [`--cname=${domain}`] : []),
    ...(args.includes('--dry-run') ? ['--dry-run'] : []),
  ]);
}
