import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import worker from '../dashboard-worker.js';
import { analyticsSummary } from '../api/src/analytics.js';
import { dispatchMetaCapiPurchase, mayReportPurchase, saveOrderAttribution, saveMetaContext } from '../api/src/meta-capi.js';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('server advertising stays paused with a token and previously granted checkout consent', async t => {
  const db = database(); let calls = 0, background = false;
  t.mock.method(globalThis, 'fetch', () => { calls++; throw new Error('No server-side event may be sent'); });
  const env = { OBI_DB: db, META_CAPI_ACCESS_TOKEN: 'fixture', OBI_WAIT_UNTIL: () => { background = true; } };
  await saveOrderAttribution(env, 'order_allowed', 'self', { landing_page: 'sales', ad_consent: '1' });
  assert.equal(await saveMetaContext(env, 'order_allowed', 'Fixture browser'), false);
  assert.equal(await dispatchMetaCapiPurchase(env, { orderId: 'order_allowed', eventId: 'ord_' + 'a'.repeat(24), currency: 'NGN', value: 6995 }), false);
  assert.equal(calls, 0);
  assert.equal(background, false);
  assert.equal(db.raw.prepare("SELECT name FROM sqlite_master WHERE name='ad_conversion_context'").get(), undefined);
});
test('purchase events require checkout consent and do not replay old purchases', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-13T12:00:00Z') });
  const db = database(), env = { OBI_DB: db };
  await saveOrderAttribution(env, 'order_allowed', 'self', { landing_page: 'sales', ad_consent: '1' });
  await saveOrderAttribution(env, 'order_denied', 'self', { landing_page: 'sales', ad_consent: '0' });
  assert.equal(await mayReportPurchase(env, 'order_allowed', '2026-12-13T11:00:00Z'), true);
  assert.equal(await mayReportPurchase(env, 'order_denied', '2026-12-13T11:00:00Z'), false);
  assert.equal(await mayReportPurchase(env, 'order_missing', '2026-12-13T11:00:00Z'), false);
  assert.equal(await mayReportPurchase(env, 'order_allowed', '2026-12-10T11:00:00Z'), false);
  assert.equal(await mayReportPurchase(env, 'order_allowed', 'invalid'), false);
});

function database() {
  const raw = new DatabaseSync(':memory:');
  return {
    raw,
    exec: async (sql) => raw.exec(sql),
    prepare(sql) {
      const q = {
        args: [],
        bind(...args) { q.args = args; return q; },
        first: async () => raw.prepare(sql).get(...q.args) || null,
        all: async () => ({ results: raw.prepare(sql).all(...q.args) }),
        run: async () => ({ meta: { changes: Number(raw.prepare(sql).run(...q.args).changes) } }),
      };
      return q;
    },
    batch: async (items) => {
      const out = [];
      for (const item of items) out.push(await item.run());
      return out;
    },
  };
}

const request = (path, init = {}) => new Request('https://readobiism.com' + path, init);
const post = (path, body, extraHeaders = {}) =>
  request(path, {
    method: 'POST',
    headers: { origin: 'https://readobiism.com', 'content-type': 'application/json', ...extraHeaders },
    body: JSON.stringify(body),
  });

test('trust emails, clean URLs, sales visibility, and admin sidebar links are consistent', async () => {
  for (const file of ['gift-confirmation.html', 'redeem.html', 'delete-account.html']) {
    const html = await read(file);
    assert.equal(html.includes('sensei30002003@gmail.com'), false, `${file} must not expose personal Gmail`);
    assert.ok(html.includes('admin@readobiism.com'), `${file} should link admin@readobiism.com`);
  }
  const redeemHtml = await read('redeem.html');
  assert.match(redeemHtml, /id="password"/);
  assert.match(redeemHtml, /Choose a 5-digit password/);
  assert.match(redeemHtml, /const password = passwordInput\.value/);
  assert.match(redeemHtml, /code, email, password, device_token: deviceToken/);
  assert.match(redeemHtml, /obi-ism\.session-token/);
  assert.match(await read('gift-confirmation.html'), /5-digit reader password/);
  const redirects = await read('_redirects');
  assert.match(redirects, /\/sales\s+\/sales\.html\s+200/);
  assert.match(redirects, /\/guide\s+\/guide\.html\s+200/);
  const cleanUrl = await read('assets/js/custom/clean-url.js');
  assert.ok(cleanUrl.includes('"sales"') && cleanUrl.includes('"guide"'));

  const salesCss = await read('assets/css/custom/sales.css');
  assert.equal(salesCss.includes('#edition{display:none}'), false, 'sales.css must not hide #edition before pricing resolves');

  const guideHtml = await read('guide.html');
  assert.ok(guideHtml.includes('id="guide-form"') && guideHtml.includes('data-guide-source="guide"'));

  for (const adminFile of [
    'admin/ad-tracking.html', 'admin/analytics.html', 'admin/blog.html',
    'admin/guide-contacts.html', 'admin/newsletters.html', 'admin/reporting.html', 'admin/testimonials.html',
  ]) {
    const html = await read(adminFile);
    assert.ok(html.includes('/admin/guide-contacts.html'), `${adminFile} sidebar must link Guide contacts`);
  }
});

