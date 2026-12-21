import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const storage = () => {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: key => values.delete(key) };
};

test('Paystack return retries confirmation and activates the verified reference, or returns a failed attempt to checkout', async () => {
  const source = await readFile(new URL('../../assets/js/custom/paystack-return.js', import.meta.url), 'utf8');
  for (const [status, gift, expected] of [
    ['paid', false, '/reader?session_id=obi_abcdefghijklmnop'],
    ['paid', true, '/gift-confirmation?session_id=obi_abcdefghijklmnop'],
    ['failed', false, '/checkout?purchase=cancelled'],
  ]) {
    const elements = new Map();
    const document = { getElementById(id) {
      if (!elements.has(id)) elements.set(id, { showModal() {}, addEventListener(name, fn) { this[name] = fn; }, focus() {}, reportValidity() { return true; } });
      return elements.get(id);
    } };
    const responses = [{ status: 'unconfirmed' }, { status, gift, activationMode: 'register', email: 'buyer@example.test' }];
    const localStorage = storage();
    localStorage.setItem('obi-ism.reader-device.obi_abcdefghijklmnop', 'checkout-token');
    const location = { search: '?session_id=obi_abcdefghijklmnop', replace(url) { this.destination = url; } };
    const fetch = async (path, options) => {
      if (path === '/api/account/register') {
        assert.deepEqual(JSON.parse(options.body), { activation_reference: 'obi_abcdefghijklmnop', email: 'buyer@example.test', device_token: 'checkout-token', password: '01234567' });
        return Response.json({ access: true, verificationRequired: false });
      }
      assert.equal(path, '/api/paystack/status');
      assert.deepEqual(JSON.parse(options.body), { reference: 'obi_abcdefghijklmnop', device_token: 'checkout-token' });
      return Response.json(responses.shift());
    };
    vm.runInNewContext(source, { window: { OBI_API: { fetch } }, document, location, URLSearchParams, AbortSignal, localStorage });
    await new Promise(resolve => setImmediate(resolve));
    const action = elements.get('action');
    assert.equal(action.textContent, 'Check payment again');
    await action.onclick();
    assert.equal(action.textContent, status === 'failed' ? 'Return to checkout' : gift ? 'VIEW GIFT DETAILS' : 'ACTIVATE MY EDITION');
    if (status === 'failed') assert.equal(elements.get('title').textContent, 'Payment unsuccessful');
    action.onclick();
    if (status === 'paid' && !gift) {
      assert.equal(elements.get('activation').hidden, false);
      assert.equal(elements.get('reader-email').value, 'buyer@example.test');
      assert.equal(elements.get('reader-email').readOnly, true);
      elements.get('reader-password').value = '01234567';
      await elements.get('activation').submit({ preventDefault() {} });
    }
    assert.equal(location.destination, expected);
  }
});

async function checkoutHarness({ quoteFails = false, fee = 0 } = {}) {
  const source = await readFile(new URL('../../assets/js/custom/landing-checkout-funnel-20261206.js', import.meta.url), 'utf8');
  const sessionStorage = storage(), localStorage = storage(), elements = new Map(), requests = [], events = [];
  function element(id) {
    if (!elements.has(id)) elements.set(id, { value: '', hidden: false, disabled: false, textContent: '', innerHTML: '', events: {}, setAttribute() {}, addEventListener(name, fn) { this.events[name] = fn; }, focus() {}, scrollIntoView() {}, replaceChildren() {}, append() {} });
    return elements.get(id);
  }
  const absent = new Set(['hero-video', 'motion-control', 'preface-nav-link', 'account-link', 'edition-link', 'hero-book-link', 'signed-in-note', 'hero-price']);
  const document = { getElementById: id => absent.has(id) ? null : element(id), querySelector: () => null, createElement: () => element('created') };
  const fetch = async (path, options = {}) => {
    if (path.startsWith('/api/paystack/quote')) {
      if (quoteFails) throw new Error('simulated quote endpoint outage');
      return { ok: true, json: async () => ({ total_minor: 699500 + fee, subtotal_minor: 699500, fee_minor: fee, unit_minor: 699500 }) };
    }
    if (path === '/api/pricing') return { ok: true, json: async () => ({ NGN: { amount: 6995, minor: 699500, formatted: '₦6,995' }, USD: { amount: 9.99, minor: 999, formatted: '$9.99' }, accessDays: 365 }) };
    if (path === '/api/features') return { ok: true, json: async () => ({ features: { single_purchase: true, gift_purchase: true } }) };
    if (path === '/api/account/access') return { ok: false, status: 401, json: async () => ({ authenticated: false }) };
    if (path === '/api/checkout') {
      requests.push(JSON.parse(options.body));
      return { ok: true, json: async () => ({ url: 'https://checkout.paystack.com/test', sessionId: 'obi_abcdefghijklmnop' }) };
    }
    throw new Error(`Unexpected endpoint ${path}`);
  };
  const location = { search: '', pathname: '/sales', hostname: 'readobiism.com', port: '', assign(value) { this.assigned = value; } };
  const window = { matchMedia: () => ({ matches: false }), OBI_API: { fetch }, OBI_ANALYTICS: { track: event => events.push(event) } };
  vm.runInNewContext(source, { window, document, location, navigator: {}, sessionStorage, localStorage, crypto: { getRandomValues: bytes => bytes }, URL, URLSearchParams, Intl, Number, Boolean, String, JSON, console });
  await new Promise(resolve => setImmediate(resolve));
  element('purchase-email').value = 'guest@example.test';
  element('purchase-phone').value = '+2348012345678';
  await element('buy-edition').events.click();
  await new Promise(resolve => setImmediate(resolve));
  return { requests, events, location, elements };
}

test('guest starts Paystack checkout with only the receipt email and no account redirect', async () => {
  const result = await checkoutHarness();
  assert.equal(result.requests.length, 1);
  assert.equal(result.requests[0].email, 'guest@example.test');
  assert.equal('quoted_total_minor' in result.requests[0], true);
  assert.equal(result.location.assigned, 'https://checkout.paystack.com/test');
  assert.ok(result.events.includes('checkout_details_completed'));
  assert.ok(result.events.includes('payment_handoff'));
});

test('Paystack quote endpoint outage does not block secure checkout or let the browser set the amount', async () => {
  const result = await checkoutHarness({ quoteFails: true });
  assert.equal(result.requests.length, 1);
  assert.equal(result.requests[0].email, 'guest@example.test');
  assert.equal('quoted_total_minor' in result.requests[0], false);
  assert.equal(result.location.assigned, 'https://checkout.paystack.com/test');
  assert.ok(result.events.includes('checkout_quote_failed'));
});
