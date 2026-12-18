// Shared browser API connection for the public website and reader.
// Production and the local proxy use the same origin. Other loopback previews
// use the explicitly configured local proxy; no live API is selected locally.
(() => {
  // Admin surfaces must never be clickjackable. The edge header rule is the
  // primary control; this breaks out of or hides a frame when loaded directly.
  if (/^\/(?:admin|dashboard)\//.test(location.pathname)) {
    try {
      if (window.top !== window.self) window.top.location = window.self.location.href;
    } catch {
      document.documentElement.hidden = true;
    }
  }
  const base = (location.protocol === "http:" && ["127.0.0.1", "localhost"].includes(location.hostname) && location.port !== "5514")
    ? "http://127.0.0.1:5514"
    : "";
  const apiFetch = (path, options = {}) => {
    let token = ""; try { token = localStorage.getItem("obi-ism.session-token") || ""; } catch {}
    const standalone = window.matchMedia?.("(display-mode: standalone)")?.matches || window.navigator.standalone;
    return fetch(`${base}${path}`, {
      ...options,
      credentials: "include",
      headers: { ...(options.headers || {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...(standalone ? { "x-obi-pwa": "1" } : {}) },
    });
  };
  window.OBI_API = Object.freeze({ fetch: apiFetch });
})();
