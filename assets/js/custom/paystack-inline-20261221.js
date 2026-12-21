(() => {
  const SDK_URL = 'https://js.paystack.co/v2/inline.js';
  let loading = null;

  function load() {
    if (typeof window.PaystackPop === 'function') return Promise.resolve(window.PaystackPop);
    if (loading) return loading;
    loading = new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-obi-paystack-inline]');
      const script = existing || document.createElement('script');
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (typeof window.PaystackPop === 'function') {
          resolve(window.PaystackPop);
          return;
        }
        loading = null;
        script.remove?.();
        reject(new Error('Secure payment window could not load. Check your connection and try again.'));
      };
      const fail = () => {
        if (settled) return;
        settled = true;
        loading = null;
        script.remove?.();
        reject(new Error('Secure payment window could not load. Check your connection and try again.'));
      };
      script.addEventListener('load', finish, { once: true });
      script.addEventListener('error', fail, { once: true });
      if (!existing) {
        script.src = SDK_URL;
        script.async = true;
        script.dataset.obiPaystackInline = '1';
        (document.head || document.body || document.documentElement).appendChild(script);
      }
    });
    return loading;
  }

  async function open(accessCode, callbacks = {}) {
    const code = String(accessCode || '').trim();
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(code)) throw new Error('Secure payment session is missing. Please try again.');
    const PaystackPop = await load();
    const popup = new PaystackPop();
    if (!popup || typeof popup.resumeTransaction !== 'function') {
      throw new Error('Secure payment window is unavailable. Please try again.');
    }
    return popup.resumeTransaction(code, callbacks);
  }

  window.OBI_PAYSTACK_INLINE = { load, open, sdkUrl: SDK_URL };
})();
