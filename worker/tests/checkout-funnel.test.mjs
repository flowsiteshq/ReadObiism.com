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
        assert.deepEqual(JSON.parse(options.body), { activation_reference: 'obi_abcdefghijklmnop', email: 'buyer@example.test', device_token: 'checkout-token', password: '01234' });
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
      elements.get('reader-password').value = '01234';
      await elements.get('activation').submit({ preventDefault() {} });
    }
    assert.equal(location.destination, expected);
  }
});

const pendingPayment = () => ({
  reference: 'obi_abcdefghijklmnop',
  accessCode: 'acc_resume_12345',
  url: 'https://checkout.paystack.com/test',
  savedAt: Date.now(),
  mode: 'self',
  currency: 'NGN',
  email: 'guest@example.test',
  phone: '+2348012345678',
  readerName: '',
  giftName: '',
  giftEmail: '',
  giftMessage: '',
});

async function checkoutHarness({ quoteFails = false, fee = 0, accessCode = 'acc_test_12345', modalOpenFails = false, pending = null, statusResponses = [], skipClick = false, method = 'card' } = {}) {
  const source = await readFile(new URL('../../assets/js/custom/landing-checkout-funnel-20261206.js', import.meta.url), 'utf8');
  const sessionStorage = storage(), localStorage = storage(), elements = new Map(), requests = [], statusRequests = [], events = [], documentEvents = {};
  let modal = null;
  const guide = {
    method,
    stages: [],
    availability: [],
    changeHandler: null,
    choose(value) {
      this.method = value === 'bank' ? 'bank' : 'card';
      this.changeHandler?.(this.method);
    },
  };
  function element(id) {
    if (!elements.has(id)) elements.set(id, { value: '', hidden: false, disabled: false, textContent: '', innerHTML: '', events: {}, setAttribute() {}, addEventListener(name, fn) { this.events[name] = fn; }, focus() {}, scrollIntoView() {}, replaceChildren() {}, append() {} });
    return elements.get(id);
  }
  const absent = new Set(['hero-video', 'motion-control', 'preface-nav-link', 'account-link', 'edition-link', 'hero-book-link', 'signed-in-note', 'hero-price']);
  const document = {
    getElementById: id => absent.has(id) ? null : element(id),
    querySelector: () => null,
    createElement: () => element('created'),
    hidden: false,
    addEventListener(name, fn) { (documentEvents[name] ||= []).push(fn); },
  };
  const fetch = async (path, options = {}) => {
    if (path.startsWith('/api/paystack/quote')) {
      if (quoteFails) throw new Error('simulated quote endpoint outage');
      return { ok: true, json: async () => ({ total_minor: 699500 + fee, subtotal_minor: 699500, fee_minor: fee, unit_minor: 699500 }) };
    }
    if (path === '/api/paystack/status') {
      statusRequests.push(JSON.parse(options.body));
      return { ok: true, json: async () => statusResponses.shift() || { status: 'unconfirmed' } };
    }
    if (path === '/api/pricing') return { ok: true, json: async () => ({ NGN: { amount: 6995, minor: 699500, formatted: '₦6,995' }, USD: { amount: 9.99, minor: 999, formatted: '$9.99' }, accessDays: 365 }) };
    if (path === '/api/features') return { ok: true, json: async () => ({ features: { single_purchase: true, gift_purchase: true } }) };
    if (path === '/api/account/access') return { ok: false, status: 401, json: async () => ({ authenticated: false }) };
    if (path === '/api/checkout') {
      requests.push(JSON.parse(options.body));
      return { ok: true, json: async () => ({ url: 'https://checkout.paystack.com/test', sessionId: 'obi_abcdefghijklmnop', provider: 'paystack', currency: 'NGN', accessCode }) };
    }
    throw new Error(`Unexpected endpoint ${path}`);
  };
  const location = { search: '', pathname: '/sales', hostname: 'readobiism.com', port: '', assign(value) { this.assigned = value; } };
  const window = {
    matchMedia: () => ({ matches: false }),
    OBI_API: { fetch },
    OBI_ANALYTICS: { track: event => events.push(event) },
    OBI_CHECKOUT_GUIDE: {
      getMethod: () => guide.method,
      setMethod: value => { guide.method = value === 'bank' ? 'bank' : 'card'; },
      setStage: stage => guide.stages.push(stage),
      setAvailable: value => guide.availability.push(value),
      onMethodChange: handler => { guide.changeHandler = handler; },
    },
    OBI_PAYSTACK_INLINE: {
      load: async () => function PaystackPop() {},
      open: async (code, callbacks) => {
        if (modalOpenFails) throw new Error('simulated SDK outage');
        modal = { accessCode: code, callbacks };
        return {};
      },
    },
  };
  if (pending) localStorage.setItem('obi-ism.pending-paystack', JSON.stringify(pending));
  localStorage.setItem('obi-ism.account-device', 'device-token');
  vm.runInNewContext(source, { window, document, location, navigator: {}, sessionStorage, localStorage, crypto: { getRandomValues: bytes => bytes }, URL, URLSearchParams, Intl, Number, Boolean, String, JSON, console });
  await new Promise(resolve => setImmediate(resolve));
  if (skipClick) return { requests, statusRequests, events, location, elements, guide, get modal() { return modal; }, documentEvents, localStorage };
  element('purchase-email').value = 'guest@example.test';
  element('purchase-phone').value = '+2348012345678';
  await element('buy-edition').events.click();
  await new Promise(resolve => setImmediate(resolve));
  return { requests, statusRequests, events, location, elements, guide, get modal() { return modal; }, documentEvents, localStorage };
}

