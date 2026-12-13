(() => {
  'use strict';
  const key = 'obi-ism.marketing-consent';
  const purchasePrefix = 'obi-ism.purchase-tracked.';
  const noBanner = document.currentScript?.dataset?.noBanner === '1';
  const blocked = () => navigator.globalPrivacyControl === true || navigator.doNotTrack === '1' || window.doNotTrack === '1';
  const read = () => { try { return localStorage.getItem(key); } catch { return null; } };
  const save = value => { try { localStorage.setItem(key, value); return true; } catch { return false; } };
  const readFlag = id => { try { return localStorage.getItem(purchasePrefix + id) === '1'; } catch { return false; } };
  const saveFlag = id => { try { localStorage.setItem(purchasePrefix + id, '1'); } catch {} };

  let started = false;
  let starting = false;
  let loadedConfig = null;
  const pendingEvents = [];

  function dispatch(event, details = {}) {
    if (!started || blocked() || read() !== 'yes') return;
    if (event === 'checkout_opened' && typeof window.fbq === 'function') {
      window.fbq('track', 'InitiateCheckout', {
        currency: ['NGN', 'USD'].includes(details.currency) ? details.currency : undefined,
      });
    } else if (event === 'guide_signup' && typeof window.fbq === 'function') {
      window.fbq('track', 'Lead', { content_name: 'OBI-ISM Success Guide' });
    } else if (event === 'preface_view' && typeof window.fbq === 'function') {
      window.fbq('track', 'ViewContent', {
        content_name: 'OBI-ISM Preface',
        content_type: 'product',
      });
    } else if (event === 'purchase_confirmed') {
      const eventId = typeof details.eventId === 'string' ? details.eventId : '';
      const currency = ['NGN', 'USD'].includes(details.currency) ? details.currency : '';
      const value = Number(details.value);
      if (!/^ord_[a-f0-9]{24}$/.test(eventId) || !currency || !Number.isFinite(value) || value <= 0) return;
      if (readFlag(eventId)) return;
      let sent = false;
      if (typeof window.fbq === 'function') {
        window.fbq(
          'track',
          'Purchase',
          {
            value,
            currency,
            content_type: 'product',
            content_name: 'OBI-ISM digital edition',
          },
          { eventID: eventId },
        );
        sent = true;
      }
      if (
        typeof window.gtag === 'function' &&
        /^AW-\d{5,20}$/.test(loadedConfig?.googleId || '') &&
        /^[\w-]{3,100}$/.test(loadedConfig?.googlePurchaseLabel || '')
      ) {
        window.gtag('event', 'conversion', {
          send_to: `${loadedConfig.googleId}/${loadedConfig.googlePurchaseLabel}`,
          value,
          currency,
          transaction_id: eventId,
        });
        sent = true;
      }
      if (sent) saveFlag(eventId);
    }
  }

  async function start() {
    if (started || starting || blocked() || read() !== 'yes') return;
    starting = true;
    let config;
    try {
      const response = await fetch('/api/ad-config', { cache: 'no-store' });
      if (!response.ok) return;
      config = await response.json();
    } catch {
      return;
    } finally {
      starting = false;
    }
    if (started || blocked() || read() !== 'yes') return;
    loadedConfig = config || {};
    started = true;
    if (/^AW-\d{5,20}$/.test(loadedConfig.googleId || '')) {
      const tag = document.createElement('script');
      tag.async = true;
      tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(loadedConfig.googleId);
      document.head.append(tag);
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () { window.dataLayer.push(arguments); };
      window.gtag('js', new Date());
      window.gtag('config', loadedConfig.googleId);
    }
    if (/^\d{5,25}$/.test(loadedConfig.metaPixel || '')) {
      !function (f, b, e, v, n, t, s) {
        if (f.fbq) return;
        n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
        if (!f._fbq) f._fbq = n;
        n.push = n;
        n.loaded = !0;
        n.version = '2.0';
        n.queue = [];
        t = b.createElement(e);
        t.async = !0;
        t.src = v;
        s = b.getElementsByTagName(e)[0];
        s.parentNode.insertBefore(t, s);
      }(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
      window.fbq('set', 'autoConfig', false, loadedConfig.metaPixel);
      window.fbq('init', loadedConfig.metaPixel);
      window.fbq('track', 'PageView');
      const observeEdition = () => {
        const edition = document.getElementById('edition');
        if (!edition || !('IntersectionObserver' in window)) return false;
        const observer = new IntersectionObserver((entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            if (!blocked() && read() === 'yes') {
              window.fbq('track', 'ViewContent', {
                content_name: 'OBI-ISM digital edition',
                content_type: 'product',
              });
            }
            observer.disconnect();
          }
        }, { threshold: 0.25 });
        observer.observe(edition);
        return true;
      };
      if (!observeEdition() && document.getElementById('blog-edition-content') && 'MutationObserver' in window) {
        const pending = new MutationObserver(() => {
          if (observeEdition()) pending.disconnect();
        });
        pending.observe(document.getElementById('blog-edition-content'), { childList: true, subtree: true });
      }
    }
    while (pendingEvents.length) {
      const next = pendingEvents.shift();
      dispatch(next.event, next.details);
    }
  }

  function show() {
    if (blocked()) return;
    document.getElementById('obi-marketing-choice')?.remove();
    const panel = document.createElement('aside');
    panel.id = 'obi-marketing-choice';
    panel.setAttribute('aria-label', 'Advertising cookie preferences');
    panel.innerHTML = '<p>May we use advertising cookies from Meta and Google to measure and improve our ads? <a href="/privacy">Privacy policy</a></p><div><button type="button" data-choice="no">Decline</button><button type="button" data-choice="yes">Allow</button></div>';
    panel.addEventListener('click', (event) => {
      const choice = event.target.closest('button')?.dataset.choice;
      if (!choice) return;
      if (!save(choice)) {
        panel.querySelector('p').textContent = 'Your browser could not save this preference. Advertising cookies will remain off.';
        return;
      }
      panel.remove();
      if (choice === 'yes') start();
      else if (started) location.reload();
    });
    document.body.append(panel);
  }

  if (!noBanner) {
    const style = document.createElement('style');
    style.textContent = '#obi-marketing-choice{position:fixed;z-index:99999;left:16px;right:16px;bottom:16px;margin:auto;max-width:660px;padding:20px 22px;background:#101820;color:#fff;border:1px solid #d5ac47;box-shadow:0 8px 30px #0005;font:15px/1.5 Arial,sans-serif}#obi-marketing-choice p{margin:0 0 14px}#obi-marketing-choice a{color:#e9c46a}#obi-marketing-choice div{display:flex;gap:10px;flex-wrap:wrap}#obi-marketing-choice button{cursor:pointer;border:1px solid #e9c46a;background:transparent;color:#fff;padding:10px 20px;font:700 14px Arial,sans-serif}#obi-marketing-choice button[data-choice=yes]{background:#e9c46a;color:#111}';
    document.head.append(style);
  }

  window.OBI_META = Object.freeze({
    track(event, details = {}) {
      if (blocked() || read() !== 'yes') return;
      if (!started) {
        if (pendingEvents.length < 20) pendingEvents.push({ event, details });
        return;
      }
      dispatch(event, details);
    },
    preferences: show,
  });

  const ready = () => {
    if (read() === 'yes') start();
    else if (!read() && !noBanner) show();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready, { once: true });
  else ready();
})();
