import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

async function helperContext() {
  const source = await readFile(new URL('../../assets/js/custom/paystack-inline-20261221.js', import.meta.url), 'utf8');
  const appended = [];
  const created = [];
  const window = {};
  const document = {
    querySelector: () => null,
    createElement: () => {
      const script = {
        dataset: {},
        listeners: {},
        removed: false,
        addEventListener(name, fn) { this.listeners[name] = fn; },
        remove() { this.removed = true; },
      };
      created.push(script);
      return script;
    },
    head: { appendChild(node) { appended.push(node); } },
  };
  vm.runInNewContext(source, { window, document });
  return { window, appended, created };
}

test('Paystack Inline helper loads the v2 SDK and resumes transactions with access codes', async () => {
  const { window, appended, created } = await helperContext();
  assert.equal(window.OBI_PAYSTACK_INLINE.sdkUrl, 'https://js.paystack.co/v2/inline.js');
  const loading = window.OBI_PAYSTACK_INLINE.load();
  assert.equal(appended.length, 1);
  assert.equal(appended[0], created[0]);
  assert.equal(appended[0].src, 'https://js.paystack.co/v2/inline.js');
  assert.equal(appended[0].async, true);
  assert.equal(appended[0].dataset.obiPaystackInline, '1');
  window.PaystackPop = class PaystackPop {
    constructor() { window.instance = this; }
    resumeTransaction(code, callbacks) {
      this.code = code;
      this.callbacks = callbacks;
      return { reference: 'obi_abcdefghijklmnop' };
    }
  };
  created[0].listeners.load();
  assert.equal(await loading, window.PaystackPop);
  assert.equal(await window.OBI_PAYSTACK_INLINE.load(), window.PaystackPop);
  assert.equal(appended.length, 1);
  const callbacks = { onSuccess() {}, onCancel() {} };
  const result = await window.OBI_PAYSTACK_INLINE.open('acc_test_12345', callbacks);
  assert.equal(window.instance.code, 'acc_test_12345');
  assert.equal(window.instance.callbacks, callbacks);
  assert.equal(result.reference, 'obi_abcdefghijklmnop');
});

test('Paystack Inline helper rejects invalid access codes and allows retrying a failed script load', async () => {
  const { window, created } = await helperContext();
  await assert.rejects(() => window.OBI_PAYSTACK_INLINE.open('bad'), /session is missing/i);
  const first = window.OBI_PAYSTACK_INLINE.load();
  first.catch(() => {});
  created[0].listeners.error();
  await assert.rejects(() => first, /could not load/i);
  assert.equal(created[0].removed, true);
  const second = window.OBI_PAYSTACK_INLINE.load();
  assert.equal(created.length, 2);
  window.PaystackPop = class PaystackPop {};
  created[1].listeners.load();
  assert.equal(await second, window.PaystackPop);
});

test('checkout, landing and sales pages preload the shared Paystack modal helper', async () => {
  for (const file of ['index.html', 'sales.html', 'checkout.html']) {
    const html = await readFile(new URL(`../../${file}`, import.meta.url), 'utf8');
    const helperAt = html.indexOf('paystack-inline-20261221.js?v=20261221-paystack-modal');
    const funnelAt = html.indexOf('landing-checkout-funnel-20261206.js?v=20261222-payment-guide');
    assert.ok(helperAt >= 0, `${file} must load the Paystack modal helper`);
    assert.ok(funnelAt > helperAt, `${file} must load the helper before checkout funnel`);
    assert.ok(!html.includes('landing-checkout-funnel-20261206.js?v=20261221-payment-password'), `${file} must bust the old funnel cache`);
    if (file !== 'index.html') {
      const guideAt = html.indexOf('checkout-payment-guide-20261222.js?v=20261222-payment-guide');
      assert.ok(guideAt > helperAt && guideAt < funnelAt, `${file} must load the payment guide before checkout funnel`);
      assert.match(html, /checkout-payment-guide-20261222\.css\?v=20261222-payment-guide-2/, `${file} must style the payment guide`);
      assert.match(html, /id="payment-guide"/, `${file} must show the payment process guide`);
      assert.match(html, /id="pay-method-card"/, `${file} must offer the card process`);
      assert.match(html, /id="pay-method-bank"/, `${file} must offer the bank transfer process`);
      const introAt = html.indexOf('Start the OBI-ISM reading journey.');
      const guideMarkupAt = html.indexOf('id="payment-guide"');
      const purchaseAt = html.indexOf('<aside class="purchase-box">');
      assert.ok(introAt >= 0 && guideMarkupAt > introAt && guideMarkupAt < purchaseAt, `${file} must place the guide in the first edition section before the purchase box`);
    }
  }
  const readAlong = await readFile(new URL('../../assets/js/custom/read-along-checkout-20261214.js', import.meta.url), 'utf8');
  assert.match(readAlong, /OBI_PAYSTACK_INLINE\.open/);
  assert.match(readAlong, /onSuccess:[\s\S]*?payment-return\?session_id=/);
  assert.match(readAlong, /onCancel:[\s\S]*?Payment was not completed/);
  assert.match(readAlong, /onBankTransferConfirmationPending/);
  assert.match(readAlong, /obi-ism\.read-along-pending/);
  assert.match(readAlong, /visibilitychange/);
  assert.match(readAlong, /location\.assign\(target\.href\)/);
});
