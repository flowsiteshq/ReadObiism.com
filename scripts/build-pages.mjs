import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const output = join(root, '.pages-output');
const directories = ['assets', 'admin', 'auth', 'dashboard'];
const rootExtensions = new Set(['.html', '.xml', '.ico', '.png', '.svg', '.webp', '.jpg', '.jpeg', '.json', '.webmanifest', '.txt']);
const forbidden = /(?:^\.|\.map$|\.(?:php|sql|sqlite|db|pem|key|p12|pfx|log|bak|md|markdown|doc|docx|pdf|scss|sass|less|zip|gz|tgz|tar)$)/i;
const forbiddenNames = new Set(['package.json', 'package-lock.json', 'bower.json', 'composer.json', 'yarn.lock', 'railway.json']);
// These are development sources, sample files, or unused media, not website
// runtime files. Keep the public artifact limited to assets the site serves.
const deniedDirectories = ['assets/docs', 'assets/img/cv', 'assets/media', 'assets/scss', 'assets/vendor/icon-packs'];
const slashPath = value => value.split(/[\\/]/).join('/');
function denied(value) {
  const normalized = slashPath(value);
  const name = normalized.split('/').pop() || '';
  if (forbidden.test(name) || forbiddenNames.has(name)) return true;
  return deniedDirectories.some(directory => normalized === directory || normalized.startsWith(directory + '/'));
}

