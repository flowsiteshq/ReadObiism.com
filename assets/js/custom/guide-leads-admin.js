(() => {
  const tbody = document.getElementById('leads-table');
  const campaignsBody = document.getElementById('guide-campaigns-table');
  const error = document.getElementById('leads-error');
  const refresh = document.getElementById('leads-refresh');
  const form = document.getElementById('guide-campaign-form');
  const presetSelect = document.getElementById('guide-preset');
  const subjectInput = document.getElementById('guide-subject');
  const messageInput = document.getElementById('guide-message');
  const ctaLabelInput = document.getElementById('guide-cta-label');
  const ctaUrlInput = document.getElementById('guide-cta-url');
  const campaignStatus = document.getElementById('guide-campaign-status');
  const sendNowBtn = document.getElementById('guide-send-now');
  let presets = [];
  let eligibleContacts = 0;
  const makeRequestId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, '0')).join('');
  let requestId = makeRequestId();

  function applyPreset(id) {
    const preset = presets.find((item) => item.id === id) || presets[0];
    if (!preset) return;
    subjectInput.value = preset.subject || '';
    messageInput.value = preset.message || '';
    ctaLabelInput.value = preset.ctaLabel || 'EXPLORE OBI-ISM';
    ctaUrlInput.value = preset.ctaUrl || 'https://readobiism.com/sales#edition';
  }

  async function load() {
    error.hidden = true;
    refresh.disabled = true;
    try {
      const response = await window.OBI_API.fetch('/api/admin/guide-leads', { cache: 'no-store' });
      if (response.status === 401) { location.replace('/admin/login.html'); return; }
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not load contacts.');
      eligibleContacts = Number(data.eligible || 0);
      if (Array.isArray(data.presets) && data.presets.length && presetSelect && !presetSelect.options.length) {
        presets = data.presets;
        for (const item of presets) {
          const opt = document.createElement('option');
          opt.value = item.id;
          opt.textContent = item.label;
          presetSelect.append(opt);
        }
        applyPreset(presets[0].id);
      }
      if (campaignsBody) {
        campaignsBody.replaceChildren();
        const camps = Array.isArray(data.campaigns) ? data.campaigns : [];
        if (!camps.length) {
          const row = campaignsBody.insertRow();
          const cell = row.insertCell();
          cell.colSpan = 7;
          cell.textContent = 'No follow-up campaigns queued yet.';
        } else {
          for (const camp of camps) {
            const row = campaignsBody.insertRow();
            for (const value of [
              camp.subject,
              new Date(camp.created_at).toLocaleString(),
              Number(camp.pending || 0),
              Number(camp.sent || 0),
              Number(camp.skipped_buyers || 0),
              Number(camp.failed || 0),
              Number(camp.needs_review || 0),
            ]) {
              const cell = row.insertCell();
              cell.textContent = String(value);
            }
            if (Number(camp.failed || 0) > 0) {
              const retry = document.createElement('button'); retry.type = 'button'; retry.className = 'outline-button'; retry.textContent = 'Retry failed';
              retry.addEventListener('click', async () => {
                retry.disabled = true;
                try {
                  const response = await window.OBI_API.fetch('/api/admin/guide-leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'retry_failed', campaignId: camp.id }) });
                  const result = await response.json(); if (!response.ok) throw new Error(result.error || 'Could not retry.');
                  campaignStatus.textContent = `Queued ${result.queued} failed email(s) for retry.`; await load();
                } catch (e) { campaignStatus.textContent = e.message || 'Could not retry.'; retry.disabled = false; }
              });
              row.cells[5].append(' ', retry);
            }
          }
        }
      }
      tbody.replaceChildren();
      if (!data.items.length) {
        const row = tbody.insertRow(), cell = row.insertCell();
        cell.colSpan = 6;
        cell.textContent = 'No guide contacts yet.';
      }
      for (const item of data.items) {
        const row = tbody.insertRow();
        for (const value of [item.name || '—', item.email, item.source, new Date(item.consented_at).toLocaleString(), item.unsubscribed_at ? 'Unsubscribed' : 'Subscribed']) {
          const cell = row.insertCell();
          cell.textContent = value;
        }
        const action = row.insertCell();
        if (!item.unsubscribed_at) {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'outline-button';
          button.textContent = 'Unsubscribe';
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
        } else {
          action.textContent = '—';
        }
      }
    } catch (e) {
      error.textContent = e.message || 'Could not load contacts.';
      error.hidden = false;
    } finally {
      refresh.disabled = false;
    }
  }

  presetSelect?.addEventListener('change', () => applyPreset(presetSelect.value));
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const audience = eligibleContacts ? `${eligibleContacts} opted-in contact(s)` : 'all opted-in contacts';
    if (!window.confirm(`Queue this follow-up to ${audience}? Active edition holders will be excluded automatically.`)) return;
    const queueButton = document.getElementById('guide-queue-btn');
    if (queueButton) queueButton.disabled = true;
    campaignStatus.textContent = 'Queueing follow-up campaign…';
    try {
      const body = { action: 'queue_campaign', preset: presetSelect.value, subject: subjectInput.value, message: messageInput.value, ctaLabel: ctaLabelInput.value, ctaUrl: ctaUrlInput.value };
      const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(body)));
      const digest = Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, '0')).join('');
      const storageKey = 'obi-ism.pending-guide-campaign';
      let pending = null; try { pending = JSON.parse(sessionStorage.getItem(storageKey) || 'null'); } catch {}
      if (pending && pending.digest !== digest) throw new Error('A previous send has not been confirmed. Check the campaign table and retry the original message first.');
      if (pending) body.requestId = pending.id;
      else { body.requestId = requestId; sessionStorage.setItem(storageKey, JSON.stringify({ id: requestId, digest })); }
      const response = await window.OBI_API.fetch('/api/admin/guide-leads', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) { if ([400, 403, 422, 503].includes(response.status)) sessionStorage.removeItem(storageKey); throw new Error(data.error || 'Could not queue campaign.'); }
      sessionStorage.removeItem(storageKey); requestId = makeRequestId();
      campaignStatus.textContent = `Queued ${data.queued} contact(s). Automatically excluded ${data.skippedBuyers} active buyer(s).`;
      await load();
    } catch (e) {
      campaignStatus.textContent = e.message || 'Could not queue campaign.';
    } finally { if (queueButton) queueButton.disabled = false; }
  });
  sendNowBtn?.addEventListener('click', async () => {
    if (!window.confirm('Send the next queued guide batch now? This cannot be undone.')) return;
    sendNowBtn.disabled = true;
    campaignStatus.textContent = 'Sending queued batch…';
    try {
      const response = await window.OBI_API.fetch('/api/admin/guide-leads', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'process_queue' }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not send batch.');
      campaignStatus.textContent = data.configured
        ? `Sent ${data.sent} email(s), skipped ${data.skippedBuyers} active buyer(s).`
        : 'Email sending is not configured in this environment.';
      await load();
    } catch (e) {
      campaignStatus.textContent = e.message || 'Could not send batch.';
    } finally {
      sendNowBtn.disabled = false;
    }
  });

  refresh.addEventListener('click', load);
  void load();
})();
