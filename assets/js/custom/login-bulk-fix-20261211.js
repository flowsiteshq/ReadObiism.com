(() => {
  const apiFetch = window.OBI_API.fetch;
  const ARROW = '<svg class="arrow-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><path d="M5 12h14"></path><path d="M12 5l7 7-7 7"></path></svg>';
  let mode = "login";
  const form = document.getElementById("form");
  const submit = document.getElementById("submit");
  const message = document.getElementById("message");
  const heading = document.getElementById("heading");
  const sub = document.getElementById("sub");
  const sign = document.getElementById("sign-tab");
  const create = document.getElementById("create-tab");
  const identifier = document.getElementById("identifier");
  const password = document.getElementById("password");
  const forgot = document.getElementById("forgot-password");
  const checkoutLink = document.getElementById("checkout-link");
  const supportLink = document.getElementById("account-support-link");
  const params = new URLSearchParams(location.search);
  const activation = /^obi_[a-z0-9]{16,64}$/.test(params.get("activate") || "") ? params.get("activate") : "";
  const destinations = {
    "bulk-redeem": "/bulk-redeem",
    bulk: "/bulk",
    "bulk-confirmation": "/bulk-confirmation",
    reader: "/reader",
    security: "/security",
    checkout: window.OBI_API.checkoutDestination?.() || "/?checkout=continue#edition",
  };
  const deviceAlphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
  const newDeviceToken = () => {
    const bytes = typeof crypto !== "undefined" && crypto.getRandomValues
      ? crypto.getRandomValues(new Uint8Array(48))
      : Uint8Array.from({ length: 48 }, () => Math.floor(Math.random() * 256));
    return [...bytes].map((byte) => deviceAlphabet[byte % deviceAlphabet.length]).join("");
  };
  const deviceTokenFor = (sessionId) => {
    const key = /^(cs_[A-Za-z0-9_]{12,255}|obi_[a-z0-9]{16,64})$/.test(sessionId || "")
      ? `obi-ism.reader-device.${sessionId}`
      : "obi-ism.login-device";
    try { const token = localStorage.getItem("obi-ism.account-device") || localStorage.getItem(key) || newDeviceToken();
      localStorage.setItem("obi-ism.account-device",token); return token; } catch { return newDeviceToken(); }
  };

  const redirectAfterAuth = (body) => {
    const next = params.get("next");
    const seat = params.get("seat");
    const pending = location.hostname === "127.0.0.1" && location.port === "5514"
      ? localStorage.getItem("obi-ism.local-pending-paystack") : "";
    if (next === "bulk-redeem") { location.assign("/bulk-redeem" + (seat ? "?seat=" + encodeURIComponent(seat) : "")); return; }
    if (Object.prototype.hasOwnProperty.call(destinations, next)) {
      if (next === "checkout") { try { window.OBI_ANALYTICS?.track("checkout_auth_completed"); } catch {} }
      location.assign(destinations[next]); return;
    }
    if (body.access && body.sessionId) { location.assign(`/reader?session_id=${encodeURIComponent(body.sessionId)}`); return; }
    if (body.access) { location.assign("/reader"); return; }
    if (/^obi_[a-z0-9]{16,64}$/.test(pending || "")) { location.assign(`/reader?session_id=${encodeURIComponent(pending)}`); return; }
    message.textContent = mode === "register"
      ? "Your account is ready. Get the edition to start reading."
      : "No active edition is linked to this account yet. If you have already paid, check you used the same account or contact support.";
    if (checkoutLink) { checkoutLink.href = window.OBI_API.checkoutDestination?.() || "/#edition"; checkoutLink.textContent = "COMPLETE YOUR OBI-ISM EDITION →"; checkoutLink.hidden = false; }
    if (supportLink && mode === "login") supportLink.hidden = false;
  };

  const setMode = (next) => {
    mode = next;
    const creating = mode === "register";
    sign.classList.toggle("active", !creating);
    create.classList.toggle("active", creating);
    heading.textContent = creating ? "Create your account." : "Welcome back.";
    sub.textContent = creating
      ? "Create an account to purchase and return to your edition. Choose a 5-digit password."
      : "Sign in to continue reading your edition.";
    submit.innerHTML = creating ? `CREATE ACCOUNT ${ARROW}` : `SIGN IN ${ARROW}`;
    password.autocomplete = creating ? "new-password" : "current-password";
    password.minLength = 5;
    password.maxLength = creating ? 5 : 128;
    password.pattern = creating ? "[0-9]{5}" : ".*";
    password.inputMode = creating ? "numeric" : "text";
    if (activation) {
      heading.textContent = creating ? "Set your reader password" : "Sign in to activate your edition";
      sub.textContent = creating ? "Use your payment email and choose a 5-digit password for future visits." : "Enter the account details you used for this edition.";
    }
    if (forgot) forgot.hidden = creating;
    message.textContent = "";
    if (checkoutLink) checkoutLink.hidden = true;
    if (supportLink) supportLink.hidden = true;
  };

  sign.onclick = () => setMode("login");
  create.onclick = () => setMode("register");

  form.onsubmit = async (event) => {
    event.preventDefault();
    message.textContent = "";
    submit.disabled = true;
    submit.textContent = "WORKING…";
    const value = identifier.value.trim();
    if (!value) {
      message.textContent = "Enter your email or phone number.";
      submit.disabled = false;
      submit.innerHTML = mode === "login" ? `SIGN IN ${ARROW}` : `CREATE ACCOUNT ${ARROW}`;
      return;
    }
    const isEmail = value.includes("@");
    if (activation && mode === "register" && !isEmail) {
      message.textContent = "Use your receipt email to set up your reader account.";
      submit.disabled = false;
      submit.textContent = "CREATE ACCOUNT";
      return;
    }
    const endpoint = mode === "login"
      ? (isEmail ? "/api/account/login" : "/api/account/phone/login")
      : (isEmail ? "/api/account/register" : "/api/account/phone/register");
    const payload = isEmail
      ? { email: value, password: password.value }
      : { phone: value, password: password.value };
    if (mode === "login") {
      let pendingReader = "";
      try { pendingReader = sessionStorage.getItem("obi-ism.reader-return") || ""; } catch {}
      payload.device_token = deviceTokenFor(pendingReader);
    }
    if (activation) payload.activation_reference = activation;
    try {
      const response = await apiFetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok && response.status === 409 && mode === "register" && /account already exists/i.test(body.error || "")) {
        setMode("login");
        message.textContent = `An account already exists for this ${isEmail ? "email" : "phone number"}. Sign in to continue.`;
        password.focus();
        return;
      }
      if (!response.ok) throw new Error(body.error || "We could not complete that request.");
      if (!body.account || (!body.account.email && !body.account.phone)) {
        throw new Error("The sign-in service returned an invalid response. Please try again.");
      }
      try { if (body.token) localStorage.setItem("obi-ism.session-token", body.token); else localStorage.removeItem("obi-ism.session-token"); } catch {}
      if (mode === "login" && body.sessionId && payload.device_token) {
        try { localStorage.setItem("obi-ism.account-device", payload.device_token); } catch {}
      }
      if (body.verificationRequired) { location.assign("/verify-email" + (activation ? "?activate=" + activation : "")); return; }
      if (activation) { location.assign("/reader?session_id=" + activation); return; }
      const next = params.get("next");
      if (next === "reader" && !body.access) {
        let pendingReader = "";
        try { pendingReader = sessionStorage.getItem("obi-ism.reader-return") || ""; } catch { /* No pending payment return. */ }
        if (!/^(cs_[A-Za-z0-9_]{12,255}|obi_[a-z0-9]{16,64})$/.test(pendingReader)) {
          message.textContent = "No active edition is linked to this account yet. If you have already paid, check you used the same account or contact support.";
          if (checkoutLink) {
        checkoutLink.href = window.OBI_API.checkoutDestination?.() || "/#edition";
        checkoutLink.textContent = "COMPLETE YOUR OBI-ISM EDITION →";
        checkoutLink.hidden = false;
      }
          if (supportLink) supportLink.hidden = false;
          return;
        }
      }
      if (Object.prototype.hasOwnProperty.call(destinations, next)) {
        if (next === "checkout") {
          try { window.OBI_ANALYTICS?.track("checkout_auth_completed"); } catch {}
        }
        location.assign(destinations[next]);
        return;
      }
      if (body.access && body.sessionId) {
        location.assign(`/reader?session_id=${encodeURIComponent(body.sessionId)}`);
        return;
      }
      if (body.access) {
        location.assign("/reader");
        return;
      }
      if (/^obi_[a-z0-9]{16,64}$/.test(pending || "")) {
        location.assign(`/reader?session_id=${encodeURIComponent(pending)}`);
        return;
      }
      message.textContent = mode === "register"
        ? "Your account is ready. Get the edition to start reading."
        : "No active edition is linked to this account yet. If you have already paid, check you used the same account or contact support.";
      if (checkoutLink) {
        checkoutLink.href = window.OBI_API.checkoutDestination?.() || "/#edition";
        checkoutLink.textContent = "COMPLETE YOUR OBI-ISM EDITION →";
        checkoutLink.hidden = false;
      }
      if (supportLink && mode === "login") supportLink.hidden = false;
    } catch (error) {
      message.textContent = error instanceof TypeError
        ? "Cannot reach the sign-in service. Please try again."
        : (error.message || "We could not complete that request.");
    } finally {
      submit.disabled = false;
      submit.innerHTML = mode === "login" ? `SIGN IN ${ARROW}` : `CREATE ACCOUNT ${ARROW}`;
    }
  };

  if (forgot && params.get("next") === "checkout") forgot.href = "/forgot-password?next=checkout";
  if (params.get("next") === "checkout" && !identifier.value) {
    try {
      const draft = JSON.parse(sessionStorage.getItem("obi-ism.checkout-draft") || "null");
      if (draft && Date.now() - Number(draft.startedAt) < 15 * 60 * 1000 && /^\S+@\S+\.\S+$/.test(draft.email || "")) identifier.value = draft.email;
    } catch { /* The reader can enter their details normally. */ }
  }
  setMode(params.get("next") === "checkout" || params.get("mode") === "register" ? "register" : "login");
  if (activation && !identifier.value) {
    try {
      for (const key of ["obi-ism.payment-draft", "obi.read-along-draft"]) {
        const draft = JSON.parse(sessionStorage.getItem(key) || "null");
        if (draft?.reference === activation && draft.email) {
          identifier.value = draft.email;
          password.focus();
          break;
        }
      }
    } catch { /* The buyer can enter the receipt email manually. */ }
  }
})();
