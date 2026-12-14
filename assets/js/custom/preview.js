(() => {
  const api = (path, options = {}) => fetch(path, { credentials: "same-origin", ...options });
  const $ = (id) => document.getElementById(id);
  let selectedChapter = null;
  let account = null;
  let previewContext = {};
  try { previewContext = JSON.parse(sessionStorage.getItem("obi-ism.preview-context") || "{}"); } catch { previewContext = {}; }

  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);

  function renderCatalog(chapters) {
    const list = $("chapter-list");
    if (!chapters.length) {
      $("catalog-status").textContent = "The chapter catalogue is temporarily unavailable.";
      return;
    }
    $("catalog-status").textContent = "Choose one chapter. Your choice will be saved to your free reader account.";
    list.innerHTML = chapters.map((chapter) => `<button type="button" class="chapter-option" data-section="${escapeHtml(chapter.id)}"><small>${escapeHtml(chapter.label)}</small><strong>${escapeHtml(chapter.title)}</strong></button>`).join("");
    list.querySelectorAll(".chapter-option").forEach((button) => button.addEventListener("click", () => chooseChapter(button.dataset.section, chapters)));
  }

  function chooseChapter(sectionId, chapters) {
    selectedChapter = chapters.find((chapter) => chapter.id === sectionId) || null;
    if (!selectedChapter) return;
    document.querySelectorAll(".chapter-option").forEach((button) => button.classList.toggle("selected", button.dataset.section === sectionId));
    $("registration").hidden = false;
    $("selection-summary").textContent = `You selected ${selectedChapter.label}: ${selectedChapter.title}. Create your account to start the free opening excerpt.`;
    $("registration").scrollIntoView({ behavior: "smooth", block: "start" });
    if (account?.authenticated) $("preview-password").required = false;
  }

  function renderPreview(data) {
    const selected = data.selected;
    $("preview-reader").hidden = false;
    $("reader-title").textContent = selected.title;
    $("reader-meta").textContent = `${selected.label} · Free opening excerpt`;
    $("reader-chapters").innerHTML = data.chapters.map((chapter) => `<div class="reader-chapter ${chapter.selected ? "unlocked" : ""}"><small>${escapeHtml(chapter.label)}</small>${escapeHtml(chapter.title)}${chapter.locked ? "<small>LOCKED</small>" : ""}</div>`).join("");
    const paragraphs = selected.paragraphs.map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join("");
    $("preview-content").innerHTML = `<p class="chapter-label">${escapeHtml(selected.label)}</p><h3>${escapeHtml(selected.title)}</h3>${paragraphs}<div class="preview-end"><p class="eyebrow">FREE PREVIEW ENDS HERE</p><div class="preview-blur" aria-hidden="true"></div><div class="preview-blur" aria-hidden="true"></div><div class="paywall"><p class="eyebrow">CONTINUE READING</p><h3>${escapeHtml(data.paywall.title)}</h3><p>${escapeHtml(data.paywall.message)}</p><a href="${escapeHtml(data.paywall.checkoutUrl)}">UNLOCK THE COMPLETE EDITION →</a></div></div>`;
    $("preview-reader").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function loadPreview(previewId) {
    const response = await api(`/api/preview?preview_id=${encodeURIComponent(previewId)}`, { cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "The preview could not be loaded.");
    renderPreview(data);
  }

  async function loadAccount() {
    const response = await api("/api/account/access", { cache: "no-store" });
    if (!response.ok) return null;
    account = await response.json().catch(() => null);
    if (previewContext.name) $("preview-name").value = String(previewContext.name).slice(0, 80);
    if (previewContext.marketing === true) $("preview-marketing").checked = true;
    if (account?.authenticated) {
      $("preview-email").value = account.email || "";
      $("preview-password").required = false;
      $("preview-password").closest("label").hidden = true;
      $("registration-title").textContent = "Start your free chapter.";
      $("selection-summary").textContent = "Your account is ready. Start the selected chapter preview.";
    }
    return account;
  }

  async function registerOrSignIn(email, password) {
    if (account?.authenticated) return;
    const register = await api("/api/account/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (register.ok) return;
    const registerBody = await register.json().catch(() => ({}));
    if (register.status !== 409) throw new Error(registerBody.error || "Could not create your account.");
    const login = await api("/api/account/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (!login.ok) {
      const loginBody = await login.json().catch(() => ({}));
      throw new Error(loginBody.error || "This email is already registered. Check your password or sign in first.");
    }
  }

  $("preview-register").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!selectedChapter) return;
    const status = $("registration-status");
    const button = event.currentTarget.querySelector("button[type=submit]");
    const name = $("preview-name").value.trim();
    const email = $("preview-email").value.trim().toLowerCase();
    const password = $("preview-password").value;
    button.disabled = true;
    status.textContent = "Preparing your reader…";
    try {
      await registerOrSignIn(email, password);
      const response = await api("/api/preview/start", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ section_id: selectedChapter.id, reader_name: name, marketing: $("preview-marketing").checked, visitor_key: previewContext.visitorKey || "", attribution: previewContext.attribution || null }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not start the free preview.");
      if (data.purchased && data.sessionId) {
        location.assign(`/reader?session_id=${encodeURIComponent(data.sessionId)}`);
        return;
      }
      try { sessionStorage.removeItem("obi-ism.preview-context"); } catch {}
      await loadPreview(data.previewId);
      $("registration").hidden = true;
      status.textContent = "";
    } catch (error) {
      status.textContent = error.message || "Could not start the free preview.";
    } finally {
      button.disabled = false;
    }
  });

  Promise.all([
    api("/api/preview/catalog", { cache: "no-store" }).then((response) => response.json()),
    loadAccount(),
  ]).then(([catalog]) => renderCatalog(catalog.chapters || [])).catch(() => { $("catalog-status").textContent = "The chapter catalogue is temporarily unavailable. Please try again."; });
})();
