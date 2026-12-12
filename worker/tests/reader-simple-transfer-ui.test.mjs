import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const source=await readFile(new URL('../../assets/js/custom/reader-simple-transfer-20261212.js',import.meta.url),'utf8');
const storage=()=>{const values=new Map();return {getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)}};

test('reader offers a signed-in one-step move without password or email-code prompts',async()=>{
 const elements=new Map(),calls=[];let claims=0;
 function element(id){if(!elements.has(id))elements.set(id,{id,hidden:false,disabled:false,value:'NGN',textContent:'',innerHTML:'',events:{},className:'',classList:{contains:()=>false,toggle(){},add(){},remove(){}},addEventListener(name,handler){this.events[name]=handler},setAttribute(){},reportValidity:()=>true});return elements.get(id)}
 const document={getElementById:element,addEventListener(){},body:{append(){}},visibilityState:'visible'};
 const api=async(path,options={})=>{const payload=options.body?JSON.parse(options.body):null;calls.push({path,payload});
   if(path==='/api/reader/claim'){claims++;return {ok:false,status:claims===1?409:401,json:async()=>({error:claims===1?'This edition is already active on another device.':'Please sign in.'})}}
   if(path==='/api/features')return {ok:true,json:async()=>({features:{device_transfer:true}})};
   if(path==='/api/reader/transfer/direct')return {ok:true,status:200,json:async()=>payload.action==='quote'?{paymentRequired:false}:{access:true}};
   throw Error('Unexpected endpoint: '+path);
 };
 const location={search:'?session_id=obi_abcdefghijklmnop',pathname:'/reader',hash:'',hostname:'readobiism.com',port:'',assign(){}};
 const window={OBI_API:{fetch:api},addEventListener(){},matchMedia:()=>({matches:false}),getSelection:()=>null};
 vm.runInNewContext(source,{window,document,navigator:{},location,history:{state:null,replaceState(){}},sessionStorage:storage(),localStorage:storage(),crypto:{getRandomValues:bytes=>bytes.fill(7)},URL,URLSearchParams,Intl,Number,String,Boolean,JSON,Date,Map,setTimeout,clearTimeout,console});
 for(let i=0;i<8;i++)await new Promise(resolve=>setImmediate(resolve));
 assert.match(element('app').innerHTML,/Move your/);assert.doesNotMatch(element('app').innerHTML,/verification code|account password/i);
 assert.equal(element('transfer-submit').disabled,false);assert.match(element('transfer-submit').innerHTML,/MOVE EDITION/);
 await element('transfer-submit').events.click();
 const requests=calls.filter(call=>call.path==='/api/reader/transfer/direct');assert.deepEqual(requests.map(call=>call.payload.action),['quote','move']);assert.ok(requests.every(call=>!('password' in call.payload)&&!('code' in call.payload)));
});

test('reader displays the paid transfer amount and opens the selected secure checkout',async()=>{
 const elements=new Map(),calls=[],localStorage=storage();
 function element(id){if(!elements.has(id))elements.set(id,{id,hidden:false,disabled:false,value:id==='transfer-currency'?'USD':'',textContent:'',innerHTML:'',events:{},className:'',classList:{contains:()=>false,toggle(){},add(){},remove(){}},addEventListener(name,handler){this.events[name]=handler},setAttribute(){},reportValidity:()=>true});return elements.get(id)}
 const document={getElementById:element,addEventListener(){},body:{append(){}},visibilityState:'visible'};
 const api=async(path,options={})=>{const payload=options.body?JSON.parse(options.body):null;calls.push({path,payload});if(path==='/api/reader/claim')return {ok:false,status:409,json:async()=>({error:'This edition is already active on another device.'})};if(path==='/api/features')return {ok:true,json:async()=>({features:{device_transfer:true}})};if(path==='/api/reader/transfer/direct')return {ok:true,json:async()=>payload.action==='quote'?{paymentRequired:true,receiptEmail:'reader@example.test',prices:{USD:{subtotal_minor:499,fee_minor:0,total_minor:499}}}:{paymentRequired:true,orderId:'tpay_'+'a'.repeat(32),url:'https://checkout.stripe.com/c/pay/test'}};throw Error('Unexpected endpoint')};
 const location={search:'?session_id=obi_abcdefghijklmnop',pathname:'/reader',hash:'',hostname:'readobiism.com',port:'',assign(value){this.assigned=value}};
 const window={OBI_API:{fetch:api},addEventListener(){},matchMedia:()=>({matches:false}),getSelection:()=>null};
 vm.runInNewContext(source,{window,document,navigator:{},location,history:{state:null,replaceState(){}},sessionStorage:storage(),localStorage,crypto:{getRandomValues:bytes=>bytes.fill(7)},URL,URLSearchParams,Intl,Number,String,Boolean,JSON,Date,Map,setTimeout,clearTimeout,console});
 for(let i=0;i<8;i++)await new Promise(resolve=>setImmediate(resolve));
 assert.equal(element('transfer-payment').hidden,false);assert.match(element('transfer-price').textContent,/4\.99/);assert.equal(element('transfer-receipt-email').textContent,'reader@example.test');
 await element('transfer-submit').events.click();const move=calls.find(call=>call.payload?.action==='move');assert.equal(move.payload.quoted_total_minor,499);assert.equal(move.payload.currency,'USD');assert.equal(location.assigned,'https://checkout.stripe.com/c/pay/test');assert.match(localStorage.getItem('obi-ism.transfer-order.obi_abcdefghijklmnop'),/^tpay_/);
});
