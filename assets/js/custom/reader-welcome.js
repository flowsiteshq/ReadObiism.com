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
      const applyFontScale = scale => { document.documentElement.style.setProperty("--reader-font-scale", String(scale)); };
      const style = document.createElement("style"); style.textContent = ".reading p { font-size: calc(1.125rem * var(--reader-font-scale, 1)); }"; document.head.append(style);
      const prefs = await window.OBI_API.fetch("/api/account/reader-preferences").then(r=>r.ok?r.json():{}).catch(()=>({}));
      applyFontScale(prefs.fontScale || 1);
      const current = document.querySelector(".chapter-label")?.textContent?.trim();
      const banner = document.createElement("aside");
      banner.className = "reader-welcome";
      banner.innerHTML = `<div><p class="eyebrow">WELCOME BACK, ${escape(firstName(access)).toUpperCase()}</p><p class="copy">Your OBI-ISM edition is active on this device. ${current ? `You are reading ${escape(current)}.` : "Continue reading where you stopped."}</p></div><div class="reader-welcome-actions"><button type="button" data-continue>CONTINUE READING</button><button type="button" data-assistant>WELCOME ASSISTANT</button><a href="/devices.html">MY DEVICES</a><label>Text size <select data-font-size><option value="0.85">Small</option><option value="1">Default</option><option value="1.2">Large</option><option value="1.5">Extra large</option></select></label></div>`;
      const shell = document.querySelector(".reader-shell");
      shell.prepend(banner);
      const font= banner.querySelector("[data-font-size]"); font.value=String(prefs.fontScale || 1);
      font.addEventListener("change",async()=>{
        const value=Number(font.value); applyFontScale(value);
        try { await window.OBI_API.fetch("/api/account/reader-preferences",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({fontScale:value})}); } catch {}
      });
      banner.querySelector("[data-continue]")?.addEventListener("click", () => banner.remove());
      banner.querySelector("[data-assistant]")?.addEventListener("click", () => {
        if (banner.querySelector(".welcome-assistant")) { banner.querySelector(".welcome-assistant").remove(); return; }
        const panel = document.createElement("section");
        panel.className = "welcome-assistant";
        panel.setAttribute("aria-label","Reading assistant");
        panel.innerHTML = '<p>How can I help you with your edition?</p><form data-ask><label>Ask about reading or using your account <input maxlength="240" required placeholder="Find my bookmarks"></label><button type="submit">ASK</button></form><p data-reply role="status"></p><div class="reader-welcome-actions"><button type="button" data-action="resume">Resume reading</button><button type="button" data-action="chapters">Bookmarks &amp; notes</button><button type="button" data-action="search">Search book</button><a href="/devices.html">Manage devices</a></div>';
        banner.append(panel);
        panel.querySelector("[data-ask]").addEventListener("submit",async event=>{
          event.preventDefault();
          const form=event.currentTarget, output=panel.querySelector("[data-reply]"), button=form.querySelector("button");
          button.disabled=true; output.textContent="Finding the best option…";
          try {
            const response=await window.OBI_API.fetch("/api/account/reader-assistant",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({query:form.querySelector("input").value})});
            const result=await response.json();
            if(!response.ok)throw Error(result.error||"Assistant unavailable");
            const options={resume:"Resume reading",chapters:"Open chapters, notes and bookmarks",search:"Open book search",devices:"Manage your devices",help:"Choose one of the actions below."};
            output.textContent=options[result.action]||options.help;
            if(result.action==="devices") panel.querySelector('a[href="/devices.html"]').focus();
            else panel.querySelector('[data-action="'+result.action+'"]')?.focus();
          } catch(error) { output.textContent=error.message||"Please use the options below."; }
          finally{button.disabled=false;}
        });
        panel.addEventListener("click", event => {
          const action=event.target.closest("[data-action]")?.dataset.action;
          if (action === "resume") banner.remove();
          if (action === "chapters") document.getElementById("chapter-toggle")?.click();
          if (action === "search") document.getElementById("search-open")?.click();
        });
      });
    } catch { /* The reader remains fully usable if the welcome request fails. */ }
  };
  const observer = new MutationObserver(() => { if (document.querySelector(".reader-shell")) { observer.disconnect(); setTimeout(show, 500); } });
  observer.observe(document.body, { childList: true, subtree: true });
  setTimeout(show, 1800);
})();