if (!existsSync(join(root, 'index.html'))) throw new Error('Website index.html is missing.');
const salesFile = join(root, 'sales.html');
if (existsSync(salesFile)) {
  const home = readFileSync(join(root, 'index.html'), 'utf8');
  const sales = readFileSync(salesFile, 'utf8');
  for (const id of ['preface', 'edition']) {
    const source = id === 'edition' ? readFileSync(join(root, 'checkout.html'), 'utf8') : home;
    const section = source.match(new RegExp(`<section id="${id}"[\\s\\S]*?</section>`))?.[0];
    if (!section || !sales.includes(section)) throw new Error(`Sales page ${id} is out of sync. Run node scripts/sync-sales-sections.mjs before building.`);
  }
}
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
for (const entry of readdirSync(root, { withFileTypes: true })) {
  if (entry.isFile() && rootExtensions.has(extname(entry.name).toLowerCase()) && !denied(entry.name)) {
    cpSync(join(root, entry.name), join(output, entry.name));
  }
}
// Keep _headers in the artifact for hosts that support it. GitHub Pages does
// not; production uses the Cloudflare response-header rule in docs/CLOUDFLARE-HEADERS.md.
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
  cpSync(source, join(output, dir), { recursive: true, dereference: false, filter: sourcePath => !denied(relative(root, sourcePath)) });
}
// Keep public navigation canonical in the published HTML itself. This avoids
// exposing legacy .html URLs before client-side cleanup runs.
const publicLinkAliases = new Map([
  ['/index.html', '/'], ['/sales.html', '/sales'], ['/guide.html', '/guide'],
  ['/login.html', '/login'], ['/reader.html', '/reader'], ['/redeem.html', '/redeem'],
  ['/gift-confirmation.html', '/gift-confirmation'], ['/bulk.html', '/bulk'],
  ['/bulk-redeem.html', '/bulk-redeem'], ['/bulk-confirmation.html', '/bulk-confirmation'],
  ['/verify-email.html', '/verify-email'], ['/terms.html', '/terms'],
  ['/privacy.html', '/privacy'], ['/refund.html', '/refund'],
  ['/delete-account.html', '/delete-account'], ['/checkout.html', '/checkout'],
  ['/preview.html', '/preview'], ['/blog.html', '/blog'], ['/devices.html', '/devices'],
  ['/security.html', '/security'], ['/forgot-password.html', '/forgot-password'],
  ['/guide-unsubscribe.html', '/guide-unsubscribe'], ['/404.html', '/404'],
  ['/admin/login.html', '/admin/login'], ['/admin/analytics.html', '/admin/analytics'],
  ['/admin/ad-tracking.html', '/admin/ad-tracking'], ['/admin/reporting.html', '/admin/reporting'],
  ['/admin/blog.html', '/admin/blog'], ['/admin/testimonials.html', '/admin/testimonials'],
  ['/admin/newsletters.html', '/admin/newsletters'], ['/admin/guide-contacts.html', '/admin/guide-contacts'],
  ['/admin/leads.html', '/admin/leads'],
]);
function canonicalizePublishedHtml(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name);
    if (entry.isDirectory()) {
      canonicalizePublishedHtml(full);
      continue;
    }
    if (extname(entry.name).toLowerCase() !== '.html') continue;
    let html = readFileSync(full, 'utf8');
    for (const [legacy, clean] of publicLinkAliases) html = html.split(`href="${legacy}`).join(`href="${clean}`);
    html = html.replaceAll('https://readobiism.com/blog.html', 'https://readobiism.com/blog');
    if (entry.name === 'blog.html') {
      html = html.replace('<title>Journal | OBI-ISM</title>', '<title>OBI-ISM Journal | Peter Obi, Character, Leadership and Service</title>');
      html = html.replace('Explore stories and ideas on character, leadership and service in the OBI-ISM journal.', 'Explore Peter Obi, character, leadership and service through the OBI-ISM journal.');
    }
    writeFileSync(full, html);
  }
}
canonicalizePublishedHtml(output);
// GitHub Pages serves nested clean paths from a directory index. The Cloudflare
// clean-URL rewrite covers top-level files only, so publish /admin/leads as an
// index alias while keeping admin/leads.html available as the source page.
const adminLeadsPage = join(output, 'admin', 'leads.html');
if (existsSync(adminLeadsPage)) {
  const adminLeadsDirectory = join(output, 'admin', 'leads');
  mkdirSync(adminLeadsDirectory, { recursive: true });
  copyFileSync(adminLeadsPage, join(adminLeadsDirectory, 'index.html'));
}
// Publish directory aliases for public clean URLs on hosts that do not process
// _redirects (including GitHub Pages).
const cleanAliases = ['sales', 'guide', 'login', 'reader', 'redeem', 'gift-confirmation', 'bulk', 'bulk-redeem', 'bulk-confirmation', 'verify-email', 'terms', 'privacy', 'refund', 'delete-account', 'checkout', 'preview', 'blog', 'devices', 'security', 'forgot-password', 'guide-unsubscribe'];
for (const name of cleanAliases) {
  const source = join(output, `${name}.html`);
  if (!existsSync(source)) continue;
  const directory = join(output, name);
  mkdirSync(directory, { recursive: true });
  copyFileSync(source, join(directory, 'index.html'));
}
const adminCleanAliases = ['login', 'analytics', 'ad-tracking', 'reporting', 'blog', 'testimonials', 'newsletters', 'guide-contacts', 'leads'];
for (const name of adminCleanAliases) {
  const source = join(output, 'admin', `${name}.html`);
  if (!existsSync(source)) continue;
  const directory = join(output, 'admin', name);
  mkdirSync(directory, { recursive: true });
  copyFileSync(source, join(directory, 'index.html'));
}
// Fail closed if a development file, sample document, or source-only asset
// slips into the publish directory again.
const leaked = [];
function inspect(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name);
    const rel = slashPath(relative(output, full));
    if (entry.isDirectory()) {
      if (deniedDirectories.includes(rel)) leaked.push(rel + '/');
      else inspect(full);
    } else if (/\.(?:md|markdown|docx?|pdf|scss|sass|less|map)$/i.test(entry.name) || forbiddenNames.has(entry.name)) {
      leaked.push(rel);
    }
  }
}
inspect(output);
if (leaked.length) throw new Error(`Publish artifact contains non-runtime files: ${leaked.slice(0, 10).join(', ')}`);
console.log('Created .pages-output with publishable website files only. Review before publishing.');
