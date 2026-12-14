(() => {
  const standard = document.querySelector('#edition .purchase-box');
  if (!standard || !window.OBI_API) return;
  const params = new URLSearchParams(location.search);
  const api = window.OBI_API.fetch;
  const chooser = document.createElement('div');
  chooser.className = 'edition-plan-area';
  chooser.hidden = true;
  chooser.innerHTML = '<div class="edition-plan-selector" role="group" aria-label="Choose your edition"><button type="button" data-plan="ebook" aria-pressed="true"><strong>Digital edition</strong><small>Read the complete book</small></button><button type="button" data-plan="read_along" aria-pressed="false"><strong>Read Along</strong><small>$14.95 USD / year</small></button></div>';
  const annual = document.createElement('aside');
  annual.className = 'purchase-box read-along-checkout';
  annual.hidden = true;
  annual.innerHTML = '<p class="small">ANNUAL MEMBERSHIP</p><p class="purchase-product">OBI-ISM Read Along<br><span>Complete ebook + synchronized audio</span></p><p class="price">$14.95<span class="annual-unit"> / year USD</span></p><p class="purchase-note">Listen while following the highlighted paragraph. Includes the complete protected digital edition.</p><ul class="annual-benefits"><li>Full ebook access for the membership term</li><li>Chapter-by-chapter narration and playback speed (device voice when cloud narration is unavailable)</li><li>Secure annual billing through Stripe</li></ul><p class="currency-suggestion">Read Along is billed in USD.</p><form id="annual-checkout-form"><div class="purchase-field"><label class="purchase-label" for="annual-email">Email for your receipt</label><input id="annual-email" type="email" autocomplete="email" required placeholder="you@example.com"></div><div class="purchase-field"><label class="purchase-label" for="annual-name">Your name (optional)</label><input id="annual-name" maxlength="80" autocomplete="name" placeholder="Name for your dedication"></div><button class="purchase-button" type="submit">GET READ ALONG — $14.95 / YEAR</button><p class="checkout-reassurance">Renews annually at $14.95 USD until cancelled. Manage billing from your reader.</p><p class="purchase-status" role="status" aria-live="polite"></p></form><p class="gift-redeem"><a href="/terms">Terms of use</a> · <a href="/refund">Refund policy</a> · <a href="mailto:admin@readobiism.com">Support</a></p>';
  const group = document.createElement('div');group.className='edition-plan-group';
  standard.before(group);group.append(chooser,standard,annual);
  let choice='ebook',submitting=false;
  function select(plan){
    if(submitting)return;
    choice=plan;standard.hidden=plan==='read_along';annual.hidden=plan!=='read_along';
    chooser.querySelectorAll('[data-plan]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.plan===plan)));
  }
  chooser.addEventListener('click',e=>{const b=e.target.closest('[data-plan]');if(b)select(b.dataset.plan);});
  api('/api/features',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(data=>{
    if(data?.features?.read_along!==true)return;
    chooser.hidden=false;
    if(params.get('plan')==='read_along')select('read_along');
  }).catch(()=>{});
  const form=annual.querySelector('form'), email=form.querySelector('#annual-email'),name=form.querySelector('#annual-name'),status=form.querySelector('[role=status]'),button=form.querySelector('button');
  api('/api/account/access',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(a=>{if(a?.authenticated&&a.email&&!/@phone\.obiism\.local$/i.test(a.email)&&!email.value)email.value=a.email}).catch(()=>{});
  if(params.get('plan')==='read_along'&&params.get('purchase')==='cancelled')try{const saved=JSON.parse(sessionStorage.getItem('obi.read-along-draft')||'null');if(saved){email.value=saved.email||'';name.value=saved.name||'';status.textContent='Payment was not completed. You can try again.';}}catch{}
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(submitting||!form.reportValidity())return;
    submitting=true;button.disabled=true;status.textContent='Opening secure annual checkout…';
    try{
      const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
      const token=[...crypto.getRandomValues(new Uint8Array(48))].map(b=>alphabet[b%alphabet.length]).join('');
      const response=await api('/api/checkout',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({plan:'read_along',currency:'USD',quoted_unit_minor:1495,email:email.value.trim(),reader_name:name.value.trim(),device_token:token,return_page:'/checkout.html',attribution:window.OBI_ANALYTICS?.attribution?.()||null})});
      const data=await response.json().catch(()=>({}));
      if(!response.ok)throw Error(data.error||'Checkout could not be started.');
      if(!/^cs_[A-Za-z0-9_]{12,255}$/.test(data.sessionId||''))throw Error('Invalid checkout reference.');
      const url=new URL(data.url);if(url.protocol!=='https:'||url.hostname!=='checkout.stripe.com')throw Error('Invalid payment destination.');
      localStorage.setItem('obi-ism.reader-device.'+data.sessionId,token);
      sessionStorage.setItem('obi.read-along-draft',JSON.stringify({email:email.value,name:name.value}));
      location.assign(url.href);
    }catch(error){status.textContent=error.message||'Unable to start checkout.';submitting=false;button.disabled=false;}
  });
})();
