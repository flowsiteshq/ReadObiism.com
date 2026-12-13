(() => {
  const section = document.getElementById('newsletter-preferences');
  const current = document.getElementById('newsletter-current');
  const button = document.getElementById('newsletter-toggle');
  const message = document.getElementById('newsletter-preference-message');
  const verify = document.getElementById('newsletter-verify');
  let subscribed = false, verified = false;
  function render() {
    current.textContent = subscribed ? 'You are subscribed to journal and newsletter emails.' : 'You are not subscribed to journal and newsletter emails.';
    button.textContent = subscribed ? 'UNSUBSCRIBE FROM UPDATES' : 'SUBSCRIBE TO UPDATES';
    verify.hidden = subscribed || verified;
  }
  async function load() {
    try {
      const response = await window.OBI_API.fetch('/api/account/newsletter', { cache: 'no-store' });
      if (!response.ok) return;
      const data = await response.json(); subscribed = data.subscribed === true; verified = data.emailVerified === true;
      section.hidden = false; render();
    } catch { /* The account page stays usable if preferences are unavailable. */ }
  }
  button.addEventListener('click', async () => {
    button.disabled = true; message.textContent = '';
    try {
      const response = await window.OBI_API.fetch('/api/account/newsletter', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ subscribed: !subscribed }) });
      const data = await response.json();
      if (!response.ok) { if (data.code === 'email_verification_required') verify.hidden = false; throw new Error(data.error || 'Could not update your preference.'); }
      subscribed = data.subscribed === true; render();
      message.textContent = subscribed ? 'You are subscribed. You can change this at any time.' : 'You have unsubscribed from journal and newsletter emails.';
    } catch (error) { message.textContent = error.message || 'Could not update your preference. Please try again.'; }
    finally { button.disabled = false; }
  });
  void load();
})();
