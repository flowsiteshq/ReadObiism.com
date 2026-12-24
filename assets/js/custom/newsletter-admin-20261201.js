(() => {
  const $ = id => document.getElementById(id);
  const form = $('newsletter-form'), audience = $('newsletter-audience'), recipient = $('newsletter-recipient');
  const status = $('newsletter-message-status'), submit = $('newsletter-send');
  const refresh = $('newsletter-refresh');
  const processButton = document.createElement('button');
  processButton.type = 'button';
  processButton.className = 'outline-button';
  processButton.textContent = 'Process pending';
  processButton.title = 'Send the next pending batch now';
  refresh.insertAdjacentElement('afterend', processButton);
  const makeId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  let requestId = makeId();
  const messageEditor = $('newsletter-message');
  function sanitizeEditorHtml(html) {
    const template = document.createElement('template');
    template.innerHTML = String(html || '');
    const allowed = new Set(['P','BR','STRONG','B','EM','I','U','S','H2','H3','BLOCKQUOTE','UL','OL','LI','A','DIV']);
    for (const element of [...template.content.querySelectorAll('*')]) {
      if (!allowed.has(element.tagName)) {
        if (element.tagName === 'SCRIPT' || element.tagName === 'STYLE' || element.tagName === 'IFRAME' || element.tagName === 'OBJECT') element.remove();
        else element.replaceWith(...element.childNodes);
        continue;
      }
      for (const attribute of [...element.attributes]) {
        if (element.tagName !== 'A' || attribute.name !== 'href') element.removeAttribute(attribute.name);
      }
      if (element.tagName === 'A') {
        const href = element.getAttribute('href') || '';
        if (!/^https?:\/\//i.test(href) && !/^mailto:/i.test(href)) element.replaceWith(...element.childNodes);
        else element.setAttribute('rel', 'noopener');
      }
    }
    return template.innerHTML.trim();
  }
  function editorText() {
    return messageEditor.innerText.replace(/\u00a0/g, ' ').trim();
  }
  function setupRichEditor() {
    document.querySelectorAll('[data-editor-command]').forEach(button => {
      button.addEventListener('mousedown', event => event.preventDefault());
      button.addEventListener('click', () => {
        messageEditor.focus();
        const command = button.dataset.editorCommand;
        let value = button.dataset.editorValue || null;
        if (command === 'createLink') {
          const selected = window.getSelection()?.toString().trim();
          if (!selected) { status.textContent = 'Select text first, then add a link.'; return; }
          value = window.prompt('Link URL (https://...)');
          if (!value) return;
          if (!/^https?:\/\//i.test(value) && !/^mailto:/i.test(value)) value = 'https://' + value;
        }
        document.execCommand(command, false, value);
      });
    });
    messageEditor.addEventListener('paste', event => {
      event.preventDefault();
      const html = event.clipboardData?.getData('text/html') || '';
      const text = event.clipboardData?.getData('text/plain') || '';
      const clean = sanitizeEditorHtml(html || text.replace(/[&<>]/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;' }[char])).replace(/\r?\n/g, '<br>'));
      document.execCommand('insertHTML', false, clean);
    });
  }
  setupRichEditor();
  function selectAudience() {
    const mode = audience.value;
    $('newsletter-recipient-field').hidden = mode !== 'one';
    $('newsletter-leads-field').hidden = mode !== 'leads';
    $('newsletter-custom-field').hidden = mode !== 'custom';
    recipient.required = mode === 'one';
    $('newsletter-custom-emails').required = mode === 'custom';
  }
  async function loadLeadOptions() {
    const list = $('newsletter-leads-list');
    const leadStatus = $('newsletter-leads-status');
    leadStatus.textContent = 'Loading marketing leads...';
    list.replaceChildren();
    try {
      const response = await window.OBI_API.fetch('/api/admin/leads', { credentials: 'same-origin', cache: 'no-store' });
      if (response.status === 401) { location.replace('/admin/login.html'); return; }
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not load marketing leads.');
      const eligible = (data.items || []).filter(item => !item.unsubscribed && item.status !== 'unsubscribed');
      if (!eligible.length) {
        leadStatus.textContent = 'No non-unsubscribed leads found.';
        return;
      }
      leadStatus.textContent = `${eligible.length} eligible lead${eligible.length === 1 ? '' : 's'} available.`;
      for (const item of eligible) {
        const label = document.createElement('label');
        label.className = 'newsletter-lead-option';
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.name = 'newsletter-lead';
        checkbox.value = String(item.email || '').toLowerCase();
        const text = document.createElement('span');
        const name = document.createElement('strong');
        name.textContent = item.first_name || item.email;
        const email = document.createElement('small');
        email.textContent = item.email;
        text.append(name, email);
        label.append(checkbox, text);
        list.append(label);
      }
    } catch (error) {
      leadStatus.textContent = error.message || 'Could not load marketing leads.';
    }
  }
  audience.addEventListener('change', () => {
    selectAudience();
    if (audience.value === 'leads') void loadLeadOptions();
  });
  async function load() {
    const notice = document.querySelector('.notice span');
    if (notice) notice.textContent = 'New journal stories are sent to reader accounts with a valid email by default. Readers can unsubscribe at any time from Account security or an email link.';
    const audienceOption = document.querySelector('#newsletter-audience option[value="all"]');
    if (audienceOption) audienceOption.textContent = 'All eligible readers';
    const audienceDescription = document.querySelector('.newsletter-grid aside .panel-heading p');
    if (audienceDescription) audienceDescription.textContent = 'Reader accounts with a valid email address who have not unsubscribed.';
    $('newsletter-history-status').textContent = 'Loading messages...';
    try {
      const response = await window.OBI_API.fetch('/api/admin/newsletters', { credentials: 'same-origin', cache: 'no-store' });
      if (response.status === 401) { location.replace('/admin/login.html'); return; }
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not load newsletters.');
      $('newsletter-readers').textContent = Number(data.readers || 0).toLocaleString();
      $('newsletter-unsubscribed').textContent = Number(data.unsubscribed || 0).toLocaleString();
      if (data.configured) {
        const remaining = Number(data.dailyRemaining || 0);
        const next = data.nextSendAt ? new Date(data.nextSendAt).toLocaleString(undefined, { timeZone:'UTC' }) + ' UTC' : 'the next UTC day';
        $('newsletter-configuration').textContent = remaining > 0
          ? 'Email sender configured. ' + data.dailySent + ' of ' + data.dailyLimit + ' daily sends used; pending messages can continue now.'
          : 'Daily send limit reached (' + data.dailyLimit + '). Pending messages resume ' + next + ' UTC.';
      } else $('newsletter-configuration').textContent = 'Email sender is not configured. Set the Resend key and a verified sender in Cloudflare.';
      submit.disabled = !data.configured;
      processButton.disabled = !data.configured;
      await loadLeadOptions();
      try { const pending=JSON.parse(sessionStorage.getItem('obi-ism.pending-newsletter-request')||'null'); const match=(data.campaigns||[]).find(item=>item.id==='msg_'+pending?.id); if (match && Number(match.recipients)>0) { sessionStorage.removeItem('obi-ism.pending-newsletter-request'); status.textContent='Your previous message was queued; see Recent messages below.'; } } catch {}
      const table = $('newsletter-history'); table.replaceChildren();
      for (const item of data.campaigns || []) {
        const row = document.createElement('tr');
        const audienceLabel = item.kind === 'journal'
          ? 'Journal update'
          : item.audience === 'all'
            ? 'Subscribed readers'
            : item.audience === 'leads'
              ? 'Selected leads'
              : item.audience === 'custom'
                ? 'Custom addresses'
                : 'One reader';
        const values = [item.subject, audienceLabel, item.created_at ? new Date(item.created_at).toLocaleString() : '', item.recipients || 0, item.sent || 0, item.pending || 0, item.attention || 0];
        for (const value of values) { const cell=document.createElement('td'); cell.textContent=String(value); row.append(cell); }
        if (Number(item.failed || 0) > 0) {
          const retry=document.createElement('button'); retry.type='button'; retry.className='outline-button'; retry.textContent='Retry failed'; retry.addEventListener('click',async()=>{retry.disabled=true;try{const response=await window.OBI_API.fetch('/api/admin/newsletters',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({action:'retry_failed',campaignId:item.id})});const result=await response.json().catch(()=>({}));if(!response.ok)throw Error(result.error||'Retry failed.');status.textContent='Queued '+result.queued+' failed emails again.';await load()}catch(error){status.textContent=error.message||'Could not retry.'}finally{retry.disabled=false}});row.lastElementChild.append(' ',retry);
        }
        table.append(row);
      }
      $('newsletter-history-status').textContent = data.campaigns?.length ? '' : 'No messages have been queued yet.';
    } catch (error) { $('newsletter-history-status').textContent = error.message || 'Could not load newsletters.'; }
  }
  refresh.addEventListener('click', load);
  processButton.addEventListener('click', async () => {
    processButton.disabled = true;
    status.textContent = 'Processing pending emails...';
    try {
      const response = await window.OBI_API.fetch('/api/admin/newsletters', { method:'POST', credentials:'same-origin', headers:{'content-type':'application/json'}, body:JSON.stringify({action:'process_pending'}) });
      if (response.status === 401) { location.replace('/admin/login.html'); return; }
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(result.error || 'Could not process pending emails.');
      status.textContent = result.sent ? 'Accepted ' + result.sent + ' pending email' + (result.sent === 1 ? '' : 's') + ' for delivery.' : 'No pending emails were sent in this batch.';
      await load();
    } catch (error) { status.textContent = error.message || 'Could not process pending emails.'; }
    finally { processButton.disabled = false; }
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    submit.disabled = true; status.textContent = 'Queuing your message...';
    const mode = audience.value;
    const selectedLeads = [...document.querySelectorAll('input[name="newsletter-lead"]:checked')].map(input => input.value);
    const customEmails = $('newsletter-custom-emails').value.split(',').map(email => email.trim().toLowerCase()).filter(Boolean);
    const richMessage = sanitizeEditorHtml(messageEditor.innerHTML);
    if (!editorText()) {
      submit.disabled = false;
      status.textContent = 'Enter a message before queueing.';
      messageEditor.focus();
      return;
    }
    const body={
      audience:mode,
      email:mode === 'one' ? recipient.value.trim() : '',
      emails:mode === 'leads' ? selectedLeads : mode === 'custom' ? customEmails : [],
      subject:$('newsletter-subject').value.trim(),
      message:richMessage,
      requestId
    };
    try {
      // Keep only a digest and request ID so reloading after an interrupted response cannot duplicate a send.
      const digestBytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify({audience:body.audience,email:body.email,emails:body.emails,subject:body.subject,message:body.message})));
      const digest=Array.from(new Uint8Array(digestBytes),b=>b.toString(16).padStart(2,'0')).join('');
      const key='obi-ism.pending-newsletter-request';
      let pending=null; try { pending=JSON.parse(sessionStorage.getItem(key)||'null'); } catch {}
      if (pending && pending.digest!==digest) throw Error('A previous send has not been confirmed. Check Recent messages, then retry the original message before starting another.');
      if (pending) body.requestId=pending.id; else sessionStorage.setItem(key,JSON.stringify({id:requestId,digest}));
      const response=await window.OBI_API.fetch('/api/admin/newsletters',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
      if (response.status===401) { location.replace('/admin/login.html'); return; }
      const data=await response.json().catch(()=>({}));
      if(!response.ok) { if ([400,403,404,422,503].includes(response.status)) sessionStorage.removeItem('obi-ism.pending-newsletter-request'); throw new Error(data.error || 'Could not queue the message.'); }
      sessionStorage.removeItem('obi-ism.pending-newsletter-request');
      status.textContent = data.queued ? 'Queued for '+data.queued+' reader'+(data.queued===1?'':'s')+'.' : 'No eligible readers matched this message.';
      form.reset(); messageEditor.replaceChildren(); selectAudience(); requestId=makeId(); await load();
    } catch(error) { status.textContent=error.message || 'Could not queue the message. Please retry.'; }
    finally { submit.disabled=false; }
  });
  const requestedRecipient=new URLSearchParams(location.search).get('to')||'';
  if(/^\S+@\S+\.\S+$/.test(requestedRecipient)&&requestedRecipient.length<=254){audience.value='one';recipient.value=requestedRecipient.trim().toLowerCase();}
  selectAudience(); void load();
})();
