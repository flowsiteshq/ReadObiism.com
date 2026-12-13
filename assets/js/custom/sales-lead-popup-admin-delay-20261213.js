(() => {
  const shell = document.getElementById('sales-lead-popup');
  const dialog = document.getElementById('sales-lead-dialog');
  const form = document.getElementById('sales-lead-form');
  const success = document.getElementById('sales-lead-success');
  const status = document.getElementById('sales-lead-status');
  const dismiss = document.getElementById('sales-lead-dismiss');
  const close = document.getElementById('sales-lead-close');
  if (!shell || !dialog || !form || !window.OBI_API?.fetch) return;

  const dismissedKey = 'obi-ism.sales-guide-popup-dismissed';
  const checkoutKey = 'obi-ism.sales-checkout-started';
  let focusBeforeOpen = null;
  let popupTimer = 0;
  let popupHasOpened = false;
  const popupStartedAt = Date.now();

  const storage = (key, value) => {
    try { if (value === undefined) return localStorage.getItem(key); localStorage.setItem(key, value); } catch {}
    return null;
  };
  const sessionGet = key => { try { return sessionStorage.getItem(key); } catch { return null; } };
  const sessionSet = (key, value) => { try { sessionStorage.setItem(key, value); } catch {} };
  const eligible = () => {
    if (sessionGet(checkoutKey) === '1' || location.hash === '#edition') return false;
    return storage(dismissedKey) !== '1';
  };
  const closePopup = (reason = 'dismiss') => {
    if (shell.hidden) return;
    shell.hidden = true;
    document.body.classList.remove('sales-popup-open');
    if (reason === 'dismiss') {
      storage(dismissedKey, '1');
      try { window.OBI_ANALYTICS?.track('lead_popup_dismissed'); } catch {}
    }
    focusBeforeOpen?.focus?.();
  };
  const openPopup = () => {
    if (!eligible()) return false;
    shell.hidden = false;
    document.body.classList.add('sales-popup-open');
    document.getElementById('sales-lead-heading').textContent = 'NOT READY TO BUY YET?';
    focusBeforeOpen = document.activeElement;
    try { window.OBI_ANALYTICS?.track('lead_popup_shown'); } catch {}
    document.getElementById('sales-lead-first-name').focus();
    return true;
  };

  dismiss?.addEventListener('click', () => closePopup());
  close?.addEventListener('click', () => closePopup());
  shell.addEventListener('click', event => { if (event.target === shell) closePopup(); });
  document.addEventListener('keydown', event => {
    if (shell.hidden) return;
    if (event.key === 'Escape') { event.preventDefault(); closePopup(); return; }
    if (event.key !== 'Tab') return;
    const focusable = [...dialog.querySelectorAll('button:not([disabled]),input:not([disabled]),a[href]')].filter(el => !el.closest('[hidden]'));
    if (!focusable.length) return;
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  });

  const beginCheckout = () => {
    sessionSet(checkoutKey, '1');
    closePopup('checkout');
  };
  document.querySelectorAll('a[href="#edition"],#buy-edition,.purchase-button').forEach(node => node.addEventListener('click', beginCheckout, { capture: true }));

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (form.dataset.submitting === '1') return;
    try { window.OBI_ANALYTICS?.track('lead_popup_cta'); } catch {}
    const button = form.querySelector('button[type="submit"]');
    form.dataset.submitting = '1'; button.disabled = true; status.textContent = 'Sending your guide…';
    try {
      const attribution = window.OBI_ANALYTICS?.attribution?.() || null;
      const visitorKey = window.OBI_ANALYTICS?.visitorKey?.() || '';
      const response = await window.OBI_API.fetch('/api/guide/request', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: document.getElementById('sales-lead-first-name').value.trim(),
          email: document.getElementById('sales-lead-email').value.trim(),
          source: 'website_popup', lead_magnet: 'seven_questions_success',
          marketing: document.getElementById('sales-lead-marketing').checked,
          consent_source: 'website_popup', privacy_policy_version: 'privacy-current', visitor_key, attribution,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'We could not save your request. Please try again.');
      try { window.OBI_ANALYTICS?.track('lead_captured'); window.OBI_ANALYTICS?.track('guide_signup'); } catch {}
      form.hidden = true; dismiss.hidden = true; success.hidden = false;
      status.textContent = result.emailed ? 'Your guide is on its way.' : 'Email delivery is temporarily unavailable. You can read the guide online now.';
      if (!result.emailed) document.getElementById('sales-lead-guide-link').hidden = false;
      success.querySelector('a')?.focus?.();
    } catch (error) {
      status.textContent = error.message || 'We could not save your request. Please try again.';
    } finally { form.dataset.submitting = '0'; button.disabled = false; }
  });

  const schedulePopup = (seconds) => {
    if (popupHasOpened) return;
    window.clearTimeout(popupTimer);
    const delayMs = Math.max(0, seconds * 1000 - (Date.now() - popupStartedAt));
    popupTimer = window.setTimeout(() => { popupHasOpened = openPopup(); }, delayMs);
  };
  // Start the default delay immediately. If admin settings arrive before it
  // fires, adjust the remaining time without adding the request latency.
  schedulePopup(5);
  window.OBI_API.fetch('/api/sales-settings', { cache: 'no-store' })
    .then(response => response.ok ? response.json() : null)
    .then(settings => {
      const seconds = Number(settings?.popupDelaySeconds);
      if (Number.isInteger(seconds) && seconds >= 0 && seconds <= 120) schedulePopup(seconds);
    })
    .catch(() => {});
})();
