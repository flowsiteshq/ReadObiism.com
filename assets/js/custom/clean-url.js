// Canonicalise old root-level .html URLs in the browser. Clean URLs are
// rewritten by Cloudflare; this also fixes old bookmarks and shared links.
(() => {
  const pages = new Set([
    "sales", "guide", "login", "reader", "redeem", "gift-confirmation", "bulk", "bulk-redeem",
    "bulk-confirmation", "verify-email", "terms", "privacy", "refund", "delete-account", "checkout", "preview", "blog", "devices", "security", "forgot-password", "guide-unsubscribe", "404",
  ]);
  const path = location.pathname;
  const match = path.match(/^\/([A-Za-z0-9_-]+)\.html$/);
  let clean = "";
  if (path === "/index.html") clean = "/";
  else if (match && pages.has(match[1])) clean = "/" + match[1];
  if (clean) history.replaceState(history.state, "", clean + location.search + location.hash);

  const aliases = new Map([
    ["/index.html", "/"], ["/sales.html", "/sales"], ["/guide.html", "/guide"],
    ["/login.html", "/login"], ["/reader.html", "/reader"], ["/redeem.html", "/redeem"],
    ["/gift-confirmation.html", "/gift-confirmation"], ["/bulk.html", "/bulk"],
    ["/bulk-redeem.html", "/bulk-redeem"], ["/bulk-confirmation.html", "/bulk-confirmation"],
    ["/verify-email.html", "/verify-email"], ["/terms.html", "/terms"],
    ["/privacy.html", "/privacy"], ["/refund.html", "/refund"],
    ["/delete-account.html", "/delete-account"], ["/checkout.html", "/checkout"],
    ["/preview.html", "/preview"], ["/blog.html", "/blog"], ["/devices.html", "/devices"],
    ["/security.html", "/security"], ["/forgot-password.html", "/forgot-password"],
    ["/guide-unsubscribe.html", "/guide-unsubscribe"], ["/404.html", "/404"],
    ["/admin/login.html", "/admin/login"], ["/admin/analytics.html", "/admin/analytics"],
    ["/admin/ad-tracking.html", "/admin/ad-tracking"], ["/admin/reporting.html", "/admin/reporting"],
    ["/admin/blog.html", "/admin/blog"], ["/admin/testimonials.html", "/admin/testimonials"],
    ["/admin/newsletters.html", "/admin/newsletters"], ["/admin/guide-contacts.html", "/admin/guide-contacts"],
    ["/admin/leads.html", "/admin/leads"],
  ]);
  document.querySelectorAll("a[href]").forEach((anchor) => {
    const href = anchor.getAttribute("href");
    if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("http")) return;
    try {
      const url = new URL(href, location.origin);
      const alias = aliases.get(url.pathname);
      if (url.origin === location.origin && alias) {
        anchor.setAttribute("href", alias + url.search + url.hash);
      }
    } catch { /* Leave malformed or browser-specific links unchanged. */ }
  });
})();
