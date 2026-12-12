(() => {
  const noop = Object.freeze({ track() {} });
  if (navigator.globalPrivacyControl || navigator.doNotTrack === '1' || window.doNotTrack === '1' || !window.crypto?.getRandomValues) {
    window.OBI_ANALYTICS = noop; return;
  }
  const path=location.pathname;
  let page='';
  if(path==='/'||path==='/index.html')page='landing';
  else if(/^\/sales(?:\.html)?\/?$/.test(path))page='sales';
  else if(/^\/blog(?:\.html)?\/?$/.test(path))page='journal';
  else if(/^\/api\/blog\/post\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path))page='article:'+path.split('/').pop();
  else if(/^\/bulk(?:\.html)?\/?$/.test(path))page='bulk';
  else if(/^\/login(?:\.html)?\/?$/.test(path))page='sign_in';
  if(!page){window.OBI_ANALYTICS=noop;return}
  // Retain only a broad source for this browser session, never campaign text or URLs.
  const allowedSources=['meta','google','whatsapp','email','direct','other'];
  function acquisitionSource(){
    let saved='';try{saved=sessionStorage.getItem('obi-ism.analytics-source')||''}catch{}
    const params=new URLSearchParams(location.search||'');
    const tagged=(params.get('utm_source')||'').toLowerCase();
    const medium=(params.get('utm_medium')||'').toLowerCase();
    let source='';
    if(tagged){
      if(/^(facebook|fb|instagram|ig|meta)$/.test(tagged))source='meta';
      else if(/^(google|googleads)$/.test(tagged))source='google';
      else if(/^(whatsapp|wa)$/.test(tagged))source='whatsapp';
      else if(/^(email|newsletter)$/.test(tagged)||medium==='email')source='email';
      else source='other';
    } else if(allowedSources.includes(saved)) return saved;
    else if(document.referrer){try{const host=new URL(document.referrer).hostname.toLowerCase();if(host==='facebook.com'||host.endsWith('.facebook.com')||host==='instagram.com'||host.endsWith('.instagram.com'))source='meta';else if(host==='google.com'||host.endsWith('.google.com'))source='google';else if(host==='whatsapp.com'||host.endsWith('.whatsapp.com'))source='whatsapp';else source='other'}catch{source='other'}}
    else source='direct';
    try{sessionStorage.setItem('obi-ism.analytics-source',source)}catch{}
    return source;
  }
  let memoryDay='',memoryId='';
  function visitor(){
    const day=new Date(Date.now()+3600000).toISOString().slice(0,10);
    if(memoryDay===day&&memoryId)return memoryId;
    try{const record=JSON.parse(localStorage.getItem('obi-ism.analytics-daily')||'null');if(record?.day===day&&/^[a-f0-9]{32}$/.test(record.id)){memoryDay=day;memoryId=record.id;return memoryId}}catch{}
    const bytes=new Uint8Array(16);crypto.getRandomValues(bytes);memoryId=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');memoryDay=day;
    try{localStorage.setItem('obi-ism.analytics-daily',JSON.stringify({day,id:memoryId}))}catch{}
    return memoryId;
  }
  function track(event,details={}){
    try { window.OBI_META?.track(event, details); } catch {}
    if(!['page_view','preface_view','guide_signup','checkout_attempt','checkout_opened','checkout_review','checkout_sign_in','checkout_price_changed','checkout_duplicate','checkout_invalid_email','checkout_quote_failed','checkout_failed','checkout_cancelled','checkout_review_cancelled','checkout_gift_details','checkout_resume'].includes(event))return;
    const currency=['NGN','USD'].includes(details.currency)?details.currency:'none';
    const mode=['self','gift','bulk'].includes(details.mode)?details.mode:'none';
    const payload=JSON.stringify({event,page,currency,mode,visitor:visitor(),source:acquisitionSource()});
    try{fetch('/api/metrics/events',{method:'POST',headers:{'content-type':'application/json'},body:payload,credentials:'same-origin',keepalive:true}).catch(()=>{})}catch{}
  }
  window.OBI_ANALYTICS=Object.freeze({track});
  track('page_view');
})();
