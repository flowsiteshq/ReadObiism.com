import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const storage = () => {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: key => values.delete(key) };
};

test('checkout payment guide switches between card and bank transfer flows and reflects pending bank confirmation', async () => {
  const source = await readFile(new URL('../../assets/js/custom/checkout-payment-guide-20261222.js', import.meta.url), 'utf8');
  const elements = new Map();
  const attributes = new Map();
  const element = id => {
    if (!elements.has(id)) {
      elements.set(id, {
        hidden: false,
        textContent: '',
        innerHTML: '',
        events: {},
        addEventListener(name, fn) { this.events[name] = fn; },
      });
    }
    return elements.get(id);
  };
  const document = {
    getElementById(id) {
      const node = element(id);
      return Object.assign(node, {
        setAttribute(name, value) { if (!attributes.has(id)) attributes.set(id, new Map()); attributes.get(id).set(name, String(value)); },
      });
    },
  };
  const localStorage = storage();
  const window = {};
  vm.runInNewContext(source, { window, document, localStorage });

  const guide = window.OBI_CHECKOUT_GUIDE;
  const guideNode = element('payment-guide');
  const card = element('pay-method-card');
  const bank = element('pay-method-bank');
  assert.equal(guide.getMethod(), 'card');
  assert.equal(guideNode.hidden, false);
  assert.equal(attributes.get('payment-guide').get('data-method'), 'card');
  assert.equal(attributes.get('pay-method-card').get('aria-pressed'), 'true');
  assert.match(element('payment-step-two-text').innerHTML, /Card/);
  assert.match(element('payment-guide-note').textContent, /cancel/i);

  const changes = [];
  guide.onMethodChange(method => changes.push(method));
  bank.events.click();
  assert.equal(guide.getMethod(), 'bank');
  assert.deepEqual(changes, ['bank']);
  assert.equal(localStorage.getItem('obi-ism.payment-method'), 'bank');
  assert.equal(attributes.get('payment-guide').get('data-method'), 'bank');
  assert.match(element('payment-step-two-text').innerHTML, /Bank Transfer/);
  assert.match(element('payment-step-three-text').innerHTML, /Return to this page/);
  assert.match(element('payment-guide-note').textContent, /RESUME PAYMENT/);

  guide.setStage('modal');
  assert.equal(attributes.get('payment-guide').get('data-stage'), 'modal');
  guide.setMethod('card');
  assert.equal(guide.getMethod(), 'card');
  assert.equal(attributes.get('pay-method-card').get('aria-pressed'), 'true');
  assert.match(element('payment-step-two-text').innerHTML, /Card/);
  assert.deepEqual(changes, ['bank']);

  guide.setStage('bank-pending');
  assert.equal(guide.getMethod(), 'bank');
  assert.equal(attributes.get('payment-guide').get('data-stage'), 'bank-pending');
  assert.match(element('payment-step-three-text').innerHTML, /Waiting for your bank transfer/);
  assert.match(element('payment-guide-note').textContent, /unlocks as soon/);

  guide.setAvailable(false);
  assert.equal(guideNode.hidden, true);
  guide.setAvailable(true);
  assert.equal(guideNode.hidden, false);
  guide.setStage('unknown');
  assert.equal(attributes.get('payment-guide').get('data-stage'), 'ready');

  card.events.click();
  assert.equal(guide.getMethod(), 'card');
  assert.deepEqual(changes, ['bank', 'card']);
});

test('checkout payment guide is a safe no-op when the checkout markup is absent', async () => {
  const source = await readFile(new URL('../../assets/js/custom/checkout-payment-guide-20261222.js', import.meta.url), 'utf8');
  const window = {};
  vm.runInNewContext(source, {
    window,
    localStorage: storage(),
    document: { getElementById: () => null },
  });
  assert.equal(window.OBI_CHECKOUT_GUIDE.getMethod(), 'card');
  assert.doesNotThrow(() => {
    window.OBI_CHECKOUT_GUIDE.setMethod('bank');
    window.OBI_CHECKOUT_GUIDE.setStage('modal');
    window.OBI_CHECKOUT_GUIDE.setAvailable(false);
    window.OBI_CHECKOUT_GUIDE.onMethodChange(() => {});
  });
});
