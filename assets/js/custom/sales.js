(() => {
  const form = document.getElementById('guide-form');
  const status = document.getElementById('guide-status');
  const preface = document.getElementById('preface-text');
  let viewed = false;
  const priceStatus = document.getElementById('sales-price-status');
  async function loadPrice() {
    priceStatus.textContent = 'Checking the current edition price…';
    try {
      const data = await window.OBI_REFRESH_PRICING();
      if (!data.NGN?.formatted || !data.USD?.formatted || !Number.isInteger(data.accessDays)) throw new Error();
      for (const code of ['NGN', 'USD']) {
        document.getElementById('edition-' + code.toLowerCase() + '-price').textContent = data[code].formatted + ' ' + code;
        document.getElementById('currency-' + code.toLowerCase()).textContent = data[code].formatted + ' ' + code;
      }
      const selected = document.getElementById('currency-usd').getAttribute('aria-pressed') === 'true' ? 'USD' : 'NGN';
      document.getElementById('purchase-price').textContent = data[selected].formatted;
      document.getElementById('sales-hero-price').textContent = `${data.NGN.formatted} NGN or ${data.USD.formatted} USD`;
      document.getElementById('sales-final-price').textContent = `${data.NGN.formatted} NGN or ${data.USD.formatted} USD`;
      document.getElementById('sales-access-duration').textContent = `Access lasts ${data.accessDays} days from purchase.`;
      const transferStatus = document.getElementById('sales-transfer-status');
      document.body.classList.add('sales-price-ready'); priceStatus.hidden = true;
      try {
        const featureResponse = await window.OBI_API.fetch('/api/features', { cache: 'no-store' });
        if (!featureResponse.ok) throw new Error();
        const features = await featureResponse.json();
        if (features.features?.device_transfer === false) transferStatus.textContent = 'Device transfers are currently unavailable.';
        else if (features.features?.device_transfer === true && Number.isInteger(data.transferFreeDays) && data.transferFreeDays >= 0) {
          transferStatus.textContent = data.transferFreeDays === 0 ? 'Device transfers are available for a fee, shown before payment.' : `Device transfers are free for ${data.transferFreeDays} ${data.transferFreeDays === 1 ? 'day' : 'days'} after purchase. A fee applies afterward and is shown before payment.`;
        }
      } catch { /* Keep the support guidance if transfer availability cannot be checked. */ }
    } catch {
      priceStatus.textContent = 'The current price is unavailable. ';
      document.getElementById('sales-hero-price').textContent = 'Price temporarily unavailable';
      document.getElementById('sales-final-price').textContent = 'Price temporarily unavailable';
      const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = 'Try again'; retry.addEventListener('click', loadPrice); priceStatus.append(retry);
    }
  }
  void loadPrice();
  if (preface) preface.addEventListener('toggle', () => { if (preface.open && !viewed) { viewed = true; window.OBI_ANALYTICS?.track('preface_view'); } });
  document.querySelectorAll('a[href="#preface"]').forEach(link => link.addEventListener('click', () => { if (preface) preface.open = true; }));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    status.textContent = 'Preparing your guide…';
    try {
      const response = await window.OBI_API.fetch('/api/guide/request', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: document.getElementById('guide-email').value, name: document.getElementById('guide-name').value, marketing: document.getElementById('guide-marketing').checked }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Please try again.');
      window.OBI_ANALYTICS?.track('guide_signup');
      status.textContent = result.emailed ? 'Your guide is on its way. You can also read it now.' : 'Your guide is ready to read now. We could not send the email; please try again later.';
      const link = document.createElement('a'); link.href = '/guide.html'; link.textContent = ' Open the guide →'; status.append(link);
    } catch (error) { status.textContent = `${error.message || 'Please try again.'} You can still read the guide using the link above.`; }
    finally { button.disabled = false; }
  });
})();