test('passive page-load quote failure does not pollute checkout_quote_failed telemetry', async () => {
  const source = await read('assets/js/custom/landing-checkout-funnel-20261206.js');
  const storage = () => {
    const map = new Map();
    return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
  };
  const elements = new Map();
  const events = [];
  const element = (id) => {
    if (!elements.has(id)) {
      elements.set(id, {
        value: '', hidden: false, disabled: false, textContent: '', innerHTML: '',
        events: {}, setAttribute() {}, addEventListener(k, f) { this.events[k] = f; },
        focus() {}, scrollIntoView() {}, replaceChildren() {}, append() {},
      });
    }
    return elements.get(id);
  };
  const absent = new Set(['hero-video', 'motion-control', 'preface-nav-link', 'account-link', 'edition-link', 'hero-book-link', 'signed-in-note', 'hero-price']);
  const document = { getElementById: (id) => (absent.has(id) ? null : element(id)), querySelector: () => null };
  const fetch = async (path) => {
    if (path.startsWith('/api/paystack/quote')) throw new Error('network blip');
    if (path === '/api/pricing') return { ok: true, json: async () => ({}) };
    if (path === '/api/features') return { ok: true, json: async () => ({ features: { single_purchase: true, gift_purchase: true } }) };
    if (path === '/api/account/access') return { ok: false, status: 401, json: async () => ({}) };
    throw new Error('Unexpected ' + path);
  };
  const window = { matchMedia: () => ({ matches: false }), OBI_API: { fetch }, OBI_ANALYTICS: { track: (e) => events.push(e) } };
  vm.runInNewContext(source, {
    window, document, location: { search: '', pathname: '/sales.html', hostname: 'readobiism.com', port: '' },
    navigator: {}, sessionStorage: storage(), localStorage: storage(), crypto: { getRandomValues: (b) => b },
    URL, URLSearchParams, Intl, Number, Boolean, String, JSON, console,
  });
  await new Promise((r) => setImmediate(r));
  assert.equal(events.includes('checkout_quote_failed'), false, 'passive page-load error must not fire checkout_quote_failed');

  element('purchase-email').value = 'reader@example.com';
  await element('buy-edition').events.click();
  await new Promise((r) => setImmediate(r));
  assert.equal(events.includes('checkout_quote_failed'), true, 'active buy-click quote failure must still record checkout_quote_failed');
});

test('ad-tracking emits consent-gated Lead, ViewContent, and deduplicated Purchase + Google conversion', async () => {
  const source = await read('assets/js/custom/ad-tracking-20261206.js');
  const storage = new Map([['obi-ism.marketing-consent', 'yes']]);
  const fbqCalls = [];
  const gtagCalls = [];
  const appended = [];
  const window = {
    dataLayer: [],
    fbq: (...args) => fbqCalls.push(args),
    gtag: (...args) => gtagCalls.push(args),
  };
  const document = {
    currentScript: { dataset: { noBanner: '1' } },
    readyState: 'complete',
    head: { append: (el) => appended.push(el) },
    body: { append() {} },
    getElementById: () => null,
    createElement: (tag) => ({ tag }),
    addEventListener() {},
  };
  const fetch = async (path) => {
    if (path === '/api/ad-config') {
      return { ok: true, json: async () => ({ metaPixel: '1186883053238715', googleId: 'AW-123456789', googlePurchaseLabel: 'buy_lbl_1' }) };
    }
    throw new Error('Unexpected ' + path);
  };
  vm.runInNewContext(source, {
    window, document, navigator: {},
    localStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)) },
    fetch, setTimeout, clearTimeout, Date, Number, String, Boolean, Object, Array, RegExp, console,
  });
  // Trigger purchase before /api/ad-config resolves to verify pending event queue works cleanly.
  const orderEvent = { eventId: 'ord_' + 'a'.repeat(24), currency: 'NGN', value: 6995 };
  window.OBI_META.track('guide_signup');
  window.OBI_META.track('preface_view');
  window.OBI_META.track('purchase_confirmed', orderEvent);
  await new Promise((r) => setImmediate(r));

  assert.ok(fbqCalls.some((c) => c[0] === 'track' && c[1] === 'Lead'));
  assert.ok(fbqCalls.some((c) => c[0] === 'track' && c[1] === 'ViewContent'));
  const purchaseMeta = fbqCalls.filter((c) => c[0] === 'track' && c[1] === 'Purchase');
  assert.equal(purchaseMeta.length, 1);
  assert.equal(purchaseMeta[0][3]?.eventID, orderEvent.eventId);
  const googleConv = window.dataLayer.map((entry) => Array.from(entry)).filter((c) => c[0] === 'event' && c[1] === 'conversion');
  assert.equal(googleConv.length, 1);
  assert.equal(googleConv[0][2].send_to, 'AW-123456789/buy_lbl_1');

  // Repeating purchase_confirmed with the same eventId must deduplicate.
  window.OBI_META.track('purchase_confirmed', orderEvent);
  assert.equal(fbqCalls.filter((c) => c[0] === 'track' && c[1] === 'Purchase').length, 1);
});

