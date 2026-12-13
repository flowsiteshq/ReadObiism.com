(() => {
  const shell = document.getElementById('sales-lead-popup');
  const dialog = document.getElementById('sales-lead-dialog');
  const form = document.getElementById('sales-lead-form');
  const success = document.getElementById('sales-lead-success');
  const status = document.getElementById('sales-lead-status');
  const dismiss = document.getElementById('sales-lead-dismiss');
  const close = document.getElementById('sales-lead-close');
  if (!shell || !dialog || !form || !window.OBI_API?.fetch) return;

  const day = 86400000;
  const suppressionKey = 'obi-ism.sales-guide-popup-suppressed-until';
  const submittedKey = 'obi-ism.sales-guide-popup-submitted';
  const checkoutKey = 'obi-ism.sales-checkout-started';
  let shownThisSession = false;
  let locked = false;
  let serverStatusReady = false;
  let serverSuppressed = false;
  let timeTriggered = false;
  let scrollTriggered = false;
  let focusBeforeOpen = null;
  let lastFocused = null;

  const storage = (key, value) => {
    try { if (value === undefined) return localStorage.getItem(key); localStorage.setItem(key, value); } catch {}
    return null;
  };
  const sessionGet = key => { try { return sessionStorage.getItem(key); } catch { return null; } };
  const sessionSet = (key, value) => { try { sessionStorage.setItem(key, value); } catch {} };
  const eligible = () => {
    if (!serverStatusReady || serverSuppressed) return false;
    if (shownThisSession || sessionGet('obi-ism.popup-shown-session') === '1') return false;
    if (sessionGet(checkoutKey) === '1') return false;
    if (storage(submittedKey) === '1' || storage('obi-ism.purchased-reader') === '1') return false;
    const until = Number(storage(suppressionKey) || 0);
    return !Number.isFinite(until) || Date.now() >= until;
  };
  const closePopup = (reason = 'dismiss') => {
    if (shell.hidden) return;
    shell.hidden = true;
    document.body.classList.remove('sales-popup-open');
    locked = false;
    if (reason === 'dismiss') {
      storage(suppressionKey, String(Date.now() + 7 * day));
      try { window.OBI_ANALYTICS?.track('lead_popup_dismissed'); } catch {}
    }
    focusBeforeOpen?.focus?.();
  };
  const openPopup = (exitIntent = false) => {
    if (!eligible()) return;
    shownThisSession = true;
    sessionSet('obi-ism.popup-shown-session', '1');
    shell.hidden = false;
    document.body.classList.add('sales-popup-open');
    document.getElementById('sales-lead-heading').textContent = exitIntent ? 'BEFORE YOU GO…' : 'NOT READY TO BUY YET?';
    focusBeforeOpen = document.activeElement;
    locked = true;
    try { window.OBI_ANALYTICS?.track('lead_popup_shown'); } catch {}
    document.getElementById('sales-lead-first-name').focus();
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
      storage(submittedKey, '1'); storage(suppressionKey, String(Number.MAX_SAFE_INTEGER));
      try { window.OBI_ANALYTICS?.track('lead_captured'); window.OBI_ANALYTICS?.track('guide_signup'); } catch {}
      form.hidden = true; dismiss.hidden = true; success.hidden = false;
      status.textContent = result.emailed ? 'Your guide is on its way.' : 'Email delivery is temporarily unavailable. You can read the guide online now.';
      if (!result.emailed) document.getElementById('sales-lead-guide-link').hidden = false;
      success.querySelector('a')?.focus?.();
    } catch (error) {
      status.textContent = error.message || 'We could not save your request. Please try again.';
    } finally { form.dataset.submitting = '0'; button.disabled = false; }
  });

  const schedule = window.setTimeout(() => { timeTriggered = true; openPopup(false); }, 35000);
  let scrollShown = false;
  window.addEventListener('scroll', () => {
    if (scrollShown) return;
    const doc = document.documentElement;
    const maxScroll = Math.max(1, doc.scrollHeight - window.innerHeight);
    if (window.scrollY / maxScroll >= 0.5) {
      scrollShown = true;
      try { window.OBI_ANALYTICS?.track('scroll_50'); } catch {}
      scrollTriggered = true;
      if (eligible()) { window.clearTimeout(schedule); openPopup(false); }
    }
  }, { passive: true });
  const desktop = window.matchMedia('(hover: hover) and (pointer: fine) and (min-width: 761px)');
  document.addEventListener('mouseout', event => {
    if (!desktop.matches || event.relatedTarget || event.clientY > 0 || !eligible()) return;
    window.clearTimeout(schedule); openPopup(true);
  });

  window.OBI_SALES_LEAD_POPUP = Object.freeze({ suppressForPurchase() { storage(submittedKey, '1'); storage(suppressionKey, String(Number.MAX_SAFE_INTEGER)); closePopup('purchase'); } });
  const key = window.OBI_ANALYTICS?.visitorKey?.() || '';
  if (key) window.OBI_API.fetch(`/api/marketing/lead-status?visitor_key=${encodeURIComponent(key)}`, { cache:'no-store' }).then(response=>response.ok?response.json():null).then(result=>{serverSuppressed=Boolean(result?.captured||result?.purchased);}).catch(()=>{}).finally(()=>{serverStatusReady=true;if(serverSuppressed)window.OBI_SALES_LEAD_POPUP.suppressForPurchase();else if(timeTriggered||scrollTriggered)openPopup(false);});
  else serverStatusReady = true;
  window.OBI_API.fetch('/api/account/access', { cache: 'no-store' }).then(response => response.ok ? response.json() : null).then(account => {
    if (account?.access) window.OBI_SALES_LEAD_POPUP.suppressForPurchase();
  }).catch(() => {});
})();
