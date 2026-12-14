(() => {
  const form = document.getElementById('guide-form');
  const status = document.getElementById('guide-status');
  const preface = document.getElementById('preface-text');
  const priceStatus = document.getElementById('sales-price-status');
  const heroPrice = document.getElementById('sales-hero-price');
  const finalPrice = document.getElementById('sales-final-price');

  async function loadPrice() {
    if (!heroPrice && !finalPrice && !priceStatus) return;
    if (priceStatus) {
      priceStatus.hidden = true;
      priceStatus.textContent = '';
    }
    try {
      const data = await (window.OBI_PRICING_PROMISE || window.OBI_REFRESH_PRICING?.());
      const sale = data.promotion?.active ? data.sale : null;
      const ngn = sale?.NGN || data.NGN;
      const usd = sale?.USD || data.USD;
      if (!ngn?.formatted || !usd?.formatted || !Number.isInteger(data.accessDays)) throw new Error();
      if (heroPrice) heroPrice.textContent = `${ngn.formatted} NGN or ${usd.formatted} USD`;
      if (finalPrice) finalPrice.textContent = `${ngn.formatted} NGN or ${usd.formatted} USD · ${data.accessDays}-day digital access`;
      const accessEl = document.getElementById('sales-access-duration');
      if (accessEl) accessEl.textContent = `Access lasts ${data.accessDays} days from purchase.`;
      const transferStatus = document.getElementById('sales-transfer-status');
      document.body.classList.add('sales-price-ready');
      if (transferStatus) {
        try {
          const features = await (window.OBI_FEATURES_PROMISE || window.OBI_API.fetch('/api/features', { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)));
          if (features?.features?.device_transfer === false) {
            transferStatus.textContent = 'Device transfers are currently unavailable.';
          } else if (features?.features?.device_transfer === true && Number.isInteger(data.transferFreeDays) && data.transferFreeDays >= 0) {
            transferStatus.textContent = data.transferFreeDays === 0
              ? 'Device transfers are available for a fee, shown before payment.'
              : `Device transfers are free for ${data.transferFreeDays} ${data.transferFreeDays === 1 ? 'day' : 'days'} after purchase. A fee applies afterward and is shown before payment.`;
          }
        } catch { /* Keep support guidance if transfer availability cannot be checked. */ }
      }
    } catch {
      if (heroPrice) heroPrice.textContent = 'Current price unavailable';
      if (finalPrice) finalPrice.textContent = 'Current price unavailable';
      if (priceStatus) {
        priceStatus.hidden = false;
        priceStatus.textContent = 'Live pricing could not be confirmed. ';
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.textContent = 'Try again';
        retry.addEventListener('click', () => {
          window.OBI_PRICING_PROMISE = null;
          void loadPrice();
        });
        priceStatus.append(retry);
      }
    }
  }
  void loadPrice();

  document.querySelectorAll('a[href="#preface"]').forEach((link) =>
    link.addEventListener('click', () => {
      if (preface) preface.open = true;
    }),
  );

  const stickyBar = document.getElementById('sales-sticky-bar');
  const stickyClose = document.getElementById('sales-sticky-close');
  if (stickyBar && 'IntersectionObserver' in window) {
    let pastHero = false;
    let editionVisible = false;
    let dismissed = false;
    const syncSticky = () => {
      stickyBar.hidden = dismissed || !pastHero || editionVisible;
    };
    stickyClose?.addEventListener('click', () => {
      dismissed = true;
      syncSticky();
    });
    const hero = document.getElementById('sales-hero');
    const edition = document.getElementById('edition');
    if (hero) {
      new IntersectionObserver((entries) => {
        pastHero = !entries[0].isIntersecting;
        syncSticky();
      }, { threshold: 0.1 }).observe(hero);
    }
    if (edition) {
      new IntersectionObserver((entries) => {
        editionVisible = entries[0].isIntersecting;
        syncSticky();
      }, { threshold: 0.15 }).observe(edition);
    }
  }

  if (form && status) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = form.querySelector('button');
      button.disabled = true;
      status.textContent = 'Preparing your guide…';
      try {
        const response = await window.OBI_API.fetch('/api/guide/request', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            email: document.getElementById('guide-email').value,
            name: document.getElementById('guide-name').value,
            marketing: document.getElementById('guide-marketing').checked,
            source: form.dataset.guideSource || 'sales',
          }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Please try again.');
        window.OBI_ANALYTICS?.track('guide_signup');
        status.textContent = result.emailed
          ? 'Your guide is on its way. You can also read it now.'
          : 'Your guide is ready to read now. We could not send the email; please try again later.';
        if ((form.dataset.guideSource || 'sales') !== 'guide') {
          const link = document.createElement('a');
          link.href = '/guide';
          link.textContent = ' Open the guide →';
          status.append(link);
        }
      } catch (error) {
        status.textContent = `${error.message || 'Please try again.'} You can still read the guide online.`;
      } finally {
        button.disabled = false;
      }
    });
  }
})();
