(() => {
  const params = new URLSearchParams(location.search);
  const reference = params.get('session_id');
  const modal = document.getElementById('result');
  const title = document.getElementById('title');
  const detail = document.getElementById('detail');
  const action = document.getElementById('action');
  const form = document.getElementById('activation');
  const email = document.getElementById('reader-email');
  const password = document.getElementById('reader-password');
  const deviceKey = 'obi-ism.reader-device.' + reference;
  const deviceToken = () => {
    try {
      return localStorage.getItem(deviceKey) || localStorage.getItem('obi-ism.account-device') || '';
    } catch { return ''; }
  };
  const draftEmail = () => {
    try {
      for (const key of ['obi-ism.payment-draft', 'obi.read-along-draft']) {
        const draft = JSON.parse(sessionStorage.getItem(key) || 'null');
        if (draft?.reference === reference && draft.email) return String(draft.email).trim();
      }
    } catch { /* The payment email can still be supplied by the status check. */ }
    return '';
  };
  if (modal.showModal) modal.showModal();
  else modal.setAttribute('open', '');
  modal.addEventListener('cancel', event => event.preventDefault());

  function show(heading, message, label, onClick) {
    title.textContent = heading;
    detail.textContent = message;
    action.textContent = label;
    action.onclick = onClick;
    action.hidden = false;
    action.focus();
  }
  if (!/^obi_[a-z0-9]{16,64}$/.test(reference || '')) {
    show('Missing payment reference', 'Open the original payment link or contact support with your receipt.', 'Back to checkout', () => location.replace('/checkout'));
    return;
  }
  document.getElementById('reference').textContent = 'Payment reference: ' + reference;
  const login = '/login?activate=' + reference;
  function choosePassword(data = {}) {
    action.hidden = true;
    title.textContent = 'Choose your 5-digit password';
    detail.textContent = 'This is the email from your payment. Choose 5 numbers you can remember.';
    const paymentEmail = String(data.email || draftEmail() || '').trim();
    email.value = paymentEmail;
    email.readOnly = Boolean(paymentEmail);
    form.hidden = false;
    (paymentEmail ? password : email).focus();
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const save = document.getElementById('open-reader');
    if (save.disabled || !form.reportValidity()) return;
    if (!/^[0-9]{5}$/.test(password.value)) {
      detail.textContent = 'Choose a password with exactly 5 digits.';
      password.focus();
      return;
    }
    save.disabled = true;
    const paymentEmail = String(email.value || '').trim();
    try {
      const device = deviceToken();
      const payload = { activation_reference: reference, email: paymentEmail, password: password.value };
      if (device) payload.device_token = device;
      const response = await window.OBI_API.fetch('/api/account/register', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const account = await response.json().catch(() => ({}));
      if (response.status === 409) { location.replace(login + '&mode=login'); return; }
      if (account.code === 'recover_email') {
        form.hidden = true;
        show('Recover your edition', account.error, 'Use receipt email', () => location.replace(login + '&mode=register'));
        return;
      }
      if (!response.ok) throw new Error(account.error || 'Please try saving your password again.');
      if (account.token) localStorage.setItem('obi-ism.session-token', account.token);
      else localStorage.removeItem('obi-ism.session-token');
      password.value = '';
      location.replace(account.verificationRequired ? '/verify-email?activate=' + reference : '/reader?session_id=' + reference);
    } catch (error) {
      if (error?.message && /email/i.test(error.message)) { email.readOnly = false; email.focus(); }
      detail.textContent = error.message || 'Unable to save your password. Please try again.';
    } finally { save.disabled = false; }
  });
  async function check() {
    action.hidden = true;
    detail.textContent = 'Checking with Paystack…';
    let data = {};
    try {
      const device = deviceToken();
      const response = await window.OBI_API.fetch('/api/paystack/status', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ reference, device_token: device }), signal: AbortSignal.timeout(15000),
      });
      if (response.ok) data = await response.json();
    } catch { /* Keep the reference available for another check. */ }
    if (data.status === 'paid') {
      const target = data.gift ? '/gift-confirmation?session_id=' + reference : login + '&mode=login';
      show('Payment successful', data.gift ? 'Your gift is ready to share.' : 'Activate your edition with a password so you can sign in to read again.',
        data.gift ? 'VIEW GIFT DETAILS' : 'ACTIVATE MY EDITION',
        !data.gift && data.activationMode === 'register' ? () => choosePassword(data) : () => location.replace(target));
    } else if (data.status === 'failed') {
      const retry = new URLSearchParams({ purchase: 'cancelled' });
      if (params.get('plan') === 'read_along') retry.set('plan', 'read_along');
      if (params.get('gift') === '1') retry.set('gift', '1');
      show('Payment unsuccessful', 'Your edition has not been activated. Return to checkout to try again.',
        'Return to checkout', () => location.replace('/checkout?' + retry));
    } else if (data.status === 'inactive') {
      show('Edition inactive', 'Contact support with your payment reference for help with this edition.',
        'Contact support', () => location.assign('mailto:admin@readobiism.com'));
    } else {
      show(params.get('cancelled') === '1' ? 'Checkout closed' : 'Waiting for confirmation', 'We have not confirmed a payment. If you have already paid, check again before starting another.',
        'Check payment again', check);
    }
  }
  void check();
})();
