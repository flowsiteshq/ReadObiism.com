import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const source=await readFile(new URL('../../assets/js/custom/reader-simple-transfer-20261212.js',import.meta.url),'utf8');
const storage=()=>{const values=new Map();return {getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)}};


test('reader directs an unauthorized user to sign in without a transfer checkout',async()=>{
 const elements=new Map(),calls=[];
 function element(id){if(!elements.has(id))elements.set(id,{id,hidden:false,disabled:false,value:'NGN',textContent:'',innerHTML:'',events:{},className:'',classList:{contains:()=>false,toggle(){},add(){},remove(){}},addEventListener(name,handler){this.events[name]=handler},setAttribute(){}});return elements.get(id)}
 const document={getElementById:element,addEventListener(){},body:{append(){}},visibilityState:'visible'};
 const api=async(path,options={})=>{calls.push(path);if(path==='/api/reader/claim')return {ok:false,status:401,json:async()=>({error:'Please sign in.'})};throw Error('Unexpected endpoint')};
 const location={search:'?session_id=obi_abcdefghijklmnop',pathname:'/reader',hash:'',hostname:'readobiism.com',port:'',assign(value){this.assigned=value}};
 const window={OBI_API:{fetch:api},addEventListener(){},matchMedia:()=>({matches:false}),getSelection:()=>null};
 vm.runInNewContext(source,{window,document,navigator:{},location,history:{state:null,replaceState(){}},sessionStorage:storage(),localStorage:storage(),crypto:{getRandomValues:bytes=>bytes.fill(7)},URL,URLSearchParams,Intl,Number,String,Boolean,JSON,Date,Map,setTimeout,clearTimeout,console});
 for(let i=0;i<8;i++)await new Promise(resolve=>setImmediate(resolve));
 assert.match(element('app').innerHTML,/Sign in to the account/);
 assert.doesNotMatch(element('app').innerHTML,/CONTINUE TO PAYMENT/);
 element('return').events.click();assert.equal(location.assigned,'/login?next=reader');
 assert.deepEqual(calls,['/api/reader/claim']);
});
