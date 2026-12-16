(() => {
  let shown = false;
  const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[character]);
  const firstName = (access) => {
    const raw = access.readerName || String(access.email || "").split("@")[0].replace(/[._-]+/g, " ");
    return raw ? raw.split(/\s+/).filter(Boolean).map((part) => part[0].toUpperCase() + part.slice(1)).join(" ") : "there";
  };
  const show = async () => {
    if (shown || !document.querySelector(".reader-shell")) return;
    try {
      const response = await window.OBI_API.fetch("/api/account/access", { cache: "no-store" });
      const access = await response.json().catch(() => ({}));
      if (!response.ok || !access.authenticated || !access.access) return;
      shown = true;
      const notice = document.querySelector('.notice');
      if (notice && /access is tied to this purchase and this device/i.test(notice.textContent || '')) {
        notice.textContent = 'Your access follows your account. Sign in on any supported device to continue reading.';
      }
      document.querySelectorAll('.toc-license-note, .certificate-note').forEach((element) => {
        if (/one active device|bound to this device|device at a time/i.test(element.textContent || '')) {
          element.textContent = 'Your edition is linked to your account and available on your signed-in devices.';
        }
      });
      const footer = document.querySelector('.footer-note');
      if (footer && !footer.querySelector('a[href="/devices.html"]')) {
        footer.insertAdjacentHTML('beforeend', ' <a href="/devices.html">Manage my devices</a>');
      }
      const current = document.querySelector(".chapter-label")?.textContent?.trim();
      const banner = document.createElement("aside");
      banner.className = "reader-welcome";
      banner.innerHTML = `<div><p class="eyebrow">WELCOME BACK, ${escape(firstName(access)).toUpperCase()}</p><p class="copy">Your OBI-ISM edition is active on this device. ${current ? `You are reading ${escape(current)}.` : "Continue reading where you stopped."}</p></div><div class="reader-welcome-actions"><button type="button" data-continue>CONTINUE READING</button><a href="/devices.html">VIEW DEVICE HISTORY</a></div>`;
      const shell = document.querySelector(".reader-shell");
      shell.prepend(banner);
      banner.querySelector("[data-continue]")?.addEventListener("click", () => banner.remove());
    } catch { /* The reader remains fully usable if the welcome request fails. */ }
  };
  const observer = new MutationObserver(() => { if (document.querySelector(".reader-shell")) { observer.disconnect(); setTimeout(show, 500); } });
  observer.observe(document.body, { childList: true, subtree: true });
  setTimeout(show, 1800);
})();