test('guest starts Paystack checkout in an inline modal with only the receipt email and no account redirect', async () => {
  const result = await checkoutHarness();
  assert.equal(result.requests.length, 1);
  assert.equal(result.requests[0].email, 'guest@example.test');
  assert.equal(result.requests[0].payment_method, 'card');
  assert.equal('quoted_total_minor' in result.requests[0], true);
  assert.equal(result.modal?.accessCode, 'acc_test_12345');
  assert.equal(result.location.assigned, undefined);
  assert.ok(result.events.includes('checkout_details_completed'));
  assert.ok(result.events.includes('payment_handoff'));
  assert.ok(result.guide.stages.includes('preparing'));
});

test('bank transfer choice steers Paystack to bank transfer and shows waiting process guidance', async () => {
  const result = await checkoutHarness({ method: 'bank' });
  assert.equal(result.requests.length, 1);
  assert.equal(result.requests[0].payment_method, 'bank_transfer');
  result.modal.callbacks.onLoad();
  assert.match(result.elements.get('purchase-status').textContent, /Bank transfer is open in the secure Paystack window/);
  assert.ok(result.guide.stages.includes('modal'));
  result.modal.callbacks.onBankTransferConfirmationPending();
  assert.match(result.elements.get('purchase-status').textContent, /bank transfer/);
  assert.match(result.elements.get('buy-edition').innerHTML, /WAITING FOR PAYMENT/);
  assert.ok(result.guide.stages.includes('bank-pending'));
});

test('changing payment method after an interrupted attempt clears pending and starts the chosen method fresh', async () => {
  const result = await checkoutHarness({ pending: pendingPayment(), statusResponses: [{ status: 'unconfirmed' }], skipClick: true });
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  assert.match(result.elements.get('buy-edition').innerHTML, /RESUME PAYMENT/);
  result.guide.choose('bank');
  assert.equal(result.localStorage.getItem('obi-ism.pending-paystack'), null);
  assert.match(result.elements.get('buy-edition').innerHTML, /GET A COPY/);
  result.elements.get('purchase-email').value = 'guest@example.test';
  result.elements.get('purchase-phone').value = '+2348012345678';
  await result.elements.get('buy-edition').events.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(result.requests.length, 1);
  assert.equal(result.requests[0].payment_method, 'bank_transfer');
  assert.equal(result.modal?.accessCode, 'acc_test_12345');
});

