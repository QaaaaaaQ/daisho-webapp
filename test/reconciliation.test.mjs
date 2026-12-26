import test from 'node:test';
import assert from 'node:assert/strict';
import {readAll,joinAllocations} from '../src/lib/read-all.js';
import {reconciliationFiles,invoiceDetails} from '../src/lib/reconciliation.js';
import {csvDigest,recordBatch,readBatches,previousBatch} from '../src/lib/pca-history.js';

const query=range=>()=>({order(key){assert.equal(key,'id');return {range};}});
test('readAll uses the actual page length, including a server cap lower than requested',async()=>{
  const rows=Array.from({length:1341},(_,i)=>({id:'row'+i}));
  const starts=[];
  const result=await readAll('入金',query((start,end)=>{
    starts.push(start);
    assert.equal(end,start+499);
    return {data:rows.slice(start,start+400),count:rows.length};
  }));
  assert.deepEqual(result,rows);
  assert.deepEqual(starts,[0,400,800,1200]);
  assert.deepEqual(await readAll('入金',query(()=>({data:[],count:0}))),[]);
});

test('readAll rejects incomplete pages, missing keys, duplicates, changed totals and read errors',async()=>{
  for(const second of [
    {data:[],count:2},{data:[{}],count:2},{data:[{id:'a'}],count:2},
    {data:[{id:'b'}],count:3},{data:[{id:'b'}],count:null},{error:{message:'offline'}}
  ]){
    await assert.rejects(readAll('入金',query(start=>start?second:{data:[{id:'a'}],count:2})),/入金/);
  }
});

const payment={id:'P',amount:100000,payer:'甲,"商店"',payment_date:'2026-12-24',reference:'=1+2'};
const allocations=[60000,30000].map((amount,i)=>({id:'A'+i,payment_id:'P',amount,
  documents:{doc_no:'INV'+i,customer:'甲商店',created_by:'user'+i}}));
test('separate payment totals and allocation amounts even when two invoices share a payment',()=>{
  const files=reconciliationFiles(joinAllocations([payment],allocations));
  assert.deepEqual([files.count,files.allocationCount,files.received,files.allocated,files.unapplied],[1,2,'100000','90000','10000']);
  assert.equal(files.payments.split('\r\n').length,3);
  assert.ok(files.payments.includes('"甲,""商店""","\'=1+2","100000","90000","10000"'));
  assert.doesNotMatch(files.allocations,/入金額|未割当額|100000/);
  assert.equal(files.allocations.split('\r\n').length,4);
  for(const s of [files.payments,files.allocations])assert.equal(s.split('\uFEFF').length,2);
});
test('unallocated, fully allocated and fractional amounts remain exact',()=>{
  const files=reconciliationFiles(joinAllocations([{...payment,amount:0.3},{id:'Q',amount:'10.000001'}],
    allocations.map((a,i)=>({...a,amount:i?0.2:0.1}))));
  assert.deepEqual([files.received,files.allocated,files.unapplied],['10.300001','0.3','10.000001']);
  assert.match(files.payments,/"0.3","0.3","0"/);
});
test('reject ambiguous, duplicate or invalid payment data',()=>{
  const rows=joinAllocations([payment],allocations);
  assert.throws(()=>joinAllocations([],allocations),/取得範囲/);
  for(const invalid of [[payment],[...rows,...rows],joinAllocations([payment],[...allocations,...allocations]),
    ...[1,0,-1,'',NaN,'1.1234567'].map(amount=>[{...rows[0],amount}])]){
    assert.throws(()=>reconciliationFiles(invalid));
  }
});
test('employee preview retains amounts without disclosing other document details',()=>{
  const [row]=joinAllocations([payment],allocations,'user0');
  assert.equal(row.payment_allocations[0].documents.doc_no,'INV0');
  assert.equal(row.payment_allocations[1].documents,null);
  assert.equal(reconciliationFiles([row]).allocated,'90000');
});
test('invoice details exclude receipts, delivery notes and voids and reject invalid tax rates',()=>{
  const invoice={docType:'請求書',docNo:'OK',items:[{name:'魚',qty:1,price:100,amount:100,taxRate:8}]};
  const result=invoiceDetails([invoice,{...invoice,docNo:'VOID',voidedAt:'2026-12-01'},
    {...invoice,docType:'領収書'},{...invoice,docType:'納品書'}]);
  assert.match(result,/^\uFEFF書類種別/);
  assert.equal(result.split('\r\n').length,3);
  assert.match(result,/請求書,OK/);
  assert.throws(()=>invoiceDetails([]));
  assert.throws(()=>invoiceDetails([{...invoice,items:[]}]),/OK/);
  assert.throws(()=>invoiceDetails([{...invoice,items:[{...invoice.items[0],taxRate:5}]}]),/OK/);
});

function memory(){
  const map=new Map();
  return {get length(){return map.size;},key:i=>[...map.keys()][i],getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)};
}
const batch={id:'test',kind:'請求書',from:'2026-11',to:'2026-12',time:'2026-12-25T03:00:00Z',
  documentCount:2,lineCount:3,gross:4000,skipped:0};
test('PCA batches store only metadata per user and detect identical or overlapping downloads',async()=>{
  const store=memory(),digest=await csvDigest('fixture'),other=await csvDigest('changed');
  recordBatch('user',{...batch,digest,csv:'sensitive',customer:'sensitive'},store);
  const log=readBatches('user',store);
  assert.deepEqual(log,[{...batch,digest}]);
  assert.deepEqual(readBatches('user2',store),[]);
  assert.match(previousBatch(log,{...batch,digest}).reason,/同じ内容/);
  assert.match(previousBatch(log,{...batch,digest:other}).reason,/前回と異なり/);
  assert.match(previousBatch(log,{...batch,from:'2026-12',to:'2027-01',digest:other}).reason,/一部重複/);
  assert.equal(previousBatch(log,{...batch,from:'2027-01',to:'2027-01',digest:other}),null);
  assert.equal(previousBatch(log,{...batch,kind:'領収書',digest}),null);
});
test('unavailable or corrupt PCA history is distinguishable from an empty history',()=>{
  const store=memory();
  assert.throws(()=>readBatches('',store));
  assert.throws(()=>recordBatch('user',batch,{setItem(){throw Error('quota');}}));
  store.setItem('daisho.pca.v1.user:test','{}');
  assert.throws(()=>readBatches('user',store));
});
