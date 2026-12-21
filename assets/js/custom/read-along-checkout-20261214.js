(() => {
  const standard = document.querySelector('#edition .purchase-box');
  if (!standard || !window.OBI_API) return;

  const params = new URLSearchParams(location.search);
  const api = window.OBI_API.fetch;
  const prices = {
    NGN: { amountMinor: 999500, label: '₦9,995', name: 'Nigerian price' },
    USD: { amountMinor: 1495, label: '$14.95', name: 'International price' },
  };
  let annualCurrency = 'NGN';
  const PENDING_PAYMENT_KEY = 'obi-ism.read-along-pending';
  const PENDING_PAYMENT_TTL = 2 * 60 * 60 * 1000;
  let pendingPayment = null;
  const clearPendingPayment = () => {
    pendingPayment = null;
    try { localStorage.removeItem(PENDING_PAYMENT_KEY); } catch {}
  };

  const chooser = document.createElement('div');
  chooser.className = 'edition-plan-area';
  chooser.hidden = true;
  chooser.innerHTML = '<div class="edition-plan-selector" role="group" aria-label="Choose your edition"><button type="button" data-plan="ebook" aria-pressed="true"><strong>Digital edition</strong><small>Read the complete book</small></button><button type="button" data-plan="read_along" aria-pressed="false"><strong>PREMIUM PACKAGE</strong><small>Audio/Text · <span data-premium-chooser-price>₦9,995 NGN / year</span></small></button></div>';

  const standardPlan = chooser.querySelector('[data-plan="ebook"]');
  standardPlan.querySelector('strong').textContent = 'STANDARD PACKAGE';
  standardPlan.querySelector('small').innerHTML = 'Text Only · &#8358;6,995 / $9.95';

  const annual = document.createElement('aside');
  annual.className = 'purchase-box read-along-checkout';
  annual.hidden = true;
  annual.innerHTML = '<p class="small">PREMIUM PACKAGE</p><p class="purchase-product">PREMIUM PACKAGE: Audio/Text<br><span>Complete ebook with synchronized audio</span></p><p class="price"><span data-premium-price>₦9,995</span><span class="annual-unit" data-premium-unit> / year NGN</span></p><p class="purchase-note">Listen while following the highlighted paragraph. Includes the complete protected digital edition.</p><div class="premium-currency-switch" role="group" aria-label="Choose premium package currency"><button type="button" data-premium-currency="NGN" aria-pressed="true">Nigeria · ₦9,995</button><button type="button" data-premium-currency="USD" aria-pressed="false">International · $14.95</button></div><ul class="annual-benefits"><li>Full ebook access for the membership term</li><li>Chapter-by-chapter narration and playback speed</li><li>Secure annual billing</li></ul><p class="currency-suggestion" data-premium-note>Nigerian price: ₦9,995 NGN per year.</p><form id="annual-checkout-form"><div class="purchase-field"><label class="purchase-label" for="annual-email">Email for your receipt</label><input id="annual-email" type="email" autocomplete="email" required placeholder="you@example.com"></div><div class="purchase-field"><label class="purchase-label" for="annual-name">Your name (optional)</label><input id="annual-name" maxlength="80" autocomplete="name" placeholder="Name for your dedication"></div><button class="purchase-button" type="submit" data-premium-submit>GET PREMIUM PACKAGE — ₦9,995 / YEAR</button><p class="checkout-reassurance" data-premium-reassurance>Renews annually at ₦9,995 NGN until cancelled. Manage billing from your reader.</p><p class="purchase-status" role="status" aria-live="polite"></p></form><p class="gift-redeem"><a href="/terms">Terms of use</a> · <a href="/refund">Refund policy</a> · <a href="mailto:admin@readobiism.com">Support</a></p>';

  const group = document.createElement('div');
  group.className = 'edition-plan-group';
  standard.before(group);
  group.append(chooser, standard, annual);

  let choice = 'ebook';
  let submitting = false;
  function select(plan) {
    if (submitting) return;
    choice = plan;
    standard.hidden = plan === 'read_along';
    annual.hidden = plan !== 'read_along';
    chooser.querySelectorAll('[data-plan]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.plan === plan)));
  }
  chooser.addEventListener('click', event => {
    const button = event.target.closest('[data-plan]');
    if (button) {
      if (pendingPayment) clearPendingPayment();
      select(button.dataset.plan);
    }
  });

  const form = annual.querySelector('form');
  const email = form.querySelector('#annual-email');
  const name = form.querySelector('#annual-name');
  const status = form.querySelector('[role=status]');
  const submit = form.querySelector('[data-premium-submit]');
  const phoneField = document.createElement('div');
  phoneField.className = 'purchase-field';
  phoneField.innerHTML = '<label class="purchase-label" for="annual-phone">Phone number</label><input id="annual-phone" type="tel" autocomplete="tel" inputmode="tel" maxlength="24" required placeholder="+234 801 234 5678"><small class="purchase-field-hint">Used only for checkout support if payment needs follow-up.</small>';
  email.closest('.purchase-field')?.after(phoneField);
  const phone = phoneField.querySelector('#annual-phone');

  const renderPremiumPrice = () => {
    const price = prices[annualCurrency];
    annual.querySelector('[data-premium-price]').textContent = price.label;
    annual.querySelector('[data-premium-unit]').textContent = ' / year ' + annualCurrency;
    annual.querySelector('[data-premium-note]').textContent = price.name + ': ' + price.label + ' ' + annualCurrency + ' per year.';
    annual.querySelector('[data-premium-submit]').textContent = 'GET PREMIUM PACKAGE — ' + price.label + ' / YEAR';
    annual.querySelector('[data-premium-reassurance]').textContent = 'Renews annually at ' + price.label + ' ' + annualCurrency + ' until cancelled. Manage billing from your reader.';
    phone.placeholder = annualCurrency === 'USD' ? '+1 202 555 0123' : '+234 801 234 5678';
    chooser.querySelector('[data-premium-chooser-price]').textContent = price.label + ' ' + annualCurrency + ' / year';
    annual.querySelectorAll('[data-premium-currency]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.premiumCurrency === annualCurrency)));
  };
  annual.querySelectorAll('[data-premium-currency]').forEach(button => button.addEventListener('click', () => {
    if (submitting) return;
    if (pendingPayment) clearPendingPayment();
    annualCurrency = button.dataset.premiumCurrency;
    renderPremiumPrice();
  }));
  renderPremiumPrice();
  [email, name, phone].forEach(input => input.addEventListener('input', () => {
    if (!submitting && pendingPayment) clearPendingPayment();
  }));

  chooser.hidden = false;
  if (params.get('plan') === 'read_along') select('read_along');
  api('/api/account/access', { cache: 'no-store' }).then(response => response.ok ? response.json() : null).then(account => {
    if (!account?.authenticated) return;
    if (account.email && !/@phone\.obiism\.local$/i.test(account.email) && !email.value) email.value = account.email;
    if (account.phone && !phone.value) phone.value = account.phone;
  }).catch(() => {});
  if (params.get('plan') === 'read_along' && params.get('purchase') === 'cancelled') {
    try {
      const saved = JSON.parse(sessionStorage.getItem('obi.read-along-draft') || 'null');
      if (saved) {
        email.value = saved.email || '';
        phone.value = saved.phone || '';
        name.value = saved.name || '';
        status.textContent = 'Payment was not completed. You can try again.';
      }
    } catch {}
  }

  function readPendingPayment() {
    try {
      const saved = JSON.parse(localStorage.getItem(PENDING_PAYMENT_KEY) || 'null');
      if (!saved || !/^obi_[a-z0-9]{16,64}$/.test(saved.reference || '') || !/^[A-Za-z0-9_-]{8,128}$/.test(saved.accessCode || '') || saved.currency !== 'NGN' || !Number.isFinite(saved.savedAt) || Date.now() - saved.savedAt > PENDING_PAYMENT_TTL) {
        clearPendingPayment();
        return null;
      }
      return saved;
    } catch { return null; }
  }

  async function openAnnualPaystackModal({ reference, accessCode }) {
    return window.OBI_PAYSTACK_INLINE.open(accessCode, {
      onLoad: () => { status.textContent = 'Complete your payment in the secure Paystack window.'; },
      onSuccess: () => {
        clearPendingPayment();
        location.assign('/payment-return?session_id=' + encodeURIComponent(reference) + '&plan=read_along');
      },
      onCancel: () => {
        clearPendingPayment();
        submitting = false;
        submit.disabled = false;
        status.textContent = 'Payment was not completed. Your details are saved—try again when you are ready.';
      },
      onError: () => {
        clearPendingPayment();
        submitting = false;
        submit.disabled = false;
        status.textContent = 'The secure payment window could not finish. Your details are saved—please try again.';
      },
      onBankTransferConfirmationPending: () => {
        status.textContent = 'Waiting for your bank transfer to confirm. You can switch to your bank app and come back here.';
      },
    });
  }

  function checkPendingPayment({ showChecking = false } = {}) {
    if (!pendingPayment) return;
    const saved = pendingPayment;
    if (showChecking) {
      submitting = true;
      submit.disabled = true;
      status.textContent = 'Checking your last secure payment…';
    }
    let deviceToken = '';
    try { deviceToken = localStorage.getItem('obi-ism.reader-device.' + saved.reference) || localStorage.getItem('obi-ism.account-device') || ''; } catch {}
    api('/api/paystack/status', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reference: saved.reference, device_token: deviceToken }) })
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        if (pendingPayment !== saved) return;
        if (data?.status === 'paid') {
          clearPendingPayment();
          location.assign('/payment-return?session_id=' + encodeURIComponent(saved.reference) + '&plan=read_along');
          return;
        }
        if (data?.status === 'failed' || data?.status === 'inactive') {
          clearPendingPayment();
          if (showChecking) { submitting = false; submit.disabled = false; }
          status.textContent = 'Your previous payment was not completed. Please try again.';
          return;
        }
        if (showChecking) {
          submitting = false;
          submit.disabled = false;
          status.textContent = 'Your last payment window was interrupted. Click the premium button to resume—no need to start over.';
        }
      })
      .catch(() => {
        if (pendingPayment !== saved || !showChecking) return;
        submitting = false;
        submit.disabled = false;
        status.textContent = 'Your last payment window was interrupted. Click the premium button to resume—no need to start over.';
      });
  }

  function restorePendingPayment() {
    const saved = readPendingPayment();
    if (!saved) return;
    select('read_along');
    annualCurrency = 'NGN';
    renderPremiumPrice();
    email.value = saved.email || '';
    phone.value = saved.phone || '';
    name.value = saved.name || '';
    pendingPayment = saved;
    checkPendingPayment({ showChecking: true });
  }

  if (params.get('purchase') !== 'cancelled') restorePendingPayment();
  document.addEventListener?.('visibilitychange', () => {
    if (!document.hidden && pendingPayment) checkPendingPayment();
  });

  async function premiumNairaQuote() {
    const response = await api('/api/paystack/quote?plan=read_along&quantity=1', { cache: 'no-store' });
    const quote = await response.json().catch(() => ({}));
    if (!response.ok || !Number.isSafeInteger(quote.total_minor)) throw Error(quote.error || 'Price unavailable.');
    return quote;
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submitting || !form.reportValidity()) return;
    if (pendingPayment) {
      if (pendingPayment.currency !== annualCurrency) {
        clearPendingPayment();
      } else {
        const saved = pendingPayment;
        submitting = true;
        submit.disabled = true;
        status.textContent = 'Reopening your secure payment window…';
        if (window.OBI_PAYSTACK_INLINE?.load) {
          try { void Promise.resolve(window.OBI_PAYSTACK_INLINE.load()).catch(() => {}); } catch {}
        }
        try {
          await openAnnualPaystackModal(saved);
          return;
        } catch {
          clearPendingPayment();
          try {
            const fallback = new URL(saved.url);
            if (fallback.protocol === 'https:' && fallback.hostname === 'checkout.paystack.com') {
              location.assign(fallback.href);
              return;
            }
          } catch {}
          submitting = false;
          submit.disabled = false;
          status.textContent = 'Your previous payment window expired. Click the premium button to start a fresh payment.';
          return;
        }
      }
    }
    clearPendingPayment();
    submitting = true;
    submit.disabled = true;
    status.textContent = 'Preparing secure annual checkout…';
    if (annualCurrency === 'NGN' && window.OBI_PAYSTACK_INLINE?.load) {
      try { void Promise.resolve(window.OBI_PAYSTACK_INLINE.load()).catch(() => {}); } catch {}
    }
    try {
      const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
      const token = localStorage.getItem('obi-ism.account-device') || [...crypto.getRandomValues(new Uint8Array(48))].map(byte => alphabet[byte % alphabet.length]).join('');
      const quote = annualCurrency === 'NGN' ? await premiumNairaQuote() : null;
      const response = await api('/api/checkout', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          plan: 'read_along',
          currency: annualCurrency,
          quoted_unit_minor: prices[annualCurrency].amountMinor,
          ...(quote ? { quoted_total_minor: quote.total_minor } : {}),
          email: email.value.trim(),
          phone: phone.value.trim(),
          reader_name: name.value.trim(),
          device_token: token,
          return_page: '/checkout.html',
          attribution: window.OBI_ANALYTICS?.attribution?.() || null,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.error || 'Checkout could not be started.');
      if (annualCurrency === 'NGN') {
        if (!/^obi_[a-z0-9]{16,64}$/.test(data.sessionId || '')) throw Error('Invalid checkout reference.');
        localStorage.setItem('obi-ism.reader-device.' + data.sessionId, token);
        sessionStorage.setItem('obi.read-along-draft', JSON.stringify({ reference: data.sessionId, email: email.value, phone: phone.value, name: name.value }));
        const target = new URL(data.url);
        if (target.protocol !== 'https:' || target.hostname !== 'checkout.paystack.com') throw Error('Invalid payment destination.');
        const accessCode = typeof data.accessCode === 'string' ? data.accessCode.trim() : '';
        if (/^[A-Za-z0-9_-]{8,128}$/.test(accessCode) && typeof window.OBI_PAYSTACK_INLINE?.open === 'function') {
          pendingPayment = {
            reference: data.sessionId,
            accessCode,
            url: target.href,
            savedAt: Date.now(),
            currency: 'NGN',
            email: email.value.trim(),
            phone: phone.value.trim(),
            name: name.value.trim(),
          };
          try { localStorage.setItem(PENDING_PAYMENT_KEY, JSON.stringify(pendingPayment)); } catch {}
          try {
            await openAnnualPaystackModal(pendingPayment);
            return;
          } catch {
            clearPendingPayment();
          }
        }
        location.assign(target.href);
        return;
      }
      if (!/^cs_[A-Za-z0-9_]{12,255}$/.test(data.sessionId || '')) throw Error('Invalid checkout reference.');
      const url = new URL(data.url);
      if (url.protocol !== 'https:' || url.hostname !== 'checkout.stripe.com') throw Error('Invalid payment destination.');
      localStorage.setItem('obi-ism.reader-device.' + data.sessionId, token);
      sessionStorage.setItem('obi.read-along-draft', JSON.stringify({ email: email.value, phone: phone.value, name: name.value }));
      location.assign(url.href);
    } catch (error) {
      status.textContent = error.message || 'Unable to start checkout.';
      submitting = false;
      submit.disabled = false;
    }
  });
})();
