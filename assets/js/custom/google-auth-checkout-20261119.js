(() => {
  const api = window.OBI_API.fetch;
  const message = (text) => {
    const element = document.getElementById("google-message");
    if (element) element.textContent = text;
  };
  const container = document.getElementById("google-signin");
  const buttonHost = document.getElementById("google-button");
  const params = new URLSearchParams(location.search);
  const next = params.get("next");
  const seat = params.get("seat");
  const destinations = { checkout: window.OBI_API.checkoutDestination?.() || "/?checkout=continue#edition", "bulk-redeem": "/bulk-redeem", bulk: "/bulk", "bulk-confirmation": "/bulk-confirmation" };
  const tokenFor = (sessionId) => {
    const key = `obi-ism.reader-device.${sessionId}`;
    let token = localStorage.getItem(key);
    if (!token) {
      const bytes = typeof crypto !== "undefined" && crypto.getRandomValues ? crypto.getRandomValues(new Uint8Array(48)) : Uint8Array.from({ length: 48 }, () => Math.floor(Math.random() * 256));
      const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
      token = [...bytes].map((byte) => alphabet[byte % alphabet.length]).join("");
      localStorage.setItem(key, token);
    }
    return token;
  };

  async function continueAfterSignIn(body) {
    if (body.token) localStorage.setItem("obi-ism.session-token", body.token);
    else localStorage.removeItem("obi-ism.session-token");
    if (body.deviceTransferRequired && body.access && body.sessionId && next !== "checkout" && next !== "bulk" && next !== "bulk-redeem") {
      const token = tokenFor(body.sessionId);
      buttonHost.innerHTML = `<p>Another device is currently reading this edition. Move access here?</p><button type="button" id="google-transfer-confirm">USE THIS DEVICE</button><button type="button" id="google-transfer-cancel">KEEP CURRENT DEVICE</button>`;
      document.getElementById("google-transfer-cancel").onclick = () => message("Your current device remains active.");
      document.getElementById("google-transfer-confirm").onclick = async () => {
        const button = document.getElementById("google-transfer-confirm"); button.disabled = true; message("Moving your editionâ€¦");
        const response = await api("/api/account/devices", { method: "POST", headers: { "content-type": "application/json", "x-obi-device-token": token }, body: JSON.stringify({ action: "transfer", device_token: token }) });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) { button.disabled = false; message(result.error || "Could not move your edition."); return; }
        continueAfterSignIn({ ...body, deviceTransferRequired: false });
      };
      return;
    }
    if (next === "bulk-redeem") {
      location.assign("/bulk-redeem" + (seat ? "?seat=" + encodeURIComponent(seat) : ""));
      return;
    }
    if (Object.prototype.hasOwnProperty.call(destinations, next)) {
      location.assign(destinations[next]);
      return;
    }
    if (body.access && body.sessionId) {
      location.assign("/reader?session_id=" + encodeURIComponent(body.sessionId));
      return;
    }
    if (body.access) {
      location.assign("/reader");
      return;
    }
    const pending = location.hostname === "127.0.0.1" && location.port === "5514"
      ? localStorage.getItem("obi-ism.local-pending-paystack")
      : "";
    if (/^obi_[a-z0-9]{16,64}$/.test(pending || "")) {
      location.assign("/reader?session_id=" + encodeURIComponent(pending));
      return;
    }
    message("Signed in with Google, but no active edition was found for this account. Return to the website to complete checkout.");
  }

  async function handleCredential(response) {
    message("Signing you in…");
    try {
      const result = await api("/api/account/google", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ credential: response.credential }),
      });
      const body = await result.json().catch(() => ({}));
      if (!result.ok) throw new Error(body.error || "Google sign-in failed.");
      await continueAfterSignIn(body);
    } catch (error) {
      message(error.message || "Google sign-in failed.");
    }
  }

  (async () => {
    try {
      const response = await api("/api/auth/config", { cache: "no-store" });
      if (!response.ok) return;
      const config = await response.json().catch(() => ({}));
      if (!config.googleClientId || config.features?.google_signin === false) {
        container.hidden = true;
        return;
      }
      container.hidden = false;
      await new Promise((resolve, reject) => {
        if (window.google?.accounts?.id) return resolve();
        const script = document.createElement("script");
        script.src = "https://accounts.google.com/gsi/client";
        script.async = true;
        script.defer = true;
        script.onload = resolve;
        script.onerror = reject;
        document.head.append(script);
      });
      google.accounts.id.initialize({
        client_id: config.googleClientId,
        callback: handleCredential,
        auto_select: false,
        cancel_on_tap_outside: true,
      });
      google.accounts.id.renderButton(buttonHost, {
        theme: "outline",
        size: "large",
        text: "continue_with",
        shape: "pill",
        width: 300,
      });
    } catch {
      container.hidden = false;
      message("Google sign-in could not load. Use your phone or email below.");
    }
  })();
})();