test('Stripe checkout preserves /sales cancel_url and analytics records attribution + activations', async () => {
  const db = database();
  const env = {
    OBI_DB: db,
    OBI_STRIPE_SECRET_KEY: 'sk_test_mock_key',
    OBI_PUBLIC_APP_URL: 'https://readobiism.com',
  };
  // Register and sign in a reader account so checkout succeeds.
  const reg = await worker.fetch(post('/api/account/register', { email: 'buyer@example.test', password: '12345' }), env);
  assert.equal(reg.status, 200);
  const cookie = reg.headers.get('set-cookie').split(';')[0];

  const origFetch = globalThis.fetch;
  let stripeForm = '';
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('https://api.stripe.com/v1/checkout/sessions')) {
      stripeForm = String(init.body);
      return new Response(JSON.stringify({ id: 'cs_live_' + 'x'.repeat(24), url: 'https://checkout.stripe.com/c/pay/test' }), { status: 200 });
    }
    return origFetch(url, init);
  };
  try {
    const res = await worker.fetch(
      post('/api/checkout', {
        email: 'buyer@example.test',
        device_token: 'A'.repeat(48),
        currency: 'USD',
        return_page: '/sales',
        attribution: { landing_page: 'sales', source: 'meta', campaign: 'success_angle_1', content: 'ad_a' },
        ad_consent: true,
      }, { cookie }),
      env,
    );
    assert.equal(res.status, 200);
    const params = new URLSearchParams(stripeForm);
    assert.equal(params.get('cancel_url'), 'https://readobiism.com/sales?purchase=cancelled#edition');
    assert.equal(params.get('metadata[landing_page]'), 'sales');
    assert.equal(params.get('metadata[utm_campaign]'), 'success_angle_1');
    assert.equal(params.get('metadata[ad_consent]'), '1');
    const protectedRes = await worker.fetch(
      post('/api/checkout', {
        email: 'buyer@example.test', device_token: 'A'.repeat(48), currency: 'USD',
        attribution: { landing_page: 'sales', source: 'meta', campaign: 'success_angle_1' }, ad_consent: true,
      }, { cookie, 'sec-gpc': '1' }), env,
    );
    assert.equal(protectedRes.status, 200);
    const protectedParams = new URLSearchParams(stripeForm);
    assert.equal(protectedParams.get('metadata[ad_consent]'), null);
    assert.equal(protectedParams.get('metadata[utm_campaign]'), null);
    const stalePrice = await worker.fetch(post('/api/checkout', {
      email: 'buyer@example.test', device_token: 'A'.repeat(48), currency: 'USD', quoted_unit_minor: 1,
    }, { cookie }), env);
    assert.equal(stalePrice.status, 409);
    assert.equal((await stalePrice.json()).code, 'price_changed');
  } finally {
    globalThis.fetch = origFetch;
  }

  // Test analyticsSummary includes orderBreakdown, activations, and orderAttribution cleanly.
  const todayIso = new Date().toISOString();
  db.raw.exec(`
    INSERT INTO purchases (checkout_session_id, payment_intent_id, purchaser_email, amount_cents, currency, product_sku, status, granted_at)
    VALUES ('obi_live_order_1', 'pi_1', 'buyer@example.test', 699500, 'NGN', 'obi-ism-digital', 'active', '${todayIso}');
    INSERT INTO order_attribution (order_id, order_kind, landing_page, source, campaign, content, ad_consent, created_at)
    VALUES ('obi_live_order_1', 'self', 'sales', 'meta', 'success_angle_1', 'ad_a', 1, '${todayIso}');
    INSERT INTO reader_activations (checkout_session_id, activated_at)
    VALUES ('obi_live_order_1', '${todayIso}');
  `);
  const summary = await (await analyticsSummary(env)).json();
  assert.equal(summary.activations.paidSingle, 1);
  assert.equal(summary.activations.activatedSingle, 1);
  assert.equal(summary.orderBreakdown[0].kind, 'self');
  assert.equal(summary.orderAttribution[0].landing_page, 'sales');
  assert.equal(summary.orderAttribution[0].campaign, 'success_angle_1');
});

