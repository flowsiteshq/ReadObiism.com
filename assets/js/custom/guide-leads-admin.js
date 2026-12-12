(() => {
  const tbody = document.getElementById('leads-table'), error = document.getElementById('leads-error'), refresh = document.getElementById('leads-refresh');
  async function load() {
    error.hidden = true; refresh.disabled = true;
    try {
      const response = await window.OBI_API.fetch('/api/admin/guide-leads', { cache: 'no-store' });
      if (response.status === 401) { location.replace('/admin/login.html'); return; }
      const data = await response.json(); if (!response.ok) throw new Error(data.error || 'Could not load contacts.');
      tbody.replaceChildren();
      if (!data.items.length) { const row = tbody.insertRow(), cell = row.insertCell(); cell.colSpan = 6; cell.textContent = 'No guide contacts yet.'; }
      for (const item of data.items) {
        const row = tbody.insertRow();
        for (const value of [item.name || '—', item.email, item.source, new Date(item.consented_at).toLocaleString(), item.unsubscribed_at ? 'Unsubscribed' : 'Subscribed']) { const cell = row.insertCell(); cell.textContent = value; }
        const action = row.insertCell();
        if (!item.unsubscribed_at) {
          const button = document.createElement('button'); button.type = 'button'; button.className = 'outline-button'; button.textContent = 'Unsubscribe';
          button.addEventListener('click', async () => {
            if (!window.confirm('Stop marketing emails to this contact?')) return;
            button.disabled = true;
            try {
              const result = await window.OBI_API.fetch('/api/admin/guide-leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'unsubscribe', email: item.email }) });
              if (!result.ok) throw new Error('Could not update the preference.');
              await load();
            } catch (e) { error.textContent = e.message; error.hidden = false; button.disabled = false; }
          });
          action.append(button);
        } else action.textContent = '—';
      }
    } catch (e) { error.textContent = e.message || 'Could not load contacts.'; error.hidden = false; }
    finally { refresh.disabled = false; }
  }
  refresh.addEventListener('click', load); void load();
})();
