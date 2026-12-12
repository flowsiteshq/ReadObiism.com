(() => {
  const token = new URLSearchParams(location.search).get('token') || '';
  history.replaceState(null, '', location.pathname);
  const button = document.getElementById('unsubscribe'), status = document.getElementById('unsubscribe-status');
  if (!/^[a-f0-9]{64}$/.test(token)) { button.disabled = true; status.textContent = 'This unsubscribe link is invalid. Please contact admin@readobiism.com for help.'; return; }
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const response = await fetch('/api/guide/unsubscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) });
      if (!response.ok) throw new Error();
      status.textContent = 'You have been unsubscribed from these updates.';
    } catch { status.textContent = 'Could not update your preference. Please try again or contact admin@readobiism.com.'; button.disabled = false; }
  });
})();