test('guide follow-up campaigns suppress active buyers and honor per-delivery unsubscribe', async (t) => {
  const db = database();
  db.raw.exec(`
    CREATE TABLE request_limits(bucket TEXT PRIMARY KEY, window_start INTEGER NOT NULL, count INTEGER NOT NULL);
    CREATE TABLE purchases(checkout_session_id TEXT PRIMARY KEY, purchaser_email TEXT, amount_cents INTEGER NOT NULL, status TEXT NOT NULL, granted_at TEXT NOT NULL);
    INSERT INTO purchases VALUES ('obi_buyer_1', 'buyer@example.test', 699500, 'active', '2026-12-12T00:00:00Z');
  `);
  const env = {
    OBI_DB: db,
    OBI_ADMIN_EMAIL: 'admin@example.test',
    OBI_ADMIN_PASSWORD: 'a'.repeat(32),
    RESEND_API_KEY: 're_test',
    ACCOUNT_FROM_EMAIL: 'hello@example.test',
  };
  const sentEmails = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    sentEmails.push(JSON.parse(options.body));
    return new Response(JSON.stringify({ id: 'email_' + sentEmails.length }), { status: 200 });
  });

  // Two opted-in leads: one is already an active buyer, one has not bought yet.
  await worker.fetch(post('/api/guide/request', { email: 'buyer@example.test', name: 'Buyer', marketing: true, source: 'sales' }), env);
  await worker.fetch(post('/api/guide/request', { email: 'prospect@example.test', name: 'Prospect', marketing: true, source: 'guide' }), env);
  assert.equal(sentEmails.length, 2);

  const login = await worker.fetch(post('/api/admin/login', { email: env.OBI_ADMIN_EMAIL, password: env.OBI_ADMIN_PASSWORD }), env);
  const cookie = login.headers.get('set-cookie').split(';')[0];

  const campaignBody = {
    action: 'queue_campaign',
    requestId: 'a'.repeat(32),
    preset: 'day2',
    subject: 'Why shortcuts cost more later',
    message: 'Short insight from OBI-ISM.',
    ctaLabel: 'GET THE EDITION',
    ctaUrl: '/sales#edition',
  };
  const queueRes = await worker.fetch(post('/api/admin/guide-leads', campaignBody, { cookie }), env);
  assert.equal(queueRes.status, 201);
  const queued = await queueRes.json();
  assert.equal(queued.queued, 1);
  assert.equal(queued.skippedBuyers, 1);
  const retry = await worker.fetch(post('/api/admin/guide-leads', campaignBody, { cookie }), env);
  assert.equal((await retry.json()).id, queued.id);
  const changed = await worker.fetch(post('/api/admin/guide-leads', { ...campaignBody, message: 'Changed message' }, { cookie }), env);
  assert.equal(changed.status, 409);

  const sendRes = await worker.fetch(post('/api/admin/guide-leads', { action: 'process_queue' }, { cookie }), env);
  assert.equal(sendRes.status, 200);
  const sendBody = await sendRes.json();
  assert.equal(sendBody.sent, 1);
  assert.equal(sentEmails.length, 3);
  assert.deepEqual(sentEmails[2].to, ['prospect@example.test']);

  // Verify per-delivery unsubscribe token marks the lead unsubscribed.
  const deliveryToken = sentEmails[2].text.match(/token=([a-f0-9]{64})/)[1];
  const unsubRes = await worker.fetch(post('/api/guide/unsubscribe', { token: deliveryToken }), env);
  assert.equal(unsubRes.status, 200);
  const row = db.raw.prepare("SELECT unsubscribed_at FROM guide_leads WHERE email='prospect@example.test'").get();
  assert.ok(row.unsubscribed_at);
});
