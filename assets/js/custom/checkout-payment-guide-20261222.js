(() => {
  const STORAGE_KEY = "obi-ism.payment-method";
  const guide = document.getElementById("payment-guide");
  const cardButton = document.getElementById("pay-method-card");
  const bankButton = document.getElementById("pay-method-bank");
  const stepTwo = document.getElementById("payment-step-two-text");
  const stepThree = document.getElementById("payment-step-three-text");
  const note = document.getElementById("payment-guide-note");

  if (!guide || !cardButton || !bankButton || !stepTwo || !stepThree || !note) {
    window.OBI_CHECKOUT_GUIDE = {
      getMethod: () => "card",
      setMethod: () => {},
      setStage: () => {},
      setAvailable: () => {},
      onMethodChange: () => {},
    };
    return;
  }

  const COPY = {
    card: {
      stepTwo:
        "Use the <strong>Card</strong> option in the secure Paystack window: enter your card details and approve the payment.",
      stepThree:
        "Keep this page open. Once payment is confirmed, we'll take you straight to your edition.",
      note: "Instant confirmation. If you cancel the Paystack window, nothing is charged and your details stay here.",
    },
    bank: {
      stepTwo:
        "Choose <strong>Bank Transfer</strong> in the secure Paystack window and follow the account details shown there, or pay from your bank app.",
      stepThree:
        "Return to this page after transferring. We'll check automatically and open your edition once the transfer confirms.",
      note: "Switching to your bank app? Leave this page open and come back. If the window closes, click RESUME PAYMENT to continue - no need to start over.",
    },
  };
  const BANK_PENDING_COPY = {
    stepTwo: COPY.bank.stepTwo,
    stepThree:
      "Waiting for your bank transfer to confirm. You can switch to your bank app and come back here - we'll check automatically.",
    note: "Keep this page open. Your edition unlocks as soon as the transfer is confirmed. Nothing else is needed from you.",
  };
  const ACTIVE_STAGES = ["preparing", "checking", "modal", "bank-pending", "confirming", "success"];
  let method = "card";
  let stage = "ready";
  let available = true;
  let changeHandler = null;

  try {
    if (localStorage.getItem(STORAGE_KEY) === "bank") method = "bank";
  } catch {
    /* Storage can be disabled; the guide still defaults to card. */
  }

  const render = () => {
    const copy = stage === "bank-pending" ? BANK_PENDING_COPY : COPY[method] || COPY.card;
    guide.setAttribute("data-method", method);
    guide.setAttribute("data-stage", stage);
    guide.hidden = !available;
    cardButton.setAttribute("aria-pressed", String(method === "card"));
    bankButton.setAttribute("aria-pressed", String(method === "bank"));
    stepTwo.innerHTML = copy.stepTwo;
    stepThree.innerHTML = copy.stepThree;
    note.textContent = copy.note;
  };

  const setMethod = (value, notify = false) => {
    const next = value === "bank" ? "bank" : "card";
    method = next;
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* The in-memory selection still works. */
    }
    render();
    if (notify && typeof changeHandler === "function") changeHandler(next);
  };

  const setStage = (value) => {
    stage = ACTIVE_STAGES.includes(value) ? value : "ready";
    if (stage === "bank-pending" && method !== "bank") setMethod("bank");
    else render();
  };

  cardButton.addEventListener("click", () => {
    if (stage === "ready") setMethod("card", true);
  });
  bankButton.addEventListener("click", () => {
    if (stage === "ready") setMethod("bank", true);
  });

  window.OBI_CHECKOUT_GUIDE = {
    getMethod: () => method,
    setMethod: (value) => setMethod(value),
    setStage,
    setAvailable: (value) => {
      available = Boolean(value);
      render();
    },
    onMethodChange: (handler) => {
      changeHandler = typeof handler === "function" ? handler : null;
    },
  };

  render();
})();
