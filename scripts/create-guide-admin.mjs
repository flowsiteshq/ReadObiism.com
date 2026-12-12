// Generate a subpage using the same authenticated shell as Analytics.
import { readFile, writeFile } from 'node:fs/promises';
const root = new URL('../', import.meta.url);
let html = await readFile(new URL('admin/analytics.html', root), 'utf8');
html = html.replace('<title>Analytics | OBI-ISM Admin</title>', '<title>Guide contacts | OBI-ISM Admin</title>')
  .replace('<script defer src="/admin/vendor/chart.umd.min.js"></script>', '')
  .replace('/assets/js/custom/analytics-admin-funnel-20261206.js', '/assets/js/custom/guide-leads-admin.js')
  .replace('class="nav-link active" aria-current="page" href="/admin/analytics.html"', 'class="nav-link" href="/admin/analytics.html"')
  .replace('<strong>Analytics</strong>', '<strong>Guide contacts</strong>');
const start = html.indexOf('<main id="main"');
const end = html.indexOf('</main>', start);
if (start < 0 || end < 0) throw new Error('Admin template has changed.');
html = html.slice(0, start) + `<main id="main" tabindex="-1"><div class="analytics-heading"><div><p class="eyebrow">OBI-ISM ADMINISTRATION</p><h1>Guide contacts</h1><p>People who requested the guide and separately chose to receive OBI-ISM updates.</p></div><button type="button" class="outline-button" id="leads-refresh">Refresh data</button></div><p class="analytics-note">Only contacts who opted in are listed. An unsubscribe applies to guide-related marketing; no campaign is sent automatically from this page.</p><div id="leads-error" role="alert" hidden></div><section class="panel analytics-panel"><h2>Contacts and preferences</h2><p>Most recent 500 contacts. Do not send promotional messages to unsubscribed contacts.</p><div class="analytics-scroll"><table><thead><tr><th>Name</th><th>Email</th><th>Source</th><th>Consented</th><th>Preference</th><th>Action</th></tr></thead><tbody id="leads-table"></tbody></table></div></section></main>` + html.slice(end + 7);
await writeFile(new URL('admin/guide-contacts.html', root), html);
