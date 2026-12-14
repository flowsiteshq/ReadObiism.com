(() => {
  const noop = Object.freeze({ track() {}, attribution: () => null });
  if (navigator.globalPrivacyControl || navigator.doNotTrack === '1' || window.doNotTrack === '1' || !window.crypto?.getRandomValues) {
    window.OBI_ANALYTICS = noop; return;
  }
  const path = location.pathname;
  let page = '';
  if (path === '/' || path === '/index.html' || path === '/checkout.html' || path === '/checkout') page = 'landing';
  else if (/^\/sales(?:\.html)?\/?$/.test(path)) page = 'sales';
  else if (/^\/guide(?:\.html)?\/?$/.test(path)) page = 'guide';
  else if (/^\/blog(?:\.html)?\/?$/.test(path)) page = 'journal';
  else if (/^\/api\/blog\/post\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path)) page = 'article:' + path.split('/').pop();
  else if (/^\/bulk(?:\.html)?\/?$/.test(path)) page = 'bulk';
  else if (/^\/login(?:\.html)?\/?$/.test(path)) page = 'sign_in';
  else if (/^\/reader(?:\.html)?\/?$/.test(path)) page = 'reader';
  if (!page) { window.OBI_ANALYTICS = noop; return; }

  // Retain only a broad source and strictly sanitized campaign tags, never emails or raw URLs.
  const allowedSources = ['meta', 'google', 'youtube', 'tiktok', 'whatsapp', 'email', 'organic', 'direct', 'other'];
  const allowedEvents = new Set([
    'page_view', 'scroll_50', 'preface_view', 'guide_signup', 'guide_delivered', 'lead_captured', 'lead_popup_shown', 'lead_popup_dismissed', 'lead_popup_cta', 'checkout_attempt', 'checkout_details_completed', 'checkout_opened',
    'payment_initialized', 'payment_handoff', 'payment_initialization_failed', 'payment_success',
    'purchase_recorded', 'edition_unlocked', 'reader_opened', 'payment_verification_failed', 'payment_timeout',
    'checkout_review', 'checkout_sign_in', 'checkout_auth_completed', 'checkout_price_changed',
    'checkout_duplicate', 'checkout_invalid_email', 'checkout_quote_failed', 'checkout_failed',
    'checkout_cancelled', 'checkout_review_cancelled', 'checkout_gift_details', 'checkout_resume',
  ]);
  const tagPattern = /^[a-z0-9_-]{1,40}$/;

  function sanitizeTag(value) {
    const clean = String(value || '').trim().toLowerCase();
    return tagPattern.test(clean) ? clean : '';
  }

  function sessionAttribution() {
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem('obi-ism.analytics-attribution') || 'null'); } catch {}
    let savedSource = '';
    try { savedSource = sessionStorage.getItem('obi-ism.analytics-source') || ''; } catch {}
    const params = new URLSearchParams(location.search || '');
    const tagged = (params.get('utm_source') || '').toLowerCase();
    const medium = (params.get('utm_medium') || '').toLowerCase();
    const campaign = sanitizeTag(params.get('utm_campaign'));
    const content = sanitizeTag(params.get('utm_content'));
    let source = '';
    if (tagged) {
      if (/^(facebook|fb|instagram|ig|meta)$/.test(tagged)) source = 'meta';
      else if (/^(google|googleads)$/.test(tagged)) source = 'google';
      else if (/^(youtube|yt)$/.test(tagged)) source = 'youtube';
      else if (/^(tiktok|tik_tok)$/.test(tagged)) source = 'tiktok';
      else if (/^(organic|seo|search)$/.test(tagged)) source = 'organic';
      else if (/^(whatsapp|wa)$/.test(tagged)) source = 'whatsapp';
      else if (/^(email|newsletter)$/.test(tagged) || medium === 'email') source = 'email';
      else source = 'other';
    } else if (allowedSources.includes(saved?.source)) {
      source = saved.source;
    } else if (allowedSources.includes(savedSource)) {
      source = savedSource;
    } else if (document.referrer) {
      try {
        const host = new URL(document.referrer).hostname.toLowerCase();
        if (host === 'facebook.com' || host.endsWith('.facebook.com') || host === 'instagram.com' || host.endsWith('.instagram.com')) source = 'meta';
        else if (host === 'google.com' || host.endsWith('.google.com')) source = 'google';
        else if (host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be') source = 'youtube';
        else if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) source = 'tiktok';
        else if (host === 'whatsapp.com' || host.endsWith('.whatsapp.com')) source = 'whatsapp';
        else source = 'other';
      } catch {
        source = 'other';
      }
    } else {
      source = 'direct';
    }
    const basePage = page.startsWith('article:') ? 'article' : page;
    const landingPage = saved?.landing_page || (basePage === 'sign_in' ? 'landing' : basePage);
    const next = {
      landing_page: landingPage,
      source,
      medium: sanitizeTag(medium),
      campaign: campaign || sanitizeTag(saved?.campaign),
      content: content || sanitizeTag(saved?.content),
      term: sanitizeTag(params.get('utm_term')),
      ad_set: sanitizeTag(params.get('utm_adset') || params.get('adset')),
      ad: sanitizeTag(params.get('utm_ad') || params.get('ad')),
    };
    try {
      sessionStorage.setItem('obi-ism.analytics-source', source);
      sessionStorage.setItem('obi-ism.analytics-attribution', JSON.stringify(next));
    } catch {}
    let first = null;
    try { first = JSON.parse(localStorage.getItem('obi-ism.first-touch-attribution') || 'null'); } catch {}
    if (!first) {
      first = { ...next };
      try { localStorage.setItem('obi-ism.first-touch-attribution', JSON.stringify(first)); } catch {}
    }
    return { ...next, first_touch: first, latest: next };
  }

  let memoryDay = '', memoryId = '';
  function visitor() {
    const day = new Date(Date.now() + 3600000).toISOString().slice(0, 10);
    if (memoryDay === day && memoryId) return memoryId;
    try {
      const record = JSON.parse(localStorage.getItem('obi-ism.analytics-daily') || 'null');
      if (record?.day === day && /^[a-f0-9]{32}$/.test(record.id)) {
        memoryDay = day; memoryId = record.id; return memoryId;
      }
    } catch {}
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    memoryId = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    memoryDay = day;
    try { localStorage.setItem('obi-ism.analytics-daily', JSON.stringify({ day, id: memoryId })); } catch {}
    return memoryId;
  }

  function visitorKey() {
    const key = 'obi-ism.marketing-visitor';
    try {
      const saved = localStorage.getItem(key) || '';
      if (/^[a-f0-9]{32}$/.test(saved)) return saved;
      const bytes = new Uint8Array(16); crypto.getRandomValues(bytes);
      const value = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(key, value); return value;
    } catch { return ''; }
  }

  function track(event, details = {}) {
    try { window.OBI_META?.track(event, details); } catch {}
    if (!allowedEvents.has(event)) return;
    const currency = ['NGN', 'USD'].includes(details.currency) ? details.currency : 'none';
    const mode = ['self', 'gift', 'bulk'].includes(details.mode) ? details.mode : 'none';
    const attr = sessionAttribution();
    const payload = JSON.stringify({ event, page, currency, mode, visitor: visitor(), visitor_key: visitorKey(), source: attr.source, medium: attr.medium, campaign: attr.campaign, content: attr.content, term: attr.term, ad_set: attr.ad_set, ad: attr.ad, landing_page: attr.landing_page });
    try {
      fetch('/api/metrics/events', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: payload,
        credentials: 'same-origin',
        keepalive: true,
      }).catch(() => {});
    } catch {}
  }

  window.OBI_ANALYTICS = Object.freeze({
    track,
    attribution: () => ({ ...sessionAttribution() }),
    visitorKey,
  });
  track('page_view');
})();
