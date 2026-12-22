import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = file => readFileSync(join(root, file), 'utf8').trim();
const { version } = JSON.parse(read('package.json'));
const notes = '.github/release-notes';

// Use the same reviewed Markdown as release.yml. Only include prereleases
// for the current beta series, never show them on the stable site.
const series = version.split('-')[0];
const entries = readdirSync(join(root, notes))
  .filter(name => /^\d+\.\d+\.\d+(-beta\.\d+)?\.md$/.test(name))
  .map(name => name.slice(0, -3))
  .filter(v => !v.includes('-') || (version.includes('-beta.') && v.startsWith(series + '-beta.')))
  .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
  .slice(0, 10)
  .map(v => ({
    version: v,
    changes: read(`${notes}/${v}.md`).split(/\r?\n/)
      .filter(line => line.startsWith('- ')).map(line => line.slice(2).replaceAll('**', '').replaceAll('`', '')),
  }));
if (process.argv.includes('--release') && (entries[0]?.version !== version || !entries[0].changes.length)) {
  throw new Error(`Missing release notes for ${version}`);
}
writeFileSync(join(root, 'public/changelog.json'), JSON.stringify(entries));

// These notices also cover generated validators, CSS and inline artwork,
// which do not necessarily appear in Angular's JavaScript dependency report.
const notices = [
  'DiceAlly ' + version + ' — Third-party notices',
  ...['@angular/core', '@angular/cdk', 'idb', 'ajv', 'ajv-formats', 'tailwindcss', 'tslib', 'rxjs'].map(pkg => {
    const dir = 'node_modules/' + pkg;
    const meta = JSON.parse(read(dir + '/package.json'));
    const name = pkg === '@angular/core' ? 'Angular (core, common, forms, router, platform-browser)' : pkg;
    const file = ['tslib', 'rxjs'].includes(pkg) ? 'LICENSE.txt' : 'LICENSE';
    return name + ' ' + meta.version + ' — ' + meta.license + '\n\n' + read(dir + '/' + file);
  }),
  'Firebase JavaScript SDK — Apache-2.0\nCopyright 2017, 2019, 2020, 2021, 2022, 2023, 2025 Google LLC\nThe Apache License 2.0 above also applies to the Firebase SDK.',
  read('schemas/5etools/NOTICE.md'),
  'Icon notices — Lucide and Feather\nhttps://lucide.dev/license\n\n' + read('scripts/notices/lucide.txt'),
];
writeFileSync(join(root, 'public/third-party-notices.txt'), notices.join('\n\n' + '-'.repeat(72) + '\n\n') + '\n');
