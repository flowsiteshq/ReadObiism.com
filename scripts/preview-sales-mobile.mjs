// A read-only mobile viewport check using the locally installed Microsoft Edge.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
let transferEnabled = true;
let signedIn = false;
const mock = createServer((request, response) => {
  response.setHeader('access-control-allow-origin', 'http://127.0.0.1:18080');
  response.setHeader('access-control-allow-credentials', 'true');
  response.setHeader('access-control-allow-headers', 'content-type, authorization');
  response.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
  response.setHeader('content-type', 'application/json');
  if (request.method === 'OPTIONS') return response.end('{}');
  const routes = {
    '/api/pricing': { NGN: { amount: 6995, formatted: '₦6,995' }, USD: { amount: 9.99, formatted: '$9.99' }, accessDays: 365, transferFreeDays: 3 },
    '/api/paystack/quote?quantity=1': { unit_minor: 699500, subtotal_minor: 699500, fee_minor: 0, total_minor: 699500 },
    '/api/features': { features: { single_purchase: true, gift_purchase: true, device_transfer: transferEnabled } },
    '/api/account/access': signedIn ? { authenticated: true, email: 'reader@example.test', access: false } : { authenticated: false },
    '/api/account/newsletter': request.method === 'POST' ? { subscribed: true } : { email: 'reader@example.test', subscribed: false, emailVerified: true },
  };
  response.end(JSON.stringify(routes[request.url] || {}));
});
await new Promise((resolve, reject) => mock.once('error', reject).listen(5514, '127.0.0.1', resolve));
const profile = await mkdtemp(join(tmpdir(), 'obi-sales-edge-'));
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', '--disable-gpu', '--remote-debugging-port=0', '--remote-allow-origins=*', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore', windowsHide: true });
try {
  let port;
  for (let i = 0; i < 50; i++) {
    try { port = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; }
    catch { await new Promise(resolve => setTimeout(resolve, 100)); }
  }
  if (!port) throw new Error('Could not start Edge.');
  const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const socket = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let next = 0; const pending = new Map();
  socket.onmessage = event => { const message = JSON.parse(event.data); if (message.id && pending.has(message.id)) { const { resolve, reject } = pending.get(message.id); pending.delete(message.id); message.error ? reject(new Error(message.error.message)) : resolve(message.result); } };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++next; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); });
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await send('Page.enable');
  await send('Page.navigate', { url: 'http://127.0.0.1:18080/sales.html' });
  await new Promise(resolve => setTimeout(resolve, 2200));
  const metrics = await send('Runtime.evaluate', { expression: `(() => {
    const before={viewport:innerWidth,document:document.documentElement.scrollWidth,hero:document.querySelector('.sales-hero').scrollWidth,priceReady:document.body.classList.contains('sales-price-ready'),anonymousNoteHidden:document.getElementById('signed-in-note').hidden,heroPrice:document.getElementById('sales-hero-price').textContent,transfer:document.getElementById('sales-transfer-status').textContent};
    document.getElementById('currency-usd').click();document.getElementById('mode-gift').click();
    return JSON.stringify({...before,currency:document.getElementById('currency-usd').getAttribute('aria-pressed'),gift:!document.getElementById('gift-fields').hidden,price:document.getElementById('purchase-price').textContent});
  })()`, returnByValue: true });
  const result = JSON.parse(metrics.result.value); console.log(result);
  if (result.viewport !== result.document || !result.priceReady || !result.anonymousNoteHidden || !result.heroPrice.includes('6,995') || !result.transfer.includes('3 days') || result.currency !== 'true' || !result.gift || result.price !== '$9.99') throw new Error('Mobile checkout preview failed.');
  const screenshot = await send('Page.captureScreenshot', { format: 'png' });
  const path = join(tmpdir(), 'obi-sales-mobile-real.png'); await writeFile(path, Buffer.from(screenshot.data, 'base64')); console.log(path);
  transferEnabled = false;
  await send('Page.navigate', { url: 'http://127.0.0.1:18080/sales.html' });
  await new Promise(resolve => setTimeout(resolve, 1000));
  const disabled = await send('Runtime.evaluate', { expression: 'document.getElementById("sales-transfer-status").textContent', returnByValue: true });
  if (!disabled.result.value.includes('currently unavailable')) throw new Error('Disabled transfer setting was not reflected.');
  console.log('Disabled transfer setting displayed correctly.');
  signedIn = true;
  await send('Page.navigate', { url: 'http://127.0.0.1:18080/security.html' });
  await new Promise(resolve => setTimeout(resolve, 1200));
  const preferences = await send('Runtime.evaluate', { expression: `(() => { const section=document.getElementById('newsletter-preferences'); section.scrollIntoView(); return JSON.stringify({visible:!section.hidden,width:document.documentElement.scrollWidth,button:document.getElementById('newsletter-toggle').textContent}); })()`, returnByValue: true });
  const preferenceResult = JSON.parse(preferences.result.value);
  if (!preferenceResult.visible || preferenceResult.width !== 390 || !preferenceResult.button.includes('SUBSCRIBE')) throw new Error('Mobile newsletter preferences preview failed.');
  const securityShot = await send('Page.captureScreenshot', { format: 'png' });
  const securityPath = join(tmpdir(), 'obi-newsletter-mobile.png'); await writeFile(securityPath, Buffer.from(securityShot.data, 'base64')); console.log(securityPath);
  await send('Runtime.evaluate', { expression: 'document.getElementById("newsletter-toggle").click()' });
  await new Promise(resolve => setTimeout(resolve, 300));
  const subscribed = await send('Runtime.evaluate', { expression: 'document.getElementById("newsletter-toggle").textContent', returnByValue: true });
  if (!subscribed.result.value.includes('UNSUBSCRIBE')) throw new Error('Newsletter preference did not update.');
  socket.close();
} finally { edge.kill(); mock.close(); }
