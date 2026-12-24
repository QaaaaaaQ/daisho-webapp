import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import {transform} from 'esbuild';

async function handlerFor(fetchImpl) {
  let handler;
  let source=await readFile(new URL('../supabase/functions/ai/index.ts',import.meta.url),'utf8');
  source=source.replace(/import\s*\{\s*serve\s*\}\s*from\s*["'][^"']+["'];/, 'const serve = globalThis.__serve;');
  const compiled=await transform(source,{loader:'ts',format:'iife',target:'es2022'});
  const context={__serve:fn=>{handler=fn;},Deno:{env:{get:key=>key==='GEMINI_API_KEY'?'test-key':undefined}},fetch:(url,options)=>url.endsWith('/rpc/current_user_role')?Response.json('employee'):fetchImpl(url,options),
    Request,Response,Headers,AbortController,crypto:webcrypto,atob,setTimeout,clearTimeout,console:{log(){},error(){}}};
  vm.runInNewContext(compiled.code,context);
  return handler;
}
const request=content=>new Request('https://example.invalid/ai',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer fixture'},body:JSON.stringify({type:'parse',messages:[{role:'user',content}],customers:[],products:[]})});
const google=parts=>new Response(JSON.stringify({candidates:[{content:{parts},finishReason:'STOP'}]}),{status:200});

test('provider quota errors are distinguished from unreadable input',async()=>{
  const handler=await handlerFor(async()=>new Response('{}',{status:429}));
  const data=await (await handler(request('12/3 検証用商店 真河豚ドレス20キロ×1700 税込納品書'))).json();
  assert.equal(data.errorCode,'provider_rate_limit');
  assert.match(data.message,/利用制限/);
});

test('billing failures give a clear message and do not pretend to have parsed a draft',async()=>{
 const handler=await handlerFor(async()=>new Response('{}',{status:402}));
 const data=await (await handler(request('12/3 検証用商店 真河豚ドレス20キロ×1700 税込納品書'))).json();
 assert.equal(data.errorCode,'provider_billing'); assert.match(data.message,/料金または残高/);assert.equal(data.doc,null);
});

test('extracts final response text after non-text parts and preserves explicit units',async()=>{
  const doc={docType:'納品書',date:'2026-12-03',customer:'検証用ホテル',amount:15700,items:[{name:'虎河豚アラ',qty:6.7,unit:'kg',price:1800,amount:12060,taxRate:8,taxIncluded:true},{name:'ベビーホタテ',qty:2.8,unit:'kg',price:1300,amount:3640,taxRate:8,taxIncluded:true}]};
  const handler=await handlerFor(async()=>google([{thoughtSignature:'opaque'}, {text:JSON.stringify({need_info:false,doc})}]));
  const data=await (await handler(request('12/3 検証用ホテル 虎河豚アラ6.7キロ×1800 ベビーホタテ2.8キロ×1300 15700税込 納品書'))).json();
  assert.equal(data.need_info,false);assert.equal(data.doc.items[1].unit,'kg');assert.equal(data.doc.amount,15700);
});

test('keeps recognized draft data while requesting clarification',async()=>{
  const partial={docType:'納品書',customer:'検証用商店',items:[{name:'真河豚ドレス',qty:20,unit:'kg'}]};
  const handler=await handlerFor(async()=>google([{text:JSON.stringify({need_info:true,message:'単価を確認してください',doc:partial})}]));
  const data=await (await handler(request('検証用商店 真河豚ドレス20キロ 納品書'))).json();
  assert.equal(data.need_info,true);assert.equal(data.doc.items[0].unit,'kg');
});

test('retains production tax multiplier behavior and requests JSON',async()=>{
 let jsonMode;
 const doc={docType:'納品書',items:[{name:'サザエ',qty:50,unit:'kg',price:1080,amount:54000,taxRate:8,taxIncluded:true}]};
 const handler=await handlerFor(async(_url, options)=>{jsonMode=JSON.parse(options.body).generationConfig.responseMimeType;return google([{text:JSON.stringify({need_info:false,doc})}]);});
 const data=await (await handler(request('サザエ 50×1080×1.08 58,320 税込み納品書'))).json();
 assert.equal(jsonMode,'application/json');assert.equal(data.doc.items[0].taxIncluded,false);assert.equal(data.doc.items[0].amount,54000);
});

test('preserves an explicitly tax-inclusive total when line amounts match',async()=>{
 const doc={docType:'納品書',amount:15700,items:[{name:'虎河豚アラ',amount:12060,taxIncluded:false},{name:'ベビーホタテ',amount:3640,taxIncluded:false}]};
 const handler=await handlerFor(async()=>google([{text:JSON.stringify({need_info:false,doc})}]));
 const data=await (await handler(request('合計15,700税込み納品書'))).json();
 assert.ok(data.doc.items.every(item=>item.taxIncluded));
});
