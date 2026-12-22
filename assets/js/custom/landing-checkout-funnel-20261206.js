
(() => {
  const video = document.getElementById("hero-video");
  const motionControl = document.getElementById("motion-control");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const saveData = Boolean(navigator.connection && navigator.connection.saveData);
  const ARROW = '<svg class="arrow-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><path d="M5 12h14"></path><path d="M12 5l7 7-7 7"></path></svg>';
  const setMotionControl = (playing) => {
    motionControl.textContent = playing ? "PAUSE FILM" : "PLAY FILM";
    motionControl.setAttribute("aria-pressed", String(playing));
  };
  const playVideo = () => video.play().then(() => setMotionControl(true)).catch(() => setMotionControl(false));
  if (video && motionControl) {
    if (!reducedMotion && !saveData) playVideo();
    else setMotionControl(false);
    motionControl.addEventListener("click", () => {
      if (video.paused) playVideo();
      else { video.pause(); setMotionControl(false); }
    });
  }

  const prefaceEl = document.getElementById("preface-text");
  let prefaceViewed = false;
  prefaceEl?.addEventListener("toggle", () => {
    if (prefaceEl.open && !prefaceViewed) {
      prefaceViewed = true;
      try { window.OBI_ANALYTICS?.track("preface_view"); } catch {}
    }
  });
  document.getElementById("preface-nav-link")?.addEventListener("click", () => {
    if (prefaceEl) prefaceEl.open = true;
  });

  const apiFetch = window.OBI_API.fetch;
  const paymentGuide = window.OBI_CHECKOUT_GUIDE || null;
  const button = document.getElementById("buy-edition");
  if (!button) {
    apiFetch("/api/account/access", { cache: "no-store" }).then(r => r.ok ? r.json() : null).then(data => {
      if (!data?.authenticated) return;
      const account = document.getElementById("account-link");
      const edition = document.getElementById("edition-link");
      if (account) { account.textContent = data.access ? "MY BOOK" : "MY ACCOUNT"; account.href = data.access ? "/reader" : "/security"; }
      if (edition && data.access) { edition.innerHTML = "BACK TO BOOK " + ARROW; edition.href = "/reader"; }
    }).catch(() => {});
    apiFetch("/api/pricing", {cache:"no-store"}).then(r => r.ok ? r.json() : null).then(data => {
      const p = data?.promotion;
      const foot = document.querySelector(".hero-foot");
      if (!foot || !p?.active || !(new Date(p.endsAt).getTime() > Date.now())) return;
      const tag = document.createElement("p");
      tag.className = "promotion-banner";
      tag.textContent = p.name + " · " + p.percent + "% off";
      foot.prepend(tag);
    }).catch(() => {});
    return;
  }

  const email = document.getElementById("purchase-email");
  const phone = document.getElementById("purchase-phone") || (() => {
    const field = document.createElement("div");
    field.className = "purchase-field";
    field.innerHTML = '<label for="purchase-phone" class="purchase-label">PHONE NUMBER</label><input id="purchase-phone" type="tel" autocomplete="tel" inputmode="tel" placeholder="+234 801 234 5678" maxlength="24" required><small class="purchase-field-hint">Used only for checkout support if payment needs follow-up.</small>';
    const emailField = email && typeof email.closest === "function" ? email.closest(".purchase-field") : null;
    if (emailField && typeof emailField.after === "function") emailField.after(field);
    return typeof field.querySelector === "function" ? field.querySelector("#purchase-phone") : document.getElementById("purchase-phone");
  })();
  const readerName = document.getElementById("reader-name");
  const emailLabel = document.getElementById("purchase-email-label");
  const status = document.getElementById("purchase-status");
  const modeSelf = document.getElementById("mode-self");
  const modeGift = document.getElementById("mode-gift");
  const giftFields = document.getElementById("gift-fields");
  const giftName = document.getElementById("gift-name");
  const giftEmail = document.getElementById("gift-email");
  const giftMessage = document.getElementById("gift-message");
  const giftNoteToggle = document.getElementById("gift-note-toggle");
  const giftNoteField = document.getElementById("gift-note-field");
  const purchaseNote = document.querySelector(".purchase-note");
  const subscriptionNote = document.getElementById("subscription-note");
  const warning = document.getElementById("purchase-warning");
  const warningTitle = document.getElementById("purchase-warning-title");
  const warningText = document.getElementById("purchase-warning-text");
  const warningConfirm = document.getElementById("purchase-warning-confirm");
  const warningCancel = document.getElementById("purchase-warning-cancel");
  const params = new URLSearchParams(location.search);
  const dedicatedCheckout = /^\/checkout(?:\.html)?\/?$/.test(location.pathname);
  let currency = dedicatedCheckout ? "USD" : "NGN";
  const phonePlaceholder = (code) => code === "USD" ? "+1 202 555 0123" : "+234 801 234 5678";
  if (phone) phone.placeholder = phonePlaceholder(currency);
  let currencyChosen = false;
  let featureFlags = null;
  let purchaseMode = params.get("gift") === "1" ? "gift" : "self";
  let pendingCheckout = null;
  let submitting = false;
  let paystackQuote = null;
  let paystackQuotePromise = null;
  let usdPriceConfirmed = false;
  const pricing = {
    NGN: { amount: 6995, label: "₦6,995" },
    USD: { amount: 9.95, label: "$9.95" },
  };
  let promotion = null;
  let promotionTimer = null;
  let promotionExpiredHandled = false;
  let originalPricing = {};
  const formatPrice = (amount, code) => {
    try {
      return new Intl.NumberFormat(code === "NGN" ? "en-NG" : "en-US", {
        style: "currency",
        currency: code,
        minimumFractionDigits: code === "USD" ? 2 : 0,
        maximumFractionDigits: code === "USD" ? 2 : 0,
      }).format(amount);
    } catch {
      return `${code === "NGN" ? "₦" : "$"}${amount}`;
    }
  };
  const priceLabel = () => `${pricing[currency].label} ${currency}`;
  const setButtonLabel = (text) => { button.innerHTML = `${text} <span class="arrow">${ARROW}</span>`; };
  const updateStatus = (override) => {
    if (override) { status.textContent = override; return; }
    if (pendingPayment) {
      status.textContent = "Your last payment window was interrupted. Resume secure payment to finish—no need to start over.";
      return;
    }
    status.textContent = purchaseMode === "gift"
      ? `${priceLabel()} · One-time gift · One code for your friend.`
      : `${priceLabel()} · After payment is confirmed, return to open your edition.`;
  };
  const purchasesEnabled = () => !featureFlags || featureFlags.single_purchase !== false;
  const defaultButtonLabel = () => pendingPayment ? "RESUME PAYMENT" : purchaseMode === "gift" ? "BUY AS A GIFT" : "GET A COPY";
  const resetButton = () => {
    if (submitting) return;
    button.disabled = !purchasesEnabled();
    setButtonLabel(defaultButtonLabel());
  };
  const restoreStatus = () => {
    if (!purchasesEnabled()) return;
    updateStatus();
  };
  const hideWarning = (reset = true) => {
    if (warning) warning.hidden = true;
    if (warningConfirm) warningConfirm.disabled = false;
    if (warningCancel) warningCancel.disabled = false;
    pendingCheckout = null;
    if (reset) resetButton();
  };
  const setMode = (next) => {
    purchaseMode = next;
    const gift = next === "gift";
    modeSelf.setAttribute("aria-pressed", String(!gift));
    modeGift.setAttribute("aria-pressed", String(gift));
    giftFields.hidden = !gift;
    if (purchaseNote) purchaseNote.hidden = gift;
    emailLabel.textContent = gift ? "YOUR EMAIL (FOR YOUR RECEIPT)" : "EMAIL FOR YOUR RECEIPT";
    setButtonLabel(gift ? "BUY AS A GIFT" : "GET A COPY");
    hideWarning();
    restoreStatus();
  };
  const setCurrency = (next) => {
    currency = next;
    const naira = next === "NGN";

    document.getElementById("purchase-price").textContent = pricing[naira ? "NGN" : "USD"].label;
    const original = originalPricing[next];
    const originalEl = document.getElementById('purchase-original-price');
    const discountEl = document.getElementById('purchase-discount');
    const activeSale = promotion?.active && original && pricing[next].amount < Number(original.amount) && pricing[next].label !== original.formatted;
    if (originalEl) { originalEl.textContent = original?.formatted || ''; originalEl.hidden = !activeSale; }
    if (discountEl) { discountEl.textContent = activeSale ? `${promotion.percent}% OFF` : ''; discountEl.hidden = !activeSale; }
    document.getElementById("purchase-currency").textContent = naira ? "NGN" : "USD";
    document.getElementById("currency-ngn").setAttribute("aria-pressed", String(naira));
    document.getElementById("currency-usd").setAttribute("aria-pressed", String(!naira));
    if (phone) phone.placeholder = phonePlaceholder(currency);
    paymentGuide?.setAvailable?.(naira);
    hideWarning();
    restoreStatus();
  };
  const formatPromotionCountdown = (endsAt) => {
    const remaining = Math.max(0, new Date(endsAt).getTime() - Date.now());
    const seconds = Math.floor(remaining / 1000);
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    return days > 0 ? `${days}d ${hours}h ${minutes}m` : `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };
  const isSalesPage = () => document.body.classList.contains("sales-page");
  const ensurePromotionMarkup = () => {
    if (!isSalesPage() && !document.getElementById('promotion-banner')) {
      const anchor = document.querySelector('.sales-hero-note, .hero-foot, .sales-hero .sales-actions');
      if (anchor) {
        const banner = document.createElement(anchor.classList.contains('sales-hero-note') ? 'p' : 'div');
        banner.id = 'promotion-banner';
        banner.className = 'promotion-banner';
        banner.innerHTML = '<strong data-promotion-name></strong><span data-promotion-percent></span><span> · Ends in <b data-promotion-countdown></b></span>';
        anchor.parentNode.insertBefore(banner, anchor.nextSibling);
      }
    }
    for (const code of ['NGN', 'USD']) {
      const target = document.getElementById(`edition-${code.toLowerCase()}-price`);
      if (!target) continue;
      if (!document.getElementById(`original-${code.toLowerCase()}-price`)) {
        const original = document.createElement('span');
        original.id = `original-${code.toLowerCase()}-price`;
        original.className = 'promotion-price-original';
        original.hidden = true;
        target.parentNode.insertBefore(original, target);
      }
      if (!document.getElementById(`discount-${code.toLowerCase()}-price`)) {
        const discount = document.createElement('span');
        discount.id = `discount-${code.toLowerCase()}-price`;
        discount.className = 'promotion-discount';
        discount.hidden = true;
        target.parentNode.insertBefore(discount, target.nextSibling);
      }
    }
    const purchase = document.getElementById('purchase-price');
    if (purchase && !document.getElementById('purchase-original-price')) {
      const original = document.createElement('span');
      original.id = 'purchase-original-price';
      original.className = 'promotion-price-original purchase-original-price';
      original.hidden = true;
      purchase.parentNode.insertBefore(original, purchase);
      const discount = document.createElement('span');
      discount.id = 'purchase-discount';
      discount.className = 'promotion-discount purchase-discount';
      discount.hidden = true;
      purchase.parentNode.insertBefore(discount, purchase.nextSibling);
    }
  };
  const renderPromotion = () => {
    ensurePromotionMarkup();
    const active = promotion?.active && promotion.endsAt && new Date(promotion.endsAt).getTime() > Date.now();
    const banner = document.getElementById('promotion-banner');
    if (banner) banner.hidden = !active;
    if (!active && promotion?.active && !promotionExpiredHandled) {
      promotionExpiredHandled = true;
      if (typeof window.OBI_REFRESH_PRICING === 'function') void window.OBI_REFRESH_PRICING().catch(() => {});
    }
    if (active) {
      document.querySelectorAll('[data-promotion-name]').forEach((element) => { element.textContent = promotion.name; });
      document.querySelectorAll('[data-promotion-percent]').forEach((element) => { element.textContent = `${promotion.percent}% OFF`; });
      document.querySelectorAll('[data-promotion-countdown]').forEach((element) => { element.textContent = formatPromotionCountdown(promotion.endsAt); });
      if (!promotionTimer) promotionTimer = window.setInterval(renderPromotion, 1000);
    } else if (promotionTimer) { window.clearInterval(promotionTimer); promotionTimer = null; }
  };
  const renderSalePrice = (code, original, sale) => {
    const originalEl = document.getElementById(`original-${code.toLowerCase()}-price`);
    const discountEl = document.getElementById(`discount-${code.toLowerCase()}-price`);
    const active = promotion?.active && sale && sale.minor < original.minor && sale.formatted !== original.formatted;
    if (originalEl) { originalEl.textContent = original.formatted; originalEl.hidden = !active; }
    if (discountEl) { discountEl.textContent = active ? `${promotion.percent}% OFF` : ''; discountEl.hidden = !active; }
    return active ? sale : original;
  };
  const applyPricing = (data) => {
    promotion = data?.promotion || null;
    promotionExpiredHandled = false;
    originalPricing = { NGN: data?.NGN || {}, USD: data?.USD || {} };
    renderPromotion();
    const sale = data?.sale || null;
    const expectedNgnMinor = Number(sale?.NGN?.minor || data?.NGN?.minor);
    if (paystackQuote && Number.isSafeInteger(expectedNgnMinor) && paystackQuote.unit_minor !== expectedNgnMinor) {
      paystackQuote = null;
      void refreshPaystackQuote(true);
    }
    const duration = document.getElementById('edition-access-duration');
    if (duration && Number.isInteger(data?.accessDays) && data.accessDays > 0) duration.textContent = 'Edition access: ' + data.accessDays + ' days from purchase.';
    const transferSummary = document.getElementById("transfer-policy-summary");
    if (transferSummary) transferSummary.textContent = "Sign in on any device. No transfer fees.";
    for (const code of ["NGN", "USD"]) {
      if (code === "NGN" && paystackQuote) continue;
      const original = data?.[code] || {};
      const chosen = renderSalePrice(code, original, sale?.[code]);
      const amount = Number(chosen?.amount);
      if (Number.isFinite(amount) && amount > 0) {
        pricing[code] = {
          amount,
          label: typeof chosen.formatted === "string" && chosen.formatted ? chosen.formatted : formatPrice(amount, code),
        };
        if (code === 'USD') usdPriceConfirmed = true;
      }
    }
    document.getElementById("currency-ngn").textContent = `${pricing.NGN.label} NGN`;
    document.getElementById("currency-usd").textContent = `${pricing.USD.label} USD`;
    document.getElementById("edition-ngn-price").textContent = `${pricing.NGN.label} NGN`;
    document.getElementById("edition-usd-price").textContent = `${pricing.USD.label} USD`;
    const finalPrice = document.getElementById("sales-final-price");
    if (finalPrice) finalPrice.textContent = `${pricing.NGN.label} NGN or ${pricing.USD.label} USD · ${pricing.accessDays || 365}-day digital access`;
    const purchaseOriginal = document.getElementById('purchase-original-price');
    const purchaseDiscount = document.getElementById('purchase-discount');
    const base = data?.[currency];
    const activePurchaseSale = Boolean(promotion?.active && sale?.[currency] && base && sale[currency].minor < base.minor && sale[currency].formatted !== base.formatted);
    if (purchaseOriginal) { purchaseOriginal.textContent = base?.formatted || ''; purchaseOriginal.hidden = !activePurchaseSale; }
    if (purchaseDiscount) { purchaseDiscount.textContent = activePurchaseSale ? `${promotion.percent}% OFF` : ''; purchaseDiscount.hidden = !activePurchaseSale; }
    const hero = document.getElementById("hero-price");
    if (hero) hero.textContent = `${pricing.USD.label} USD`;
    setCurrency(currency);
  };
  const applyFeatures = (data) => {
    featureFlags = data?.features || data || {};
    const availability = document.getElementById("transfer-availability");
    if (availability) availability.textContent = "";
    const single = featureFlags.single_purchase !== false;
    const gift = featureFlags.gift_purchase !== false;
    const annualSubscription = featureFlags.annual_subscription === true;

    if (subscriptionNote) subscriptionNote.hidden = !annualSubscription;
    if (!single) button.disabled = true;
    else if (!pendingCheckout) resetButton();
    modeGift.disabled = !gift;
    if (!gift && purchaseMode === "gift") setMode("self");
    if (!single) {
      updateStatus("Purchases are temporarily unavailable. Please check back soon.");
    } else if (!gift && purchaseMode === "self") {
      updateStatus();
    }
  };
  const applyAccount = (data) => {
    const accountLink = document.getElementById("account-link");
    const editionLink = document.getElementById("edition-link");
    const heroBookLink = document.getElementById("hero-book-link");
    const note = document.getElementById("signed-in-note");

    const emailAddress = data.phone || data.email || "your account";
    const accountEmail = String(data.email || "");
    if (email && !email.value && !/@phone\.obiism\.local$/i.test(accountEmail)) {
      email.value = accountEmail;
    }
    if (phone && !phone.value && data.phone) phone.value = data.phone;
    if (data.access) {
      if (accountLink) accountLink.textContent = "MY BOOK";
      if (accountLink) accountLink.href = "/reader";
      if (accountLink) accountLink.title = `Signed in as ${emailAddress}`;
      if (editionLink) editionLink.innerHTML = `BACK TO BOOK ${ARROW}`;
      if (editionLink) editionLink.href = "/reader";
      if (heroBookLink) {
        heroBookLink.href = "/reader";
        heroBookLink.innerHTML = `CONTINUE READING <span class="arrow">${ARROW}</span>`;
      }
      if (note) {
        note.hidden = false;
        note.replaceChildren();
        const signedIn = document.createElement("span");
        signedIn.textContent = `Signed in as ${emailAddress}. Your edition is ready. Buying again creates a separate fresh edition. `;
        const link = document.createElement("a");
        link.href = "/reader";
        link.innerHTML = `BACK TO BOOK ${ARROW}`;
        note.append(signedIn, link);
      }
    } else {
      if (accountLink) accountLink.textContent = "MY ACCOUNT";
      if (accountLink) accountLink.href = "/security";
      if (accountLink) accountLink.title = `Signed in as ${emailAddress}`;
      if (note) {
        note.hidden = false;
        note.replaceChildren();
        const prefix = document.createElement("span");
        prefix.textContent = `Signed in as ${emailAddress}. No active edition is linked yet — `;
        const finish = document.createElement("a");
        finish.href = "#edition";
        finish.innerHTML = `FINISH GETTING YOUR EDITION ${ARROW}`;
        note.append(prefix, finish);
      }
    }
  };
  document.getElementById("currency-ngn").addEventListener("click", () => { currencyChosen = true; if (pendingPayment) clearPendingPayment(); setCurrency("NGN"); });
  document.getElementById("currency-usd").addEventListener("click", () => { currencyChosen = true; if (pendingPayment) clearPendingPayment(); setCurrency("USD"); });
  modeSelf.addEventListener("click", () => { if (pendingPayment) clearPendingPayment(); setMode("self"); });
  modeGift.addEventListener("click", () => { if (pendingPayment) clearPendingPayment(); setMode("gift"); });
  [email, readerName, giftName, giftEmail, giftMessage].forEach((input) => {
    if (!input) return;
    input.addEventListener("input", () => {
      if (submitting) return;
      if (pendingPayment) clearPendingPayment();
      hideWarning();
      restoreStatus();
    });
  });
  paymentGuide?.onMethodChange?.(() => {
    if (submitting) return;
    if (pendingPayment) clearPendingPayment();
    hideWarning();
    restoreStatus();
  });
  giftNoteToggle.addEventListener("click", () => {
    const open = giftNoteField.hidden;
    giftNoteField.hidden = !open;
    giftNoteToggle.setAttribute("aria-expanded", String(open));
    giftNoteToggle.textContent = open ? "− Hide personal note" : "+ Add a personal note";
    if (open) giftMessage.focus();
  });
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
  const newDeviceToken = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(48));
    return [...bytes].map((byte) => alphabet[byte % alphabet.length]).join("");
  };
  // Readable gift code: no 0/O/1/I, so it is safe to read aloud or retype.
  const giftAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const newGiftCode = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(12));
    const segment = (start) => [...bytes.slice(start, start + 4)].map((byte) => giftAlphabet[byte % giftAlphabet.length]).join("");
    return `OBI-${segment(0)}-${segment(4)}-${segment(8)}`;
  };
  const PENDING_PAYMENT_KEY = "obi-ism.pending-paystack";
  const PENDING_PAYMENT_TTL = 2 * 60 * 60 * 1000;
  let pendingPayment = null;
  const clearPendingPayment = () => {
    pendingPayment = null;
    try { localStorage.removeItem(PENDING_PAYMENT_KEY); } catch {}
  };
  const readPendingPayment = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(PENDING_PAYMENT_KEY) || "null");
      if (!saved || !/^obi_[a-z0-9]{16,64}$/.test(saved.reference || "") || !/^[A-Za-z0-9_-]{8,128}$/.test(saved.accessCode || "") || !Number.isFinite(saved.savedAt) || Date.now() - saved.savedAt > PENDING_PAYMENT_TTL) {
        clearPendingPayment();
        return null;
      }
      return saved;
    } catch { return null; }
  };
  const openPaystackModal = async ({ reference, accessCode, mode }) => {
    const activeMethod = () => paymentGuide?.getMethod?.() === "bank" ? "bank" : "card";
    return window.OBI_PAYSTACK_INLINE.open(accessCode, {
      onLoad: () => {
        const method = activeMethod();
        paymentGuide?.setStage?.("modal");
        updateStatus(method === "bank"
          ? "Bank transfer is open in the secure Paystack window. Follow the account details shown there from your bank app. Keep this page open."
          : "Card payment is open in the secure Paystack window. Enter your card details and approve. Keep this page open.");
        setButtonLabel(mode === "gift" ? "COMPLETE GIFT PAYMENT" : "COMPLETE PAYMENT");
      },
      onSuccess: () => {
        paymentGuide?.setStage?.("success");
        try { window.OBI_ANALYTICS?.track("payment_success", { currency: "NGN", mode }); } catch {}
        clearPendingPayment();
        location.assign(`/payment-return?session_id=${encodeURIComponent(reference)}${mode === "gift" ? "&gift=1" : ""}`);
      },
      onCancel: () => {
        paymentGuide?.setStage?.("ready");
        try { window.OBI_ANALYTICS?.track("checkout_modal_cancelled", { currency: "NGN", mode }); } catch {}
        clearPendingPayment();
        submitting = false;
        resetButton();
        updateStatus("Payment was not completed. Your edition is not unlocked yet. Your details are saved—try secure payment again when you're ready.");
      },
      onError: () => {
        paymentGuide?.setStage?.("ready");
        try { window.OBI_ANALYTICS?.track("payment_modal_error", { currency: "NGN", mode }); } catch {}
        clearPendingPayment();
        submitting = false;
        resetButton();
        updateStatus("The secure payment window could not finish. Your details are still here—please try again.");
      },
      onBankTransferConfirmationPending: () => {
        paymentGuide?.setMethod?.("bank");
        paymentGuide?.setStage?.("bank-pending");
        updateStatus("Waiting for your bank transfer to confirm. You can switch to your bank app and come back here.");
        setButtonLabel("WAITING FOR PAYMENT");
      },
      onBankTransferReceived: () => {
        paymentGuide?.setMethod?.("bank");
        paymentGuide?.setStage?.("confirming");
        updateStatus("Bank transfer received. Confirming your payment — keep this page open.");
      }
    });
  };
  let resumeCheckout = false;
  setMode(purchaseMode);
  if (dedicatedCheckout) setCurrency(currency);
  if (params.get("checkout") === "continue") {
    try {
      const saved = JSON.parse(sessionStorage.getItem("obi-ism.checkout-draft") || "null");
      sessionStorage.removeItem("obi-ism.checkout-draft");
      sessionStorage.removeItem("obi-ism.checkout-return");
      if (saved) {
        currencyChosen = true;
        setMode(saved.mode === "gift" ? "gift" : "self");
        setCurrency(saved.currency === "USD" ? "USD" : "NGN");
        if (email) email.value = saved.email || "";
        if (phone) phone.value = saved.phone || "";
        if (readerName) readerName.value = saved.readerName || "";
        if (giftName) giftName.value = saved.giftName || "";
        if (giftEmail) giftEmail.value = saved.giftEmail || "";
        if (giftMessage) giftMessage.value = saved.giftMessage || "";
        if (giftMessage?.value && giftNoteField?.hidden) giftNoteToggle.click();
        resumeCheckout = Number.isFinite(saved.startedAt) && Date.now() >= saved.startedAt && Date.now() - saved.startedAt < 15 * 60 * 1000;
        updateStatus(resumeCheckout ? "Your account is ready. Continuing to checkout…" : "Your account is ready. Review your details to continue checkout.");
      }
    } catch { /* Checkout still works without a saved draft. */ }
  }
  if (params.get("purchase") === "cancelled") {
    try {
      const saved = JSON.parse(sessionStorage.getItem("obi-ism.payment-draft") || "null");
      sessionStorage.removeItem("obi-ism.payment-draft");
      if (saved && Number.isFinite(saved.savedAt) && Date.now() - saved.savedAt < 24 * 60 * 60 * 1000) {
        currencyChosen = true;
        setMode(saved.mode === "gift" ? "gift" : "self");
        setCurrency(saved.currency === "USD" ? "USD" : "NGN");
        if (email) email.value = saved.email || "";
        if (phone) phone.value = saved.phone || "";
        if (readerName) readerName.value = saved.readerName || "";
        if (giftName) giftName.value = saved.giftName || "";
        if (giftEmail) giftEmail.value = saved.giftEmail || "";
        if (giftMessage) giftMessage.value = saved.giftMessage || "";
        if (giftMessage?.value && giftNoteField?.hidden) giftNoteToggle.click();
      }
    } catch { /* A cancelled payment can still be restarted by entering the email again. */ }
  }
  const restoreSavedCheckout = (saved) => {
    currencyChosen = true;
    setMode(saved.mode === "gift" ? "gift" : "self");
    setCurrency(saved.currency === "USD" ? "USD" : "NGN");
    if (saved.method === "card" || saved.method === "bank") paymentGuide?.setMethod?.(saved.method);
    if (email) email.value = saved.email || "";
    if (phone) phone.value = saved.phone || "";
    if (readerName) readerName.value = saved.readerName || "";
    if (giftName) giftName.value = saved.giftName || "";
    if (giftEmail) giftEmail.value = saved.giftEmail || "";
    if (giftMessage) giftMessage.value = saved.giftMessage || "";
    if (giftMessage?.value && giftNoteField?.hidden) giftNoteToggle.click();
  };
  const checkPendingPayment = ({ showChecking = false } = {}) => {
    if (!pendingPayment) return;
    const saved = pendingPayment;
    if (showChecking) {
      submitting = true;
      button.disabled = true;
      paymentGuide?.setStage?.("checking");
      setButtonLabel("CHECKING PAYMENT…");
      updateStatus("Checking your last secure payment…");
    }
    let deviceToken = "";
    try { deviceToken = localStorage.getItem(`obi-ism.reader-device.${saved.reference}`) || localStorage.getItem("obi-ism.account-device") || ""; } catch {}
    apiFetch("/api/paystack/status", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reference: saved.reference, device_token: deviceToken }) })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => {
        if (pendingPayment !== saved) return;
        if (data?.status === "paid") {
          clearPendingPayment();
          paymentGuide?.setStage?.("success");
          location.assign(`/payment-return?session_id=${encodeURIComponent(saved.reference)}${saved.mode === "gift" ? "&gift=1" : ""}`);
          return;
        }
        if (data?.status === "failed" || data?.status === "inactive") {
          clearPendingPayment();
          if (showChecking) { submitting = false; resetButton(); }
          paymentGuide?.setStage?.("ready");
          updateStatus("Your previous payment was not completed. Please try secure payment again.");
          return;
        }
        if (showChecking) {
          submitting = false;
          resetButton();
          paymentGuide?.setStage?.("ready");
          setButtonLabel("RESUME PAYMENT");
          updateStatus("Your last payment window was interrupted. Resume secure payment to finish—no need to start over.");
        }
      })
      .catch(() => {
        if (pendingPayment !== saved || !showChecking) return;
        submitting = false;
        resetButton();
        paymentGuide?.setStage?.("ready");
        setButtonLabel("RESUME PAYMENT");
        updateStatus("Your last payment window was interrupted. Resume secure payment to finish—no need to start over.");
      });
  };
  const restorePendingPayment = () => {
    const saved = readPendingPayment();
    if (!saved) return;
    restoreSavedCheckout(saved);
    pendingPayment = saved;
    checkPendingPayment({ showChecking: true });
  };
  if (params.get("purchase") !== "cancelled" && !resumeCheckout) restorePendingPayment();
  document.addEventListener?.("visibilitychange", () => {
    if (!document.hidden && pendingPayment) checkPendingPayment();
  });
  // Use only approximate country from the site's own Cloudflare edge. Never
  // request precise location, store raw IP, or override a visitor's choice.
  if (dedicatedCheckout && !currencyChosen) {
    const hint = document.createElement("p");
    hint.id = "currency-suggestion"; hint.className = "currency-suggestion"; hint.setAttribute("aria-live","polite");
    document.querySelector(".currency-switch")?.before(hint);
    const suggest = async () => {
      let country = "";
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 1800);
        try {
          const response = await fetch("/cdn-cgi/trace", {cache:"no-store", credentials:"omit", signal:controller.signal});
          if (response.ok) country = (await response.text()).match(/^loc=([A-Z]{2})$/m)?.[1] || "";
        } finally { clearTimeout(timeout); }
      } catch {}
      if (currencyChosen || submitting || resumeCheckout) return;
      if (country === "XX" || country === "T1") country = "";
      let lagos = false;
      try { lagos = Intl.DateTimeFormat().resolvedOptions().timeZone === "Africa/Lagos"; } catch {}
      const next = country === "NG" || (!country && lagos) ? "NGN" : "USD";
      setCurrency(next);
      if (hint) hint.textContent = country === "NG" ? "Naira suggested for Nigeria. You can change currency below."
        : country === "US" ? "USD suggested for the United States. You can change currency below."
        : country && country !== "XX" && country !== "T1" ? "International USD suggested. You can change currency below."
        : "Choose your preferred currency below.";
    };
    void suggest();
  }
  const money = (minor) => {
    const whole = Number.isSafeInteger(minor) && minor % 100 === 0;
    return new Intl.NumberFormat("en-NG", {
      style: "currency",
      currency: "NGN",
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: whole ? 0 : 2,
    }).format(minor / 100);
  };
  const refreshPaystackQuote = async (passive = false) => {
    if (paystackQuotePromise) return paystackQuotePromise;
    paystackQuote = null;
    resetButton();
    paystackQuotePromise = (async () => {
      try {
        const response = await apiFetch("/api/paystack/quote?quantity=1&promotion=edition", { cache: "no-store" });
        const quote = await response.json();
        if (!response.ok || !Number.isSafeInteger(quote.total_minor) || !Number.isSafeInteger(quote.subtotal_minor) || !Number.isSafeInteger(quote.fee_minor)) throw new Error("Price unavailable");
        paystackQuote = quote;

        pricing.NGN = { amount: quote.unit_minor / 100, label: money(quote.unit_minor) };
        document.getElementById("currency-ngn").textContent = `${pricing.NGN.label} NGN`;
        document.getElementById("edition-ngn-price").textContent = `${pricing.NGN.label} NGN`;
        if (currency === "NGN") { document.getElementById("purchase-price").textContent = pricing.NGN.label; if (!submitting && !pendingCheckout) updateStatus(); }
      } catch {
        if (!passive) {
          try { window.OBI_ANALYTICS?.track("checkout_quote_failed", { currency: "NGN", mode: purchaseMode }); } catch {}
          if (currency === "NGN") updateStatus("We’ll confirm the secure payment total before you pay.");
        }
      } finally {
        paystackQuotePromise = null;
        resetButton();
      }
      return paystackQuote;
    })();
    return paystackQuotePromise;
  };
  void refreshPaystackQuote(true);
  const refreshPricing = () => {
    const promise = apiFetch("/api/pricing", { cache: "no-store" })
      .then((response) => { if (!response.ok) throw new Error('Pricing unavailable'); return response.json(); })
      .then((data) => { applyPricing(data); return data; });
    window.OBI_PRICING_PROMISE = promise;
    return promise;
  };
  window.OBI_REFRESH_PRICING = refreshPricing;
  void refreshPricing().catch(() => {});
  window.OBI_FEATURES_PROMISE = apiFetch("/api/features", { cache: "no-store" })
    .then((response) => response.ok ? response.json() : null)
    .then((data) => { if (data) applyFeatures(data); return data; })
    .catch(() => null);
  apiFetch("/api/account/access", { cache: "no-store" })
    .then((response) => response.ok ? response.json() : null)
    .then((data) => { if (data?.authenticated) applyAccount(data); })
    .catch(() => {});
  if (params.get("purchase") === "cancelled") {
    try { window.OBI_ANALYTICS?.track("checkout_cancelled", { currency, mode: params.get("gift") === "1" ? "gift" : "self" }); } catch {}
    updateStatus("Payment was not completed. Your edition is not unlocked yet. Your details are saved—try secure payment again when you're ready.");
  }
  const startCheckout = async (confirmDuplicate = false, reviewedTotal = null) => {
    if (submitting) return;
    if (currency === "USD" && !usdPriceConfirmed) {
      submitting = true; button.disabled = true; updateStatus("Checking the current dollar price…");
      try { if (window.OBI_PRICING_PROMISE) await window.OBI_PRICING_PROMISE; } catch {}
      if (!usdPriceConfirmed) { try { await refreshPricing(); } catch {} }
      submitting = false; button.disabled = false;
      if (!usdPriceConfirmed) { resetButton(); updateStatus("We could not confirm the current dollar price. Please try again."); return; }
    }
    if (currency === "NGN" && !paystackQuote && paystackQuotePromise) await paystackQuotePromise;
    if (currency === "NGN" && !paystackQuote) {
      try { window.OBI_ANALYTICS?.track("checkout_quote_failed", { currency, mode: purchaseMode }); } catch {}
      updateStatus("We’ll confirm the secure payment total before you pay.");
    }
    if (confirmDuplicate || reviewedTotal !== null) {
      if (warning) warning.hidden = true;
      if (warningConfirm) warningConfirm.disabled = true;
      if (warningCancel) warningCancel.disabled = true;
    }
    const value = email.value.trim();
    if (!/^\S+@\S+\.\S+$/.test(value)) { try { window.OBI_ANALYTICS?.track("checkout_invalid_email", { currency, mode: purchaseMode }); } catch {} updateStatus("Enter a valid email address to continue to secure checkout."); email.focus(); return; }
    const phoneValue = phone?.value.trim() || "";
    if (!phoneValue) { updateStatus("Enter a phone number so we can help if payment needs follow-up."); phone?.focus(); return; }
    let gift = null;
    if (purchaseMode === "gift") {
      const recipientName = giftName.value.trim();
      const recipientEmail = giftEmail.value.trim();
      if (recipientName.length < 2) { try { window.OBI_ANALYTICS?.track("checkout_gift_details", { currency, mode: purchaseMode }); } catch {} updateStatus("Enter your friend’s name to continue."); giftName.focus(); return; }
      if (!/^\S+@\S+\.\S+$/.test(recipientEmail)) { try { window.OBI_ANALYTICS?.track("checkout_gift_details", { currency, mode: purchaseMode }); } catch {} updateStatus("Enter a valid email address for your friend."); giftEmail.focus(); return; }
      if (recipientEmail.toLowerCase() === value.toLowerCase()) { try { window.OBI_ANALYTICS?.track("checkout_gift_details", { currency, mode: purchaseMode }); } catch {} updateStatus("Use a different email address for your friend."); giftEmail.focus(); return; }
      gift = {
        gift: true,
        gift_code: newGiftCode(),
        recipient_name: recipientName.slice(0, 80),
        recipient_email: recipientEmail,
        gift_message: giftMessage ? giftMessage.value.trim().slice(0, 240) : "",
      };
    }
    try { window.OBI_ANALYTICS?.track("checkout_details_completed", { currency, mode: purchaseMode }); } catch {}
    if (currency === "NGN" && paystackQuote?.fee_minor > 0 && reviewedTotal !== paystackQuote.total_minor) {
      try { window.OBI_ANALYTICS?.track("checkout_review", { currency, mode: purchaseMode }); } catch {}
      const summary = paystackQuote.fee_minor > 0 ? `Edition ${money(paystackQuote.subtotal_minor)} + payment charge ${money(paystackQuote.fee_minor)} = total ${money(paystackQuote.total_minor)} NGN.` : `Total: ${money(paystackQuote.total_minor)} NGN.`;
      pendingCheckout = { kind: "review", confirmedDuplicate: confirmDuplicate, total: paystackQuote.total_minor };
      if (warning && warningText && warningConfirm) {
        if (warningTitle) warningTitle.textContent = "Review payment";
        warningText.textContent = summary;
        warningConfirm.textContent = "CONTINUE TO PAYMENT";
        warningConfirm.disabled = false;
        if (warningCancel) warningCancel.disabled = false;
        warning.hidden = false;
        button.disabled = true;
        setButtonLabel("REVIEW BELOW");
        warning.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "nearest" });
        warningConfirm.focus({ preventScroll: true });
      } else if (window.confirm(summary)) return startCheckout(confirmDuplicate, paystackQuote.total_minor);
      else { hideWarning(); updateStatus("Checkout cancelled. No payment was made."); }
      return;
    }
    submitting = true;
    button.disabled = true;
    setButtonLabel(purchaseMode === "gift" ? "PREPARING GIFT PAYMENT…" : "PREPARING SECURE PAYMENT…");
    updateStatus(purchaseMode === "gift" ? "Preparing your secure gift payment…" : "Preparing your secure payment…");
    if (currency === "NGN" && window.OBI_PAYSTACK_INLINE?.load) {
      try { void Promise.resolve(window.OBI_PAYSTACK_INLINE.load()).catch(() => {}); } catch {}
    }
    clearPendingPayment();
    paymentGuide?.setStage?.("preparing");
    try {
      const deviceToken = localStorage.getItem("obi-ism.account-device") || newDeviceToken();
      localStorage.setItem("obi-ism.account-device", deviceToken);
      const returnPage = /^\/sales(?:\.html)?\/?$/.test(location.pathname) ? "/sales" : "/";
      let attribution = null;
      try { attribution = window.OBI_ANALYTICS?.attribution?.() || null; } catch {}
      let adConsent = false;
      try { adConsent = !navigator.globalPrivacyControl && navigator.doNotTrack !== "1" && window.doNotTrack !== "1" && localStorage.getItem("obi-ism.marketing-consent") === "yes"; } catch {}
      const response = await apiFetch("/api/checkout", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: value, phone: phoneValue, device_token: deviceToken, currency, reader_name: readerName ? readerName.value.trim() : "", return_page: returnPage, ...(attribution ? { attribution } : {}), ad_consent: adConsent, ...(gift || {}), ...(currency === "NGN" ? { payment_method: paymentGuide?.getMethod?.() === "bank" ? "bank_transfer" : "card", ...(paystackQuote ? { quoted_total_minor: paystackQuote.total_minor } : {}) } : { quoted_unit_minor: Math.round(pricing.USD.amount * 100) }), ...(confirmDuplicate ? { confirm_duplicate: true } : {}) }) });
      const body = await response.json().catch(() => ({}));
      if (response.status === 409 && body.code === "price_review_required" && body.quote && Number.isSafeInteger(body.quote.total_minor)) {
        paystackQuote = body.quote;
        submitting = false;
        paymentGuide?.setStage?.("ready");
        const summary = `Edition ${money(body.quote.subtotal_minor)} + payment charge ${money(body.quote.fee_minor)} = total ${money(body.quote.total_minor)} NGN.`;
        pendingCheckout = { kind: "review", confirmedDuplicate: confirmDuplicate, total: body.quote.total_minor };
        if (warning && warningText && warningConfirm) {
          if (warningTitle) warningTitle.textContent = "Review payment";
          warningText.textContent = summary;
          warningConfirm.textContent = "CONTINUE TO PAYMENT";
          warningConfirm.disabled = false;
          if (warningCancel) warningCancel.disabled = false;
          warning.hidden = false;
          button.disabled = true;
          setButtonLabel("REVIEW BELOW");
          warning.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "nearest" });
          warningConfirm.focus({ preventScroll: true });
        } else {
          updateStatus(summary + " Confirm the total to continue.");
          resetButton();
        }
        return;
      }
      if (response.status === 409 && body.code === "price_changed") {
        try { window.OBI_ANALYTICS?.track("checkout_price_changed", { currency, mode: purchaseMode }); } catch {}
        submitting = false; paymentGuide?.setStage?.("ready"); hideWarning();
        if (currency === "USD") {
          usdPriceConfirmed = false;
          try { await refreshPricing(); } catch {}
          updateStatus(usdPriceConfirmed ? "The dollar price changed. Review it before continuing." : "We could not confirm the current dollar price. Please try again.");
        } else { await refreshPaystackQuote(); updateStatus("The payment total changed. Review it before continuing."); }
        return;
      }
      if (response.status === 409 && body.requires_confirmation) {
        try { window.OBI_ANALYTICS?.track("checkout_duplicate", { currency, mode: purchaseMode }); } catch {}
        submitting = false;
        paymentGuide?.setStage?.("ready");
        pendingCheckout = { kind: "duplicate", total: reviewedTotal };
        if (warning && warningText && warningConfirm) {
          warningText.textContent = body.warning || body.error || "This email already has an active edition. Continuing will buy a separate fresh edition.";
          if (warningTitle) warningTitle.textContent = gift ? "Another gift edition" : "Another edition";
          warningConfirm.textContent = gift ? "BUY A FRESH GIFT EDITION" : "BUY ANOTHER EDITION";
          warningConfirm.disabled = false;
          if (warningCancel) warningCancel.disabled = false;
          warning.hidden = false;
          button.disabled = true;
          setButtonLabel("CONFIRM BELOW");
          updateStatus(body.warning || body.error || "Confirm below to continue.");
          warning.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "nearest" });
          warningConfirm.focus({ preventScroll: true });
        } else if (window.confirm(body.warning || body.error || "Buy another edition?")) {
          return startCheckout(true, reviewedTotal);
        } else {
          hideWarning();
          updateStatus("Checkout cancelled. No payment was made.");
        }
        return;
      }
      if (!response.ok || !body.url || !/^(cs_[A-Za-z0-9_]{12,255}|obi_[a-z0-9]{16,64})$/.test(body.sessionId || "")) throw new Error("Secure checkout could not be started. Your details are still here—please try again.");
      const checkoutUrl = new URL(body.url);
      if (checkoutUrl.protocol !== "https:" || checkoutUrl.hostname !== (currency === "NGN" ? "checkout.paystack.com" : "checkout.stripe.com")) throw new Error("Checkout address could not be verified. Please try again.");
      if (gift) {
        localStorage.setItem(`obi-ism.gift.${body.sessionId}`, JSON.stringify({
          code: gift.gift_code,
          recipientName: gift.recipient_name,
          recipientEmail: gift.recipient_email,
          message: gift.gift_message,
        }));
      } else {
        localStorage.setItem(`obi-ism.reader-device.${body.sessionId}`, deviceToken);
        if (currency === "NGN" && location.hostname === "127.0.0.1" && location.port === "5514") {
          localStorage.setItem("obi-ism.local-pending-paystack", body.sessionId);
        }
      }
      try {
        sessionStorage.setItem("obi-ism.payment-draft", JSON.stringify({ savedAt: Date.now(), reference: body.sessionId, mode: purchaseMode, currency, email: value, phone: phoneValue, readerName: readerName?.value || "", giftName: giftName?.value || "", giftEmail: giftEmail?.value || "", giftMessage: giftMessage?.value || "" }));
      } catch { /* Checkout itself remains available if storage is restricted. */ }
      try { window.OBI_ANALYTICS?.track("payment_initialized", { currency, mode: purchaseMode }); } catch {}
      try { window.OBI_ANALYTICS?.track("checkout_opened", { currency, mode: purchaseMode }); } catch {}
      try { window.OBI_ANALYTICS?.track("payment_handoff", { currency, mode: purchaseMode }); } catch {}
      const accessCode = typeof body.accessCode === "string" ? body.accessCode.trim() : "";
      if (currency === "NGN" && /^[A-Za-z0-9_-]{8,128}$/.test(accessCode) && typeof window.OBI_PAYSTACK_INLINE?.open === "function") {
        pendingPayment = {
          reference: body.sessionId,
          accessCode,
          url: checkoutUrl.href,
          savedAt: Date.now(),
          mode: purchaseMode,
          currency,
          method: paymentGuide?.getMethod?.() === "bank" ? "bank" : "card",
          email: value,
          phone: phoneValue,
          readerName: readerName?.value || "",
          giftName: giftName?.value || "",
          giftEmail: giftEmail?.value || "",
          giftMessage: giftMessage?.value || "",
        };
        try { localStorage.setItem(PENDING_PAYMENT_KEY, JSON.stringify(pendingPayment)); } catch {}
        try {
          await openPaystackModal({ reference: body.sessionId, accessCode, mode: purchaseMode });
          return;
        } catch {
          clearPendingPayment();
          paymentGuide?.setStage?.("ready");
          try { window.OBI_ANALYTICS?.track("payment_modal_fallback", { currency, mode: purchaseMode }); } catch {}
        }
      }
      location.assign(checkoutUrl.href);
    } catch (error) {
      try { window.OBI_ANALYTICS?.track("payment_initialization_failed", { currency, mode: purchaseMode }); } catch {}
      try { window.OBI_ANALYTICS?.track("checkout_failed", { currency, mode: purchaseMode }); } catch {}
      submitting = false;
      paymentGuide?.setStage?.("ready");
      hideWarning();
      updateStatus(error.message || "Secure checkout could not be started. Your details are still here—please try again.");
    }
  };
  const resumePendingCheckout = async () => {
    if (submitting || !pendingPayment) return;
    const saved = pendingPayment;
    if (saved.currency !== currency || saved.mode !== purchaseMode) {
      clearPendingPayment();
      paymentGuide?.setStage?.("ready");
      return startCheckout(false);
    }
    submitting = true;
    button.disabled = true;
    paymentGuide?.setStage?.("preparing");
    setButtonLabel(purchaseMode === "gift" ? "PREPARING GIFT PAYMENT…" : "PREPARING SECURE PAYMENT…");
    updateStatus("Reopening your secure payment window…");
    if (window.OBI_PAYSTACK_INLINE?.load) {
      try { void Promise.resolve(window.OBI_PAYSTACK_INLINE.load()).catch(() => {}); } catch {}
    }
    try {
      await openPaystackModal({ reference: saved.reference, accessCode: saved.accessCode, mode: saved.mode });
      return;
    } catch {
      clearPendingPayment();
      paymentGuide?.setStage?.("ready");
      try {
        const fallback = new URL(saved.url);
        if (fallback.protocol === "https:" && fallback.hostname === "checkout.paystack.com") {
          location.assign(fallback.href);
          return;
        }
      } catch {}
      submitting = false;
      resetButton();
      updateStatus("Your previous payment window expired. Click GET A COPY to start a fresh payment.");
    }
  };
  if (resumeCheckout) {
    try { window.OBI_ANALYTICS?.track("checkout_resume", { currency, mode: purchaseMode }); } catch {}
    void startCheckout(false);
  }
  button.addEventListener("click", () => {
    try { window.OBI_ANALYTICS?.track("checkout_attempt", { currency, mode: purchaseMode }); } catch {}
    currencyChosen = true;
    if (pendingPayment) { void resumePendingCheckout(); return; }
    startCheckout(false);
  });
  if (warningConfirm) {
    warningConfirm.addEventListener("click", () => {
      if (!pendingCheckout) return;
      const next = pendingCheckout;
      if (next.kind === "review") startCheckout(next.confirmedDuplicate, next.total);
      else if (next.kind === "duplicate") startCheckout(true, next.total);
    });
  }
  if (warningCancel) {
    warningCancel.addEventListener("click", () => {
      try { window.OBI_ANALYTICS?.track("checkout_review_cancelled", { currency, mode: purchaseMode }); } catch {}
      submitting = false;
      hideWarning();
      restoreStatus();
    });
  }
})();
