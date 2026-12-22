import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const loginSource=await readFile(new URL('../../assets/js/custom/login-bulk-fix-20261211.js',import.meta.url),'utf8');
const forgotSource=await readFile(new URL('../../assets/js/custom/forgot-password.js',import.meta.url),'utf8');
const storage=()=>{const data=new Map();return {getItem:key=>data.get(key)||null,setItem:(key,value)=>data.set(key,String(value)),removeItem:key=>data.delete(key)}};
function elements(){const map=new Map();const get=id=>{if(!map.has(id))map.set(id,{value:'',hidden:false,disabled:false,textContent:'',innerHTML:'',events:{},classList:{toggle(){}},addEventListener(name,handler){this.events[name]=handler},focus(){},requestSubmit(){return this.events.submit?.({preventDefault(){}})}});return map.get(id)};return {get,map}}

test('checkout sign-up pre-fills the receipt email and offers sign-in for an existing account',async()=>{
 const el=elements(),sessionStorage=storage();sessionStorage.setItem('obi-ism.checkout-draft',JSON.stringify({email:'buyer@example.test',startedAt:Date.now()}));
 const location={search:'?next=checkout',hostname:'readobiism.com',port:'',assign(){}};
 const window={OBI_API:{fetch:async()=>({ok:false,status:409,json:async()=>({error:'An account already exists for this email. Sign in instead.'})})}};
 vm.runInNewContext(loginSource,{window,document:{getElementById:el.get},location,sessionStorage,localStorage:storage(),URLSearchParams,Date,JSON,String,Boolean,console});
 assert.equal(el.get('identifier').value,'buyer@example.test');el.get('password').value='12345678';await el.get('form').onsubmit({preventDefault(){}});
 assert.match(el.get('message').textContent,/Sign in to continue/);assert.equal(el.get('heading').textContent,'Welcome back.');assert.equal(el.get('forgot-password').href,'/forgot-password?next=checkout');
});

test('new checkout registration signs in and returns to the saved checkout',async()=>{
 const el=elements(),localStorage=storage(),assigned=[];const location={search:'?next=checkout',hostname:'readobiism.com',port:'',assign:value=>assigned.push(value)};
 const window={OBI_API:{checkoutDestination:()=>'/sales?checkout=continue#edition',fetch:async()=>({ok:true,json:async()=>({account:{email:'buyer@example.test'},access:false,token:'new-session-token'})})}};
 vm.runInNewContext(loginSource,{window,document:{getElementById:el.get},location,sessionStorage:storage(),localStorage,URLSearchParams,Date,JSON,String,Boolean,console});
 assert.equal(el.get('heading').textContent,'Create your account.');
 el.get('identifier').value='buyer@example.test';el.get('password').value='12345';await el.get('form').onsubmit({preventDefault(){}});
 assert.equal(localStorage.getItem('obi-ism.session-token'),'new-session-token');assert.deepEqual(assigned,['/sales?checkout=continue#edition']);
});

test('direct account creation and sign-in without an edition go straight to checkout',async()=>{
 const run=async({search='',mode='login'})=>{
  const el=elements(),assigned=[];const location={search,hostname:'readobiism.com',port:'',assign:value=>assigned.push(value)};
  const window={OBI_API:{checkoutDestination:()=>'/checkout.html?checkout=continue#edition',fetch:async()=>({ok:true,json:async()=>({account:{email:'buyer@example.test'},access:false,token:'new-session-token'})})}};
  vm.runInNewContext(loginSource,{window,document:{getElementById:el.get},location,sessionStorage:storage(),localStorage:storage(),URLSearchParams,Date,JSON,String,Boolean,console});
  if(mode==='register') el.get('create-tab').onclick();
  el.get('identifier').value='buyer@example.test';el.get('password').value=mode==='register'?'12345':'12345678';await el.get('form').onsubmit({preventDefault(){}});
  return assigned;
 };
 assert.deepEqual(await run({mode:'register'}),['/checkout.html?checkout=continue#edition']);
 assert.deepEqual(await run({mode:'login'}),['/checkout.html?checkout=continue#edition']);
 assert.deepEqual(await run({search:'?next=reader',mode:'login'}),['/checkout.html?checkout=continue#edition']);
 assert.deepEqual(await run({search:'?next=security',mode:'login'}),['/security']);
 const seat='seat_'+'a'.repeat(48);
 assert.deepEqual(await run({search:'?next=bulk-redeem&seat='+seat,mode:'login'}),['/bulk-redeem?seat='+seat]);
});