test('cancelling Paystack modal stays on checkout with details saved and no payment-return redirect', async () => {
  const result = await checkoutHarness();
  result.modal.callbacks.onLoad();
  assert.match(result.elements.get('purchase-status').textContent, /secure Paystack window/);
  result.modal.callbacks.onCancel();
  assert.equal(result.location.assigned, undefined);
  assert.match(result.elements.get('purchase-status').textContent, /Payment was not completed/);
  assert.equal(result.elements.get('buy-edition').disabled, false);
  assert.ok(result.events.includes('checkout_modal_cancelled'));
});

test('successful Paystack modal payment moves to the activation reference', async () => {
  const result = await checkoutHarness();
  result.modal.callbacks.onSuccess({ reference: 'obi_abcdefghijklmnop' });
  assert.equal(result.location.assigned, '/payment-return?session_id=obi_abcdefghijklmnop');
  assert.ok(result.events.includes('payment_success'));
});

test('Paystack modal load failure falls back to the validated hosted checkout', async () => {
  const result = await checkoutHarness({ modalOpenFails: true });
  assert.equal(result.location.assigned, 'https://checkout.paystack.com/test');
  assert.ok(result.events.includes('payment_modal_fallback'));
});

test('Paystack quote endpoint outage does not block secure checkout or let the browser set the amount', async () => {
  const result = await checkoutHarness({ quoteFails: true });
  assert.equal(result.requests.length, 1);
  assert.equal(result.requests[0].email, 'guest@example.test');
  assert.equal('quoted_total_minor' in result.requests[0], false);
  assert.equal(result.modal?.accessCode, 'acc_test_12345');
  assert.equal(result.location.assigned, undefined);
  assert.ok(result.events.includes('checkout_quote_failed'));
});

test('returning from a bank app checks the pending Paystack reference and continues to activation when paid', async () => {
  const result = await checkoutHarness({ statusResponses: [{ status: 'paid', activationMode: 'register', email: 'guest@example.test' }] });
  result.modal.callbacks.onBankTransferConfirmationPending();
  assert.match(result.elements.get('purchase-status').textContent, /bank transfer/);
  assert.match(result.elements.get('buy-edition').innerHTML, /WAITING FOR PAYMENT/);
  result.documentEvents.visibilitychange.forEach(fn => fn());
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(result.statusRequests.length, 1);
  assert.deepEqual(result.statusRequests[0], { reference: 'obi_abcdefghijklmnop', device_token: 'device-token' });
  assert.equal(result.location.assigned, '/payment-return?session_id=obi_abcdefghijklmnop');
});

test('reloading checkout after an interrupted Paystack modal offers resume without creating a duplicate attempt', async () => {
  const result = await checkoutHarness({ pending: pendingPayment(), statusResponses: [{ status: 'unconfirmed' }], skipClick: true });
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(result.statusRequests.length, 1);
  assert.equal(result.location.assigned, undefined);
  assert.equal(result.elements.get('buy-edition').disabled, false);
  assert.match(result.elements.get('buy-edition').innerHTML, /RESUME PAYMENT/);
  assert.match(result.elements.get('purchase-status').textContent, /interrupted/);
  await result.elements.get('buy-edition').events.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(result.requests.length, 0);
  assert.equal(result.modal?.accessCode, 'acc_resume_12345');
});

test('reloading checkout after a completed bank payment recovers the paid activation without reopening Paystack', async () => {
  const result = await checkoutHarness({ pending: pendingPayment(), statusResponses: [{ status: 'paid', activationMode: 'register', email: 'guest@example.test' }], skipClick: true });
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(result.location.assigned, '/payment-return?session_id=obi_abcdefghijklmnop');
  assert.equal(result.modal, null);
  assert.equal(result.requests.length, 0);
});
