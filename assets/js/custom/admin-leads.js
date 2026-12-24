(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const tbody = $('#leads-table');
  if (!tbody) return;
  const filters = ['#lead-search','#filter-source','#filter-status','#filter-date','#filter-purchase','#filter-campaign','#filter-from','#filter-to'];
  const state = { items: [], segments: [], debounce: 0, reporting: null };
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const when = value => { if (!value) return '—'; const date = new Date(value); return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(date); };
  const money = (minor, currency) => {
    if (!Number.isFinite(Number(minor)) || !currency) return '—';
    try { return new Intl.NumberFormat(undefined,{style:'currency',currency:currency.toUpperCase(),maximumFractionDigits:2}).format(Number(minor)/100); }
    catch { return `${(Number(minor)/100).toFixed(2)} ${currency}`; }
  };
  const request = async (url, options) => {
    const response = await window.OBI_API.fetch(url, options);
    if (response.status === 401) { location.replace('/admin/login.html'); throw new Error('Administrator sign-in required.'); }
    const type = response.headers.get('content-type') || '';
    if (!response.ok) {
      const data = type.includes('json') ? await response.json().catch(() => ({})) : {};
      throw new Error(data.error || 'The request could not be completed.');
    }
    return type.includes('json') ? response.json() : response.blob();
  };
  const post = (body) => request('/api/admin/leads',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  const fileInput = $('#meta-lead-file'), importButton = $('#meta-lead-import'), importStatus = $('#meta-lead-preview');
  let previewCsv = '';
  function importFile(csv, commit) {
    return request('/api/admin/leads/import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ csv, commit }) });
  }
  const picker = $('#meta-picker'), review = $('#meta-review'), counts = $('#meta-counts');
  const viewLeads = $('#meta-view-leads');
  const quantity = (n, word) => n.toLocaleString() + ' ' + word + (n === 1 ? '' : 's');
  function showStatus(message, state) {
    review.hidden = false;
    review.dataset.state = state;
    importStatus.textContent = message;
  }
  function showCounts(result, complete) {
    counts.hidden = false;
    $('#meta-new-label').textContent = complete ? 'Leads added' : 'New leads';
    $('#meta-new-count').textContent = result.count.toLocaleString();
    $('#meta-duplicate-count').textContent = result.duplicates.toLocaleString();
    $('#meta-invalid-count').textContent = result.invalid.toLocaleString();
    const message = complete ? quantity(result.count, 'lead') + ' added to your list.' :
      result.count ? quantity(result.total, 'row') + ' checked. Review your import below.' : 'File checked. No new leads to add.';
    const phones = result.skippedPhones ? ' ' + quantity(result.skippedPhones, 'phone number') + ' omitted.' : '';
    showStatus(message + phones, complete ? 'complete' : 'preview');
  }
  async function previewFile(files) {
    if (!files.length || fileInput.disabled) return;
    const file = files[0];
    previewCsv = '';
    importButton.disabled = importButton.hidden = counts.hidden = viewLeads.hidden = true;
    picker.classList.add('has-file');
    $('#meta-file-name').textContent = file.name;
    $('#meta-browse').textContent = 'Change file';
    fileInput.disabled = true;
    showStatus('Checking your file…', 'checking');
    try {
      if (files.length !== 1) throw Error('Choose one export at a time.');
      if (file.size > 1048576) throw Error('Choose a file under 1 MB.');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8';
      const csv = new TextDecoder(encoding, { fatal: true }).decode(bytes);
      const result = await importFile(csv, false);
      previewCsv = csv;
      showCounts(result, false);
      importButton.textContent = 'Import ' + quantity(result.count, 'lead');
      importButton.disabled = importButton.hidden = !result.count;
    } catch (error) { showStatus(error.message, 'error'); }
    finally { fileInput.value = ''; fileInput.disabled = false; }
  }
  fileInput.addEventListener('change', () => previewFile(fileInput.files));
  picker.addEventListener('dragover', event => {
    event.preventDefault();
    if (!fileInput.disabled) picker.classList.add('dragover');
  });
  picker.addEventListener('dragleave', () => picker.classList.remove('dragover'));
  picker.addEventListener('drop', event => {
    event.preventDefault();
    picker.classList.remove('dragover');
    previewFile(event.dataTransfer.files);
  });
  importButton.addEventListener('click', async () => {
    if (!previewCsv || importButton.disabled) return;
    importButton.disabled = fileInput.disabled = true;
    showStatus('Adding leads…', 'importing');
    try {
      const result = await importFile(previewCsv, true);
      showCounts(result, true);
      previewCsv = '';
      importButton.hidden = true;
      viewLeads.hidden = false;
      viewLeads.focus({preventScroll:true});
      await load();
    } catch (error) { showStatus(error.message, 'error'); importButton.disabled = false; }
    finally { fileInput.disabled = false; }
  });
  viewLeads.addEventListener('click', () => {
    $('#leads-filters').reset();
    $('#filter-status').dataset.intent = $('#filter-status').dataset.tag = '';
    $('#custom-date-start').hidden = $('#custom-date-end').hidden = true;
    load();
  });
  function params() {
    const query = new URLSearchParams();
    const q = $('#lead-search').value.trim(); if (q) query.set('q',q);
    const source=$('#filter-source').value, status=$('#filter-status').value, purchase=$('#filter-purchase').value, campaign=$('#filter-campaign').value;
    if(source)query.set('source',source); if(status)query.set('status',status); if(purchase)query.set('purchase',purchase); if(campaign)query.set('campaign',campaign);
    const intent=$('#filter-status').dataset.intent||'';if(intent)query.set('intent',intent);
    const tag=$('#filter-status').dataset.tag||'';if(tag)query.set('tag',tag);
    const range=$('#filter-date').value; const now=new Date();
    if(range==='today'){const day=now.toISOString().slice(0,10);query.set('from',day);query.set('to',day);}
    else if(range==='7'||range==='30'){const from=new Date(now);from.setDate(from.getDate()-Number(range)+1);query.set('from',from.toISOString().slice(0,10));query.set('to',now.toISOString().slice(0,10));}
    else if(range==='custom'){if($('#filter-from').value)query.set('from',$('#filter-from').value);if($('#filter-to').value)query.set('to',$('#filter-to').value);}
    return query;
  }
  function renderItems(items) {
    if (!items.length) { tbody.innerHTML='<tr><td colspan="5" class="empty-cell">No leads match these filters.</td></tr>'; return; }
    tbody.innerHTML = items.map(row => {
      const purchased = row.purchased ? money(row.purchase_value_minor,row.purchase_currency) : 'No purchase';
      const status = row.status.replaceAll('_',' ');
      return `<tr>
        <td><strong>${escape(row.first_name || 'Unnamed contact')}</strong>
          <a href="mailto:${escape(row.email)}">${escape(row.email)}</a>
          ${row.phone ? `<small>${escape(row.phone)}</small>` : ''}</td>
        <td>${escape(row.source)}${row.campaign ? `<small>${escape(row.campaign)}</small>` : ''}</td>
        <td><span class="lead-status status-${escape(row.status)}">${escape(status)}</span><small>${escape(purchased)}</small></td>
        <td>${escape(when(row.last_activity_at))}</td>
        <td class="row-actions"><button type="button" data-action="view" data-email="${escape(row.email)}" aria-label="View profile for ${escape(row.first_name || row.email)}">View</button></td>
      </tr>`;
    }).join('');
  }
  function renderSummary(data) {
    const s=data.summary||{};
    $('#stat-total').textContent=Number(s.total||0).toLocaleString();
    $('#stat-new').textContent=Number(s.newThisWeek||0).toLocaleString();
    $('#stat-prospects').textContent=Number(s.activeProspects||0).toLocaleString();
    $('#stat-customers').textContent=Number(s.customers||0).toLocaleString();
    $('#stat-conversion').textContent=`${(Number(s.conversionRate||0)*100).toFixed(1)}%`;
    const revenue=Object.entries(s.revenueByCurrency||{}).map(([currency,minor])=>money(minor,currency)).join(' · ');
    $('#stat-revenue').textContent=revenue||'—';
    $('#source-breakdown').innerHTML=(data.sources||[]).length?(data.sources||[]).map(row=>`<tr><td>${escape(row.source)}</td><td>${Number(row.leads||0).toLocaleString()}</td><td>${Number(row.customers||0).toLocaleString()}</td><td>${escape(Object.entries(row.revenueByCurrency||{}).map(([c,n])=>money(n,c)).join(' · ')||'—')}</td></tr>`).join(''):'<tr><td colspan="4">No captured leads yet.</td></tr>';
    const select=$('#filter-campaign'), current=select.value;
    const campaigns=[...new Set((state.items||[]).map(row=>row.campaign).filter(Boolean))].sort();
    select.innerHTML='<option value="">All campaigns</option>'+campaigns.map(name=>`<option value="${escape(name)}">${escape(name)}</option>`).join('');
    if(campaigns.includes(current))select.value=current;
    const integrations=data.integrations||{};
    $('#integration-note').textContent=integrations.facebookLeadAds?'Facebook Lead Ads webhook is configured.':'Facebook Lead Ads webhook is not configured; website and existing guide contacts are connected.';
    const presets=[['All leads',{}],['New leads',{status:'new'}],['High intent',{intent:'high_intent'}],['Checkout abandoned',{status:'checkout_abandoned'}],['Not purchased',{purchase:'no'}],['Purchasers',{purchase:'yes'}],['Gift interest',{tag:'gift'}],['Bulk interest',{tag:'bulk'}],['Diaspora',{tag:'diaspora'}]];
    $('#lead-segments').innerHTML=presets.map(([name,segment])=>`<button type="button" class="segment-chip" data-segment='${escape(JSON.stringify(segment))}'>${escape(name)}</button>`).join('')+(state.segments||[]).map(segment=>`<button type="button" class="segment-chip saved-segment" data-segment='${escape(segment.filters_json||'{}')}'>${escape(segment.name)}</button>`).join('');
  }
  function renderAbandoned() {
    const leads=state.items.filter(item=>item.status==='checkout_abandoned');
    $('#abandoned-list').innerHTML=leads.length?leads.map(row=>`<article class="abandoned-row"><div><strong>${escape(row.first_name||row.email)}</strong><span>${escape(row.email)}</span><small>${escape(when(row.checkout_at||row.last_activity_at))} · ${escape(row.latest_event||'Checkout started')}</small></div><div><strong>${escape(row.purchase_currency?money(row.checkout_amount_minor||0,row.purchase_currency):'Amount shown during checkout')}</strong><span>${escape(row.currency||'')}</span></div><a class="outline-button" href="mailto:${escape(row.email)}?subject=${encodeURIComponent('Your OBI-ISM checkout')}">Send follow-up</a></article>`).join(''):'<p>No abandoned checkouts in this filtered view.</p>';
  }
  async function load() {
    const error=$('#leads-error'); if(error)error.hidden=true;
    try {
      const query=params();
      const [data,reporting]=await Promise.all([request(`/api/admin/leads?${query}`),request('/api/admin/reporting').catch(()=>null)]);
      state.items=data.items||[]; state.segments=data.segments||[]; state.reporting=reporting;
      renderSummary(data); renderItems(state.items); renderAbandoned();
      $('#result-count').textContent=`${Number(data.totalFiltered||0).toLocaleString()} lead${data.totalFiltered===1?'':'s'}${data.totalFiltered>state.items.length?' · showing latest 500':''}`;
      const today=new Date().toISOString().slice(0,10), todayLeads=state.items.filter(item=>String(item.captured_at||'').slice(0,10)===today).length;
      const starts=state.items.filter(item=>['checkout_started','checkout_abandoned'].includes(item.status)).length, abandoned=state.items.filter(item=>item.status==='checkout_abandoned').length, customers=state.items.filter(item=>item.purchased&&String(item.purchased_at||'').slice(0,10)===today).length;
      const alerts=[];if(todayLeads)alerts.push(`${todayLeads} new lead${todayLeads===1?'':'s'} today`);if(starts)alerts.push(`${starts} lead${starts===1?'':'s'} started checkout`);if(abandoned)alerts.push(`${abandoned} abandoned checkout${abandoned===1?'':'s'} need follow-up`);if(customers)alerts.push(`${customers} confirmed purchase${customers===1?'':'s'} today`);
      $('#leads-alerts').innerHTML=alerts.map(text=>`<span class="lead-alert">${escape(text)}</span>`).join('');
      if(reporting) {
        const totals=new Map(); for(const item of reporting.breakdown||[]) if(item.page==='sales')totals.set(item.event,(totals.get(item.event)||0)+Number(item.total||0));
        for(const event of ['page_view','lead_popup_shown','lead_captured','checkout_attempt','payment_handoff']) { const node=document.querySelector(`[data-funnel="${event}"]`); if(node)node.textContent=(totals.get(event)||0).toLocaleString(); }
        $('#funnel-engaged').textContent=state.items.filter(item=>item.status==='engaged').length.toLocaleString();
        $('#funnel-purchases').textContent=Number(state.items.filter(item=>item.purchased).length).toLocaleString();
      }
    } catch(error) { tbody.innerHTML=`<tr><td colspan="5" class="empty-cell">${escape(error.message||'Could not load leads.')}</td></tr>`; $('#result-count').textContent='Leads could not be loaded.'; }
  }
  function showAction(title, html, submitLabel, onSubmit) {
    const dialog=$('#lead-action-dialog'), form=$('#lead-action-form'), status=$('#lead-action-status');
    $('#lead-action-title').textContent=title; form.innerHTML=html+`<button class="outline-button" type="submit">${escape(submitLabel)}</button>`; status.textContent='';
    form.onsubmit=async event=>{event.preventDefault();const button=form.querySelector('[type=submit]');button.disabled=true;status.textContent='Saving…';try{await onSubmit(new FormData(form));dialog.close();await load();}catch(error){status.textContent=error.message||'Could not save.';button.disabled=false;}};
    dialog.showModal();
  }
  async function openDetail(email) {
    const dialog=$('#lead-detail-dialog'), content=$('#lead-detail-content'); content.innerHTML='<p>Loading profile…</p>'; dialog.showModal();
    try {
      const data=await request(`/api/admin/leads/${encodeURIComponent(email)}`); const lead=data.lead;
      const purchases=(data.purchases||[]).map(p=>{const editionStatus=p.expires_at&&Date.parse(p.expires_at)<=Date.now()?'expired':p.status;return `<article class="purchase-row"><div><strong>${escape(p.product||'OBI-ISM Edition')}</strong><small>${escape(when(p.granted_at))} · ${escape(p.provider)}</small></div><div><strong>${escape(money(p.amount_minor,p.currency))}</strong><small>${escape(editionStatus)} · ${escape(p.expires_at?`Access to ${when(p.expires_at)}`:'No scheduled expiry')}</small></div><code>${escape(p.reference)}</code></article>`;}).join('')||'<p>No confirmed purchases.</p>';
      const nurture=(data.nurture||[]).map(item=>`<article class="purchase-row"><div><strong>${escape(item.subject||item.preset)}</strong><small>${escape(item.preset)} · ${escape(item.status)}</small></div><div><small>Last sent: ${escape(when(item.sent_at))}</small><small>Next scheduled: ${escape(when(item.next_attempt_at))}</small></div></article>`).join('')||'<p>No existing guide follow-up scheduled.</p>';
      const activity=[...(data.activity||[])].reverse().map(item=>`<li><time>${escape(when(item.created_at))}</time><strong>${escape(item.label)}</strong><small>${escape(Object.entries(item.details||{}).filter(([,v])=>v).map(([k,v])=>`${k.replaceAll('_',' ')}: ${v}`).join(' · '))}</small></li>`).join('')||'<li>No recorded activity yet.</li>';
      const notes=(data.notes||[]).map(note=>`<article class="lead-note"><p>${escape(note.note)}</p><small>${escape(note.created_by)} · ${escape(when(note.created_at))}</small></article>`).join('')||'<p>No internal notes.</p>';
      const tags=(data.tags||[]).map(tag=>`<button type="button" class="lead-tag" data-tag-remove="${escape(tag.tag)}">${escape(tag.tag)} ×</button>`).join('');
      content.innerHTML=`<div class="detail-grid"><section><h3>Contact</h3><dl><dt>Name</dt><dd>${escape(lead.first_name||'—')}</dd><dt>Email</dt><dd><a href="mailto:${escape(lead.email)}">${escape(lead.email)}</a></dd>${lead.phone ? `<dt>Phone</dt><dd>${escape(lead.phone)}</dd>` : ''}<dt>Source</dt><dd>${escape(lead.source)}</dd><dt>Campaign</dt><dd>${escape(lead.campaign||'—')}</dd><dt>Lead magnet</dt><dd>${escape(lead.lead_magnet)}</dd><dt>Date captured</dt><dd>${escape(when(lead.captured_at))}</dd><dt>Consent</dt><dd>${data.consent?.marketing?'Marketing opted in':'Guide requested only / not opted in'}${data.consent?.consentedAt?` · ${escape(when(data.consent.consentedAt))}`:''}</dd></dl></section><section><h3>Customer status</h3><p class="customer-badge">${lead.purchased?'Customer':'Lead'}</p><p class="score-badge">Lead Score: ${Number(lead.lead_score||0)} · ${escape(lead.intent||'New')}</p><label class="detail-status">Status<select id="detail-status">${['new','nurturing','engaged','checkout_started','checkout_abandoned','purchased','unsubscribed'].map(value=>`<option value="${value}" ${lead.status===value?'selected':''}>${value.replaceAll('_',' ')}</option>`).join('')}</select></label><div class="detail-purchases">${purchases}</div></section></div><section class="detail-section"><h3>Nurture sequence</h3>${nurture}<p>Email follow-ups require recorded marketing consent. Confirmed purchasers are excluded by the existing email queue.</p></section><section class="detail-section"><h3>Attribution · first touch</h3><p>${escape(lead.first_source||'Other')} · ${escape(lead.first_medium||'—')} · ${escape(lead.first_campaign||'No campaign')}</p><p>Latest: ${escape(lead.latest_source||'Other')} · ${escape(lead.latest_campaign||'No campaign')} · Landing: ${escape(lead.first_landing_page||'—')}</p></section><section class="detail-section"><h3>Tags</h3><div class="lead-tags">${tags}<form id="detail-tag-form"><input name="tag" maxlength="40" placeholder="Add tag" required><button class="outline-button" type="submit">Add</button></form></div></section><section class="detail-section"><h3>Activity timeline</h3><ol class="lead-timeline">${activity}</ol></section><section class="detail-section"><h3>Internal notes</h3><div class="lead-notes">${notes}</div><form id="detail-note-form"><label for="detail-note">Private admin note</label><textarea id="detail-note" name="note" maxlength="2000" required placeholder="Add a private note…"></textarea><button class="outline-button" type="submit">Add note</button></form></section><section class="detail-actions"><a class="outline-button" href="/admin/newsletters.html?to=${encodeURIComponent(lead.email)}">Send email</a><button class="outline-button" type="button" id="detail-unsubscribe" ${lead.unsubscribed?'disabled':''}>Unsubscribe</button><button class="outline-button danger-button" type="button" id="detail-delete" ${lead.status!=='unsubscribed'?'disabled':''}>Delete where permitted</button></section>`;
      $('#detail-status',content).addEventListener('change',async event=>{try{await post({action:'status',email,status:event.target.value});await load();}catch(error){alert(error.message);}});
      $('#detail-tag-form',content).addEventListener('submit',async event=>{event.preventDefault();const tag=new FormData(event.currentTarget).get('tag');try{await post({action:'tag',email,tag});openDetail(email);}catch(error){alert(error.message);}});
      content.querySelectorAll('[data-tag-remove]').forEach(button=>button.addEventListener('click',async()=>{await post({action:'tag',email,tag:button.dataset.tagRemove,remove:true});openDetail(email);}));
      $('#detail-note-form',content).addEventListener('submit',async event=>{event.preventDefault();try{await post({action:'note',email,note:new FormData(event.currentTarget).get('note')});openDetail(email);await load();}catch(error){alert(error.message);}});
      $('#detail-unsubscribe',content).addEventListener('click',async()=>{if(!confirm('Unsubscribe this contact from marketing email?'))return;await post({action:'status',email,status:'unsubscribed'});openDetail(email);await load();});
      $('#detail-delete',content).addEventListener('click',async()=>{if(!confirm('Permanently delete this unsubscribed lead profile and its private activity?'))return;await post({action:'delete',email});dialog.close();await load();});
    } catch(error) { content.innerHTML=`<p role="alert">${escape(error.message||'Could not load lead details.')}</p>`; }
  }
  tbody.addEventListener('click',event=>{const button=event.target.closest('[data-action="view"]');if(button)openDetail(button.dataset.email);});
  for(const selector of filters){const element=$(selector);element.addEventListener('input',()=>{if(selector==='#filter-date') {const custom=$('#filter-date').value==='custom';$('#custom-date-start').hidden=!custom;$('#custom-date-end').hidden=!custom;}clearTimeout(state.debounce);state.debounce=setTimeout(load,selector==='#lead-search'?180:0);});element.addEventListener('change',()=>{if(selector==='#filter-date'){const custom=$('#filter-date').value==='custom';$('#custom-date-start').hidden=!custom;$('#custom-date-end').hidden=!custom;}load();});}
  $('#export-leads').addEventListener('click',async()=>{try{const query=params();query.set('export','csv');const blob=await request(`/api/admin/leads?${query}`);const url=URL.createObjectURL(blob);const anchor=document.createElement('a');anchor.href=url;anchor.download='obi-ism-leads.csv';anchor.click();URL.revokeObjectURL(url);}catch(error){alert(error.message);}});
  $('#view-abandoned').addEventListener('click',()=>{$('#filter-status').value='checkout_abandoned';load();$('#abandoned-list').scrollIntoView({behavior:'smooth',block:'center'});});
  $('#lead-segments').addEventListener('click',event=>{const button=event.target.closest('[data-segment]');if(!button)return;let segment={};try{segment=JSON.parse(button.dataset.segment);}catch{};$('#filter-status').value=segment.status||'';$('#filter-source').value=segment.source||'';$('#filter-purchase').value=segment.purchase||'';$('#filter-campaign').value=segment.campaign||'';$('#filter-status').dataset.intent=segment.intent||'';$('#filter-status').dataset.tag=segment.tag||'';load();});
    $('#add-lead-open').addEventListener('click',()=>showAction('Add lead','<label>First name<input name="name" maxlength="80"></label><label>Email address<input name="email" type="email" maxlength="254" required></label><label>Source<select name="source"><option value="other">Other</option><option value="preview">Chapter Preview</option><option value="website_popup">Website Popup</option><option value="facebook_lead_ad">Facebook Lead Ad</option><option value="free_guide">Free Guide</option><option value="preface">Preface</option></select></label><label>Campaign<input name="campaign" maxlength="40"></label>','Add lead',data=>post({action:'add',name:data.get('name'),email:data.get('email'),source:data.get('source'),campaign:data.get('campaign')})));
  $('#create-segment-open').addEventListener('click',()=>showAction('Create saved segment','<label>Segment name<input name="name" maxlength="80" required></label><label>Status<select name="status"><option value="">Any status</option><option value="new">New</option><option value="engaged">Engaged</option><option value="checkout_abandoned">Checkout Abandoned</option><option value="purchased">Purchased</option></select></label><label>Source<select name="source"><option value="">Any source</option><option value="website_popup">Website Popup</option><option value="facebook_lead_ad">Facebook Lead Ad</option></select></label><label>Intent<select name="intent"><option value="">Any score</option><option value="high_intent">High intent</option></select></label><label>Tag<input name="tag" maxlength="40" placeholder="gift, bulk, diaspora…"></label>','Save segment',data=>post({action:'segment',name:data.get('name'),filters:{status:data.get('status'),source:data.get('source'),intent:data.get('intent'),tag:data.get('tag')}})));
  document.querySelectorAll('[data-dialog-close]').forEach(button=>button.addEventListener('click',()=>button.closest('dialog').close()));
  for(const dialog of document.querySelectorAll('dialog'))dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close();});
  load();
})();
