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
  function selectAudience() { const one = audience.value === 'one'; $('newsletter-recipient-field').hidden = !one; recipient.required = one; }
  audience.addEventListener('change', selectAudience);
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
      try { const pending=JSON.parse(sessionStorage.getItem('obi-ism.pending-newsletter-request')||'null'); const match=(data.campaigns||[]).find(item=>item.id==='msg_'+pending?.id); if (match && Number(match.recipients)>0) { sessionStorage.removeItem('obi-ism.pending-newsletter-request'); status.textContent='Your previous message was queued; see Recent messages below.'; } } catch {}
      const table = $('newsletter-history'); table.replaceChildren();
      for (const item of data.campaigns || []) {
        const row = document.createElement('tr');
        const values = [item.subject, item.kind === 'journal' ? 'Journal update' : item.audience === 'all' ? 'Subscribed readers' : 'One reader', item.created_at ? new Date(item.created_at).toLocaleString() : '', item.recipients || 0, item.sent || 0, item.pending || 0, item.attention || 0];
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
    const body={audience:audience.value,email:recipient.value.trim(),subject:$('newsletter-subject').value.trim(),message:$('newsletter-message').value.trim(),requestId};
    try {
      // Keep only a digest and request ID so reloading after an interrupted response cannot duplicate a send.
      const digestBytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify({audience:body.audience,email:body.email,subject:body.subject,message:body.message})));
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
      form.reset(); selectAudience(); requestId=makeId(); await load();
    } catch(error) { status.textContent=error.message || 'Could not queue the message. Please retry.'; }
    finally { submit.disabled=false; }
  });
  const requestedRecipient=new URLSearchParams(location.search).get('to')||'';
  if(/^\S+@\S+\.\S+$/.test(requestedRecipient)&&requestedRecipient.length<=254){audience.value='one';recipient.value=requestedRecipient.trim().toLowerCase();}
  selectAudience(); void load();
})();
