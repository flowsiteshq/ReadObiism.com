(() => {
  'use strict';
  const key = 'obi-ism.marketing-consent';
  const blocked = () => navigator.globalPrivacyControl === true || navigator.doNotTrack === '1' || window.doNotTrack === '1';
  const read = () => { try { return localStorage.getItem(key); } catch { return null; } };
  const save = value => { try { localStorage.setItem(key, value); return true; } catch { return false; } };
  let started = false;
  function start() {
    if (started || blocked() || read() !== 'yes') return;
    started = true;
    !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
    window.fbq('set', 'autoConfig', false, '1186883053238715');
    window.fbq('init', '1186883053238715');
    window.fbq('track', 'PageView');
    const edition = document.getElementById('edition');
    if (edition && 'IntersectionObserver' in window) {
      const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) { if (!blocked() && read() === 'yes') window.fbq('track', 'ViewContent', { content_name: 'OBI-ISM digital edition', content_type: 'product' }); observer.disconnect(); } }, { threshold: 0.25 });
      observer.observe(edition);
    }
  }
  function show() {
    if (blocked()) return;
    document.getElementById('obi-marketing-choice')?.remove();
    const panel = document.createElement('aside');
    panel.id = 'obi-marketing-choice';
    panel.setAttribute('aria-label', 'Advertising cookie preferences');
    panel.innerHTML = '<p>May we use Meta advertising cookies to measure and improve our ads? <a href="/privacy">Privacy policy</a></p><div><button type="button" data-choice="no">Decline</button><button type="button" data-choice="yes">Allow</button></div>';
    panel.addEventListener('click', event => {
      const choice = event.target.closest('button')?.dataset.choice;
      if (!choice) return;
      if (!save(choice)) { panel.querySelector('p').textContent = 'Your browser could not save this preference. Advertising cookies will remain off.'; return; }
      panel.remove();
      if (choice === 'yes') start();
      else if (started) location.reload();
    });
    document.body.append(panel);
  }
  const style = document.createElement('style');
  style.textContent = '#obi-marketing-choice{position:fixed;z-index:99999;left:16px;right:16px;bottom:16px;margin:auto;max-width:660px;padding:20px 22px;background:#101820;color:#fff;border:1px solid #d5ac47;box-shadow:0 8px 30px #0005;font:15px/1.5 Arial,sans-serif}#obi-marketing-choice p{margin:0 0 14px}#obi-marketing-choice a{color:#e9c46a}#obi-marketing-choice div{display:flex;gap:10px;flex-wrap:wrap}#obi-marketing-choice button{cursor:pointer;border:1px solid #e9c46a;background:transparent;color:#fff;padding:10px 20px;font:700 14px Arial,sans-serif}#obi-marketing-choice button[data-choice=yes]{background:#e9c46a;color:#111}';
  document.head.append(style);
  window.OBI_META = Object.freeze({ track(event, details = {}) { if (!started || blocked() || read() !== 'yes') return; if (event === 'checkout_opened') window.fbq('track', 'InitiateCheckout', { currency: ['NGN','USD'].includes(details.currency) ? details.currency : undefined }); }, preferences: show });
  const ready = () => { if (read() === 'yes') start(); else if (!read()) show(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready, { once:true }); else ready();
})();
