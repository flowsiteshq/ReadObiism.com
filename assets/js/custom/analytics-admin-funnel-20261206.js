(() => {
 const $=id=>document.getElementById(id);let chart;
 function cell(row,value){const td=document.createElement('td');td.textContent=String(value);row.append(td)}
 function empty(tbody,colspan,text){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=colspan;td.textContent=text;tr.append(td);tbody.append(tr)}
 const number=value=>Number.isFinite(Number(value))?Number(value):0;
 const label=value=>value==='landing'?'Landing page':value==='sales'?'Sales page':value==='guide'?'Success guide':value==='journal'?'Journal listing':value==='bulk'?'Bulk orders':value==='sign_in'?'Sign in':value.startsWith('article:')?'Article: '+value.slice(8).replace(/-/g,' '):value;
 function ensureTablePanel(id,headingText,explanationText,columns){
  let body=$(id);
  if(body)return body;
  const section=document.createElement('section');section.className='panel analytics-panel';
  const heading=document.createElement('h2');heading.textContent=headingText;
  const explanation=document.createElement('p');explanation.textContent=explanationText;
  const scroll=document.createElement('div');scroll.className='analytics-scroll';
  const table=document.createElement('table'),head=document.createElement('thead'),header=document.createElement('tr');
  columns.forEach(title=>{const th=document.createElement('th');th.textContent=title;header.append(th)});
  head.append(header);table.append(head);body=document.createElement('tbody');body.id=id;table.append(body);scroll.append(table);
  section.append(heading,explanation,scroll);document.querySelector('.analytics-footnote').before(section);
  return body;
 }
 function render(data){
  const eventMap=new Map((data.days||[]).map(row=>[row.day+'|'+row.event,number(row.total)]));
  const visitorMap=new Map((data.visitors||[]).map(row=>[row.day,number(row.total)]));
  const days=Array.from({length:30},(_,i)=>{const d=new Date(data.today+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-29+i);return d.toISOString().slice(0,10)});
  const count=(day,event)=>eventMap.get(day+'|'+event)||0;
  $('metric-visitors').textContent=visitorMap.get(data.today)||0;
  $('metric-views').textContent=count(data.today,'page_view');
  $('metric-attempts').textContent=count(data.today,'checkout_attempt');
  $('metric-opened').textContent=count(data.today,'checkout_opened');
  const table=$('analytics-days');table.replaceChildren();
  days.slice().reverse().forEach(day=>{const tr=document.createElement('tr');[day,visitorMap.get(day)||0,count(day,'page_view'),count(day,'checkout_attempt'),count(day,'checkout_opened')].forEach(v=>cell(tr,v));table.append(tr)});
  if(window.Chart){chart?.destroy();chart=new window.Chart($('analytics-chart'),{type:'line',data:{labels:days,datasets:[{label:'Browsers',data:days.map(d=>visitorMap.get(d)||0),borderColor:'#b58b2a',backgroundColor:'#b58b2a',tension:.25},{label:'Page views',data:days.map(d=>count(d,'page_view')),borderColor:'#274b70',backgroundColor:'#274b70',tension:.25},{label:'Attempts',data:days.map(d=>count(d,'checkout_attempt')),borderColor:'#9e6546',backgroundColor:'#9e6546',tension:.25},{label:'Handoffs',data:days.map(d=>count(d,'checkout_opened')),borderColor:'#348269',backgroundColor:'#348269',tension:.25}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{position:'bottom'}},scales:{y:{beginAtZero:true,ticks:{precision:0}},x:{ticks:{maxTicksLimit:6}}}}})}
  const pages=$('analytics-pages');pages.replaceChildren();const rows=(data.breakdown||[]).filter(row=>row.event==='page_view');if(!rows.length)empty(pages,2,'No page views recorded yet.');rows.forEach(item=>{const tr=document.createElement('tr');cell(tr,label(item.page));cell(tr,number(item.total));pages.append(tr)});
  const interruptions=$('analytics-interruptions');interruptions.replaceChildren();const labels={checkout_review:'Paystack charge review shown',checkout_sign_in:'Sign-in required',checkout_auth_completed:'Sign-in completed for checkout',checkout_price_changed:'Price changed; retry needed',checkout_duplicate:'Existing edition warning',checkout_invalid_email:'Invalid receipt email',checkout_quote_failed:'Paystack quote unavailable',checkout_failed:'Checkout request failed',checkout_cancelled:'Returned from cancelled checkout',checkout_review_cancelled:'Payment review or warning cancelled',checkout_gift_details:'Gift details need correction',checkout_resume:'Checkout resumed after sign-in'};const events=(data.funnel||[]).filter(item=>labels[item.event]);if(!events.length)empty(interruptions,3,'No interruption events recorded yet. New tracking begins after this update.');events.forEach(item=>{const tr=document.createElement('tr');cell(tr,labels[item.event]);cell(tr,item.currency+' / '+item.mode);cell(tr,number(item.total));interruptions.append(tr)});
  const gateways=$('analytics-gateways');gateways.replaceChildren();const groups=new Map();(data.gateways||[]).forEach(row=>{const key=row.currency+' / '+row.mode;const values=groups.get(key)||{attempts:0,opened:0};if(row.event==='checkout_attempt')values.attempts+=number(row.total);if(row.event==='checkout_opened')values.opened+=number(row.total);groups.set(key,values)});if(!groups.size)empty(gateways,3,'No checkout activity recorded yet.');groups.forEach((v,key)=>{const tr=document.createElement('tr');cell(tr,key);cell(tr,v.attempts);cell(tr,v.opened);gateways.append(tr)});
  const sourceBody=ensureTablePanel('analytics-sources','Traffic sources','Broad session source, last 30 days, from when this feature is enabled. Events include repeats; these are not verified purchases or people. Google includes organic and paid traffic.',['Source','Page views','Preface opens','Guide requests','Checkout attempts','Handoffs']);
  sourceBody.replaceChildren();const sources=new Map();(data.attribution||[]).forEach(item=>{const counts=sources.get(item.source)||{};counts[item.event]=number(item.total);sources.set(item.source,counts)});if(!sources.size)empty(sourceBody,6,'No source data recorded yet.');sources.forEach((counts,source)=>{const row=document.createElement('tr');[source,counts.page_view||0,counts.preface_view||0,counts.guide_signup||0,counts.checkout_attempt||0,counts.checkout_opened||0].forEach(value=>cell(row,value));sourceBody.append(row)});
  const orderBody=ensureTablePanel('analytics-orders','Recorded payment orders','Last 30 days in Lagos time, based on the recorded grant or bulk payment date. A bulk order is one order and multiple copies. Amounts are gross, before refunds; statuses differ between individual and bulk records. These records must be reconciled with Paystack or Stripe and are not attributed to traffic sources.',['Currency','Record status','Orders','Copies','Gross recorded']);
  orderBody.replaceChildren();if(!data.recordedOrders)empty(orderBody,5,'Order totals are unavailable. Use Purchases and reconcile with the payment provider.');else if(!data.recordedOrders.length)empty(orderBody,5,'No payment-linked orders recorded for this period.');else data.recordedOrders.forEach(item=>{const row=document.createElement('tr');const amount=['NGN','USD'].includes(item.currency)?new Intl.NumberFormat('en',{style:'currency',currency:item.currency}).format(number(item.amount_minor)/100):String(number(item.amount_minor)/100);[item.currency,item.status,number(item.orders),number(item.copies),amount].forEach(value=>cell(row,value));orderBody.append(row)});
  const breakdownBody=ensureTablePanel('analytics-order-breakdown','Recorded orders by type','Unexpired self and gift records and paid bulk orders from the last 30 days. Amounts are gross, before fees and refunds; they are not profit or lifetime value. Reconcile with the payment providers.',['Order type','Currency','Orders','Copies','Gross recorded']);
  breakdownBody.replaceChildren();
  const kindNames={self:'Self edition',gift:'Gift edition',bulk:'Bulk order'};
  if(!data.orderBreakdown)empty(breakdownBody,5,'Order type breakdown unavailable.');
  else if(!data.orderBreakdown.length)empty(breakdownBody,5,'No unexpired paid orders in this period.');
  else data.orderBreakdown.forEach(item=>{const row=document.createElement('tr');const amount=['NGN','USD'].includes(item.currency)?new Intl.NumberFormat('en',{style:'currency',currency:item.currency}).format(number(item.amount_minor)/100):String(number(item.amount_minor)/100);[kindNames[item.kind]||item.kind,item.currency,number(item.orders),number(item.copies),amount].forEach(value=>cell(row,value));breakdownBody.append(row)});
  const activationBody=ensureTablePanel('analytics-activations','Reader activations','Unexpired paid single editions recorded in the last 30 days and their recorded device bindings. Tracking starts with this update; an activation does not mean the reader finished the book.',['Paid single editions','Activated on device','Activation rate']);
  activationBody.replaceChildren();
  if(!data.activations)empty(activationBody,3,'Activation tracking starts after this update.');
  else{const paid=number(data.activations.paidSingle),act=number(data.activations.activatedSingle),rate=paid>0?Math.round((act/paid)*100)+'%':'—';const row=document.createElement('tr');[paid,act,rate].forEach(v=>cell(row,v));activationBody.append(row)}
  const attrBody=ensureTablePanel('analytics-order-attribution','Attributed payment records','First-touch page and sanitized campaign tags captured on checkout and saved after payment verification. Privacy settings and interrupted journeys can leave orders unattributed. Reconcile totals with the payment providers.',['Landing page','Source','Campaign','Orders']);
  attrBody.replaceChildren();
  if(!Array.isArray(data.orderAttribution)||!data.orderAttribution.length)empty(attrBody,4,'No attributed orders recorded yet.');
  else data.orderAttribution.forEach(item=>{const row=document.createElement('tr');[label(item.landing_page),item.source,item.campaign||'—',number(item.orders)].forEach(v=>cell(row,v));attrBody.append(row)});
 }
 async function load(){const error=$('analytics-error'),refresh=$('analytics-refresh');error.hidden=true;refresh.disabled=true;try{const response=await window.OBI_API.fetch('/api/admin/analytics',{cache:'no-store'});if(response.status===401){location.replace('/admin/login.html');return}const data=await response.json();if(!response.ok)throw new Error(data.error||'Could not load analytics.');render(data)}catch(e){error.textContent=e.message||'Could not load analytics.';error.hidden=false}finally{refresh.disabled=false}}
 $('analytics-refresh').addEventListener('click',load);void load();
})();
