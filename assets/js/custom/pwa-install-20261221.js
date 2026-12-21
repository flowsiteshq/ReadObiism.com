(() => {
  if (window.OBI_PWA) return;
  const DISMISS_KEY = 'obi-ism.pwa-install-dismissed';
  const ua = navigator.userAgent || '';
  const isAndroid = /android/i.test(ua);
  const isIOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isInApp = /FBAN|FBAV|FB_IAB|Instagram|Messenger|Line\/|WhatsApp|TikTok|Snapchat|MicroMessenger|LinkedInApp|Twitter/i.test(ua);
  const isChromeAndroid = isAndroid && /Chrome\//i.test(ua) && !/EdgA|EdgiOS|OPR|SamsungBrowser|Firefox|FxiOS|YaBrowser|UCBrowser/i.test(ua);
  const isSamsung = isAndroid && /SamsungBrowser/i.test(ua);
  const isEdge = isAndroid && /EdgA/i.test(ua);
  const isFirefox = /Firefox|FxiOS/i.test(ua);
  let deferredPrompt = null;
  let installed = false;
  let helpOpen = false;

  const isStandalone = () => {
    try {
      return Boolean(window.matchMedia?.('(display-mode: standalone)').matches || window.matchMedia?.('(display-mode: minimal-ui)').matches || navigator.standalone === true);
    } catch { return false; }
  };
  const wasDismissed = () => {
    try { return sessionStorage.getItem(DISMISS_KEY) === '1'; } catch { return false; }
  };
  const markDismissed = () => {
    try { sessionStorage.setItem(DISMISS_KEY, '1'); } catch {}
  };
  function helpCopy() {
    if (isInApp && isAndroid) return 'You are viewing this page inside an app browser. Tap <strong>OPEN IN CHROME</strong>, then install OBI-ISM from Chrome. You can also continue reading in this browser.';
    if (isInApp && isIOS) return 'You are viewing this page inside an app browser. Tap the menu and choose <strong>Open in Safari</strong>, then tap Share and choose <strong>Add to Home Screen</strong>.';
    if (isAndroid && isChromeAndroid) return 'Tap <strong>INSTALL APP</strong> above. If the install window does not open, open Chrome’s <strong>⋮</strong> menu and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>. If you do not see it, reload this page once and try again.';
    if (isSamsung) return 'Open Samsung Internet’s menu and choose <strong>Add page to</strong> → <strong>Home screen</strong> (or <strong>Install app</strong>).';
    if (isEdge) return 'Open Edge’s menu and choose <strong>Install app</strong> or <strong>Add to phone</strong>.';
    if (isFirefox) return 'Open Firefox’s menu and choose <strong>Install</strong> or <strong>Add to Home screen</strong>.';
    if (isIOS) return 'On iPhone or iPad, open this page in Safari, tap Share, then choose <strong>Add to Home Screen</strong>. You can also continue in this browser.';
    if (isAndroid) return 'Tap <strong>INSTALL APP</strong> above. If no install window opens, open your browser menu and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.';
    return 'On desktop, use the install icon in your browser address bar or menu. You can also continue in this browser.';
  }
  function chromeIntent() {
    return 'intent://readobiism.com/reader#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=' + encodeURIComponent('https://readobiism.com/reader') + ';end';
  }
  function refreshInstallUI() {
    const button = document.getElementById('reader-install');
    const help = document.getElementById('reader-install-help');
    const wrap = document.getElementById('reader-install-wrap');
    if (!button || !help || !wrap) return;
    if (installed || isStandalone() || wasDismissed()) { wrap.hidden = true; return; }
    wrap.hidden = false;
    button.hidden = false;
    button.textContent = isAndroid && isInApp ? 'OPEN IN CHROME' : 'INSTALL APP';
    if (help.dataset.copy !== '1') { help.innerHTML = helpCopy(); help.dataset.copy = '1'; }
    help.hidden = !helpOpen;
    let stay = document.getElementById('reader-install-dismiss');
    if (!stay) {
      stay = document.createElement('button');
      stay.type = 'button';
      stay.id = 'reader-install-dismiss';
      stay.className = 'reader-install';
      stay.textContent = 'CONTINUE IN BROWSER';
      button.after(stay);
    }
  }
  async function promptInstall() {
    const event = deferredPrompt;
    if (event) {
      deferredPrompt = null;
      helpOpen = false;
      try {
        event.prompt();
        const choice = await event.userChoice.catch(() => null);
        if (choice?.outcome === 'accepted') {
          installed = true;
          const wrap = document.getElementById('reader-install-wrap');
          if (wrap) wrap.hidden = true;
          return;
        }
      } catch { /* Fall back to the browser instructions below. */ }
      refreshInstallUI();
      return;
    }
    helpOpen = !helpOpen;
    const help = document.getElementById('reader-install-help');
    if (help) {
      help.hidden = !helpOpen;
      if (helpOpen) help.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    if (isAndroid && isInApp) location.href = chromeIntent();
  }
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
    helpOpen = false;
    refreshInstallUI();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installed = true;
    const wrap = document.getElementById('reader-install-wrap');
    if (wrap) wrap.hidden = true;
  });
  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (target.closest('#reader-install')) {
      event.preventDefault();
      void promptInstall();
      return;
    }
    if (target.closest('#reader-install-dismiss')) {
      event.preventDefault();
      markDismissed();
      const wrap = document.getElementById('reader-install-wrap');
      if (wrap) wrap.hidden = true;
    }
  });
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then((registration) => registration.update?.().catch(() => {}))
      .catch(() => {});
  }
  const mount = () => {
    refreshInstallUI();
    const app = document.getElementById('app');
    if (app && 'MutationObserver' in window) {
      let queued = false;
      new MutationObserver(() => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => { queued = false; refreshInstallUI(); });
      }).observe(app, { childList: true });
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
  window.addEventListener('pageshow', refreshInstallUI);
  window.OBI_PWA = { refreshInstallUI, promptInstall, canPrompt: () => Boolean(deferredPrompt) };
})();
