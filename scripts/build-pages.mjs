import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const output = join(root, '.pages-output');
const directories = ['assets', 'admin', 'auth', 'dashboard'];
const rootExtensions = new Set(['.html', '.ico', '.png', '.svg', '.webp', '.jpg', '.jpeg', '.json', '.webmanifest', '.txt']);
const forbidden = /(?:^\.|\.map$|\.(?:php|sql|sqlite|db|pem|key|p12|pfx|log|bak)$)/i;

if (!existsSync(join(root, 'index.html'))) throw new Error('Website index.html is missing.');
const salesFile = join(root, 'sales.html');
if (existsSync(salesFile)) {
  const home = readFileSync(join(root, 'index.html'), 'utf8');
  const sales = readFileSync(salesFile, 'utf8');
  for (const id of ['preface', 'edition']) {
    const section = home.match(new RegExp(`<section id="${id}"[\\s\\S]*?</section>`))?.[0];
    if (!section || !sales.includes(section)) throw new Error(`Sales page ${id} is out of sync. Run node scripts/sync-sales-sections.mjs before building.`);
  }
}
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
for (const entry of readdirSync(root, { withFileTypes: true })) {
  if (entry.isFile() && entry.name !== 'package.json' && rootExtensions.has(extname(entry.name).toLowerCase()) && !forbidden.test(entry.name)) {
    cpSync(join(root, entry.name), join(output, entry.name));
  }
}
// Copy _headers if present for Cloudflare Pages
if (existsSync(join(root, '_headers'))) {
  cpSync(join(root, '_headers'), join(output, '_headers'));
}
// Copy _redirects if present
if (existsSync(join(root, '_redirects'))) {
  cpSync(join(root, '_redirects'), join(output, '_redirects'));
}
// Preserve GitHub Pages metadata (custom domain and no-Jekyll marker).
for (const name of ['CNAME', '.nojekyll']) {
  if (existsSync(join(root, name))) cpSync(join(root, name), join(output, name));
}
// The service worker must be served from the site root so its scope covers the
// whole origin. It is a root JavaScript file, which the extension filter above
// deliberately skips, so it is copied explicitly.
if (existsSync(join(root, 'sw.js'))) cpSync(join(root, 'sw.js'), join(output, 'sw.js'));
for (const dir of directories) {
  const source = join(root, dir);
  if (!existsSync(source)) continue;
  cpSync(source, join(output, dir), { recursive: true, dereference: false, filter: (path) => !forbidden.test(path.split(/[\\/]/).pop()) });
}
console.log('Created .pages-output with website files only. Review before publishing.');