test('cookie-based sign-in removes a stale browser token before opening the reader',async()=>{
 const el=elements(),localStorage=storage(),assigned=[];localStorage.setItem('obi-ism.session-token','expired-token');
 const location={search:'',hostname:'readobiism.com',port:'',assign:value=>assigned.push(value)};
 const window={OBI_API:{fetch:async()=>({ok:true,status:200,json:async()=>({account:{email:'reader@example.test'},access:true,sessionId:'obi_abcdefghijklmnop'})})}};
 vm.runInNewContext(loginSource,{window,document:{getElementById:el.get},location,sessionStorage:storage(),localStorage,URLSearchParams,Date,JSON,String,Boolean,console});
 el.get('identifier').value='reader@example.test';el.get('password').value='12345678';await el.get('form').onsubmit({preventDefault(){}});
 assert.equal(localStorage.getItem('obi-ism.session-token'),null);assert.deepEqual(assigned,['/reader?session_id=obi_abcdefghijklmnop']);
});

test('password reset continues to the edition without asking for another sign-in',async()=>{
  const el=elements(),assigned=[],calls=[];const location={search:'',assign:value=>assigned.push(value)};
  const window={OBI_API:{fetch:async(path)=>{calls.push(path);return {ok:true,json:async()=>path.endsWith('/forgot')?{}:{ok:true,access:false}}}},OBI_TOAST:{show(){}}};
  vm.runInNewContext(forgotSource,{window,document:{getElementById:el.get},location,localStorage:storage(),URLSearchParams,setTimeout:fn=>fn(),console});
  el.get('email').value='buyer@example.test';await el.get('forgot-form').events.submit({preventDefault(){}});el.get('code').value='12345678';el.get('new-password').value='12345';el.get('confirm-password').value='12345';await el.get('reset-form').events.submit({preventDefault(){}});
  assert.deepEqual(calls,['/api/account/password/forgot','/api/account/password/reset']);assert.deepEqual(assigned,['/#edition']);
});

test('password recovery restores the session and opens an existing reader directly',async()=>{
 const el=elements(),assigned=[],localStorage=storage(),location={search:'',assign:value=>assigned.push(value)};
 const window={OBI_API:{fetch:async path=>({ok:true,json:async()=>path.endsWith('/forgot')?{}:{ok:true,access:true,sessionId:'obi_abcdefghijklmnop',token:'fresh-session-token'}})},OBI_TOAST:{show(){}}};
 vm.runInNewContext(forgotSource,{window,document:{getElementById:el.get},location,localStorage,URLSearchParams,setTimeout:fn=>fn(),console});
 el.get('email').value='reader@example.test';await el.get('forgot-form').events.submit({preventDefault(){}});el.get('code').value='12345678';el.get('new-password').value='12345';el.get('confirm-password').value='12345';await el.get('reset-form').events.submit({preventDefault(){}});
 assert.equal(localStorage.getItem('obi-ism.session-token'),'fresh-session-token');assert.deepEqual(assigned,['/reader?session_id=obi_abcdefghijklmnop']);
});

test('resend-code errors remain visible on the active reset form',async()=>{
 const el=elements(),location={search:'',assign(){}};el.get('reset-form').hidden=true;
 let requests=0;
 const window={OBI_API:{fetch:async()=>{requests++;return requests===1?{ok:true,json:async()=>({})}:{ok:false,status:503,json:async()=>({error:'Password recovery is not available right now. Please contact support.'})}}},OBI_TOAST:{show(){}}};
 vm.runInNewContext(forgotSource,{window,document:{getElementById:el.get},location,localStorage:storage(),URLSearchParams,setTimeout,console});
 el.get('email').value='reader@example.test';await el.get('forgot-form').events.submit({preventDefault(){}});assert.equal(el.get('reset-form').hidden,false);
 await el.get('resend-code').events.click();await new Promise(resolve=>setTimeout(resolve,0));assert.match(el.get('reset-message').textContent,/contact support/i);
});

test('reset email link fills the code and removes it from the address bar',()=>{
 const el=elements(),changes=[];const location={search:'?email=reader%40example.test',hash:'#code=12345678',pathname:'/forgot-password',assign(){}};
 const window={OBI_API:{fetch:async()=>{}},OBI_TOAST:{show(){}}};
 vm.runInNewContext(forgotSource,{window,document:{getElementById:el.get},location,history:{state:null,replaceState(_state,_title,url){changes.push(url)}},localStorage:storage(),URLSearchParams,setTimeout,console});
 assert.equal(el.get('code').value,'12345678');assert.equal(el.get('reset-form').hidden,false);assert.deepEqual(changes,['/forgot-password']);assert.match(el.get('sub').textContent,/code is ready/i);
});
