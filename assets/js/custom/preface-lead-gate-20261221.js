(() => {
  if (window.OBI_PREFACE_LEAD_GATE) return;
  const KEY = 'obi.preface.lead-captured';
  const notice = 'I would like to receive OBI-ISM emails, including two follow-ups in the next five days and future stories and updates. I can unsubscribe at any time.';
  const css = `
    .preface-lead-gate{position:fixed;inset:0;z-index:99999;display:grid;place-items:center;padding:18px;background:rgba(4,16,12,.72);backdrop-filter:blur(4px)}
    .preface-lead-gate-card{width:min(440px,100%);background:#f7f3e9;color:#1c211d;border:1px solid #d3c7a9;border-radius:14px;padding:24px;box-shadow:0 24px 70px rgba(0,0,0,.35);font-family:inherit}
    .preface-lead-gate-card h2{margin:0 0 8px;font-family:Georgia,"Times New Roman",serif;font-size:28px;line-height:1.15;color:#163c2d}
    .preface-lead-gate-card p{margin:0 0 16px;line-height:1.6;font-size:14px;color:#4c514a}
    .preface-lead-gate-card label{display:block;font-size:12px;font-weight:700;letter-spacing:.06em;color:#4a4335;margin:0 0 6px}
    .preface-lead-gate-card input{width:100%;box-sizing:border-box;border:1px solid #c9bfa7;border-radius:8px;padding:12px 13px;font:inherit;font-size:15px;background:#fff;color:#1c211d;margin-bottom:12px}
    .preface-lead-gate-card .gate-consent{display:flex;gap:9px;align-items:flex-start;font-size:12px;line-height:1.5;color:#4c514a;font-weight:400;letter-spacing:0;margin:4px 0 14px}
    .preface-lead-gate-card .gate-consent input{width:auto;margin:2px 0 0}
    .preface-lead-gate-card button{width:100%;border:0;border-radius:8px;background:#b88917;color:#fff;font-weight:800;letter-spacing:.04em;padding:14px 16px;font:inherit;cursor:pointer}
    .preface-lead-gate-card button:disabled{opacity:.65;cursor:wait}
    .preface-lead-gate-card .gate-close{width:auto;background:transparent;color:#5b6059;font-weight:600;padding:8px;margin-top:8px}
    .preface-lead-gate-error{min-height:20px;margin:8px 0 0;color:#9b2c2c;font-size:13px}
  `;
  const style = document.createElement('style'); style.textContent = css; document.head.appendChild(style);

  let unlockAction = null;
  const unlocked = () => {
    try { return sessionStorage.getItem(KEY) === '1'; } catch { return false; }
  };
  const markUnlocked = () => { try { sessionStorage.setItem(KEY, '1'); } catch {} };

  const close = () => {
    document.querySelector('.preface-lead-gate')?.remove();
    unlockAction = null;
  };

  const proceed = () => {
    const action = unlockAction;
    markUnlocked();
    close();
    if (!action) return;
    if (action.details) {
      action.details.open = true;
      action.details.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (action.href) {
      location.href = action.href;
    }
    action.onProceed?.();
  };

  const submit = async (dialog) => {
    const email = dialog.querySelector('[name=email]').value.trim();
    const name = dialog.querySelector('[name=name]').value.trim();
    const consent = dialog.querySelector('[name=consent]').checked;
    const error = dialog.querySelector('.preface-lead-gate-error');
    const button = dialog.querySelector('button[type=submit]');
    error.textContent = '';
    if (!/^\S+@\S+\.\S+$/.test(email)) { error.textContent = 'Enter a valid email address.'; return; }
    const visitorKey = () => {
      const direct = window.OBI_ANALYTICS?.visitorKey?.();
      if (direct) return direct;
      const key = 'obi-ism.marketing-visitor';
      try {
        const saved = localStorage.getItem(key) || '';
        if (/^[a-f0-9]{32}$/.test(saved)) return saved;
        const bytes = new Uint8Array(16); crypto.getRandomValues(bytes);
        const value = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
        localStorage.setItem(key, value); return value;
      } catch { return ''; }
    };
    const apiFetch = window.OBI_API?.fetch || ((url, options) => fetch(url, options));
    button.disabled = true; button.textContent = 'Opening the preface...';
    try {
      const response = await apiFetch('/api/guide/request', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email,
          name,
          source: unlockAction?.source || 'preface',
          lead_magnet: unlockAction?.leadMagnet || 'free_preface',
          marketing: consent,
          privacy_policy_version: 'preface-gate-20261221',
          visitor_key: visitorKey(),
          attribution: window.OBI_ANALYTICS?.attribution?.() || null,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not save your details. Please try again.');
      proceed();
    } catch (e) {
      error.textContent = e.message || 'Could not save your details. Please try again.';
      button.disabled = false; button.textContent = 'READ THE FREE PREFACE';
    }
  };

  const open = (action) => {
    if (unlocked()) {
      unlockAction = action;
      proceed();
      return;
    }
    close();
    unlockAction = action;
    const dialog = document.createElement('div');
    dialog.className = 'preface-lead-gate';
    dialog.innerHTML = '<section class="preface-lead-gate-card" role="dialog" aria-modal="true" aria-labelledby="preface-gate-title"><h2 id="preface-gate-title">Read the free preface</h2><p>Leave your email first and we will send you the link again in case you lose it.</p><form><label for="preface-gate-email">EMAIL ADDRESS</label><input id="preface-gate-email" name="email" type="email" autocomplete="email" required placeholder="you@example.com"><label for="preface-gate-name">YOUR NAME (OPTIONAL)</label><input id="preface-gate-name" name="name" type="text" autocomplete="name" maxlength="80" placeholder="Your name"><label class="gate-consent"><input type="checkbox" name="consent" checked><span>' + notice + '</span></label><p class="preface-lead-gate-error" role="alert"></p><button type="submit">READ THE FREE PREFACE</button></form><button type="button" class="gate-close">Not now</button></section>';
    dialog.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); void submit(dialog); });
    dialog.querySelector('.gate-close').addEventListener('click', close);
    dialog.addEventListener('click', (e) => { if (e.target === dialog) close(); });
    document.body.appendChild(dialog);
    dialog.querySelector('[name=email]').focus();
  };

  const prefaceLink = (el) => {
    const href = el.getAttribute('href') || '';
    const text = (el.textContent || '').toLowerCase();
    return href.includes('preface') || href.includes('#preface') || text.includes('read the free preface') || text.includes('read the preface');
  };

  document.addEventListener('click', (event) => {
    const summary = event.target.closest?.('#preface-text > summary, details#preface-text summary');
    if (summary) {
      event.preventDefault();
      open({ details: summary.closest('details') });
      return;
    }
    const link = event.target.closest?.('a');
    if (!link || !prefaceLink(link)) return;
    const url = new URL(link.href, location.href);
    if (url.pathname === location.pathname && url.hash === '#preface') {
      const details = document.querySelector('#preface-text');
      if (details) {
        event.preventDefault();
        open({ details });
      }
      return;
    }
    event.preventDefault();
    open({ href: link.href });
  }, true);

  window.OBI_PREFACE_LEAD_GATE = { open, close };
})();
