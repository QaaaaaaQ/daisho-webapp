import test from 'node:test';
import assert from 'node:assert/strict';
import { masterSearch, filterProducts, toggleFilter, sortMaster } from '../src/lib/master-list.js';
import { preparePcaInvoices, pcaInvoicesToCSV } from '../src/lib/pca-sales.js';
import { pcaReceiptsToCSV } from '../src/lib/pca-receipts.js';

const products=[
  {id:'p', name:'トラフグ', origin:'長崎', category:'ふぐ類', code:'P-001', stock:0},
  {id:'q', name:'白子', origin:'山口', category:'ふぐ類', stock:-1},
  {id:'r', name:'蛤', origin:'長崎', category:'蛤', stock:null},
];
test('search allows mixed kana, full width codes, names and phone digits',()=>{
  assert.deepEqual(filterProducts(products,{query:'Ｐ-００１　とらﾌｸﾞ 長崎',filters:{}}),[products[0]]);
  assert.ok(masterSearch('神戸 ０７８１２３',['name','tel'])({name:'神戸支店',tel:'078-123-0000'}));
});
test('column filters compose and a second click only clears that key',()=>{
  let filters=toggleFilter({},'category','ふぐ類');
  filters=toggleFilter(filters,'origin','長崎');
  assert.deepEqual(filterProducts(products,{filters}),[products[0]]);
  filters=toggleFilter(filters,'origin','長崎');
  assert.deepEqual(filterProducts(products,{filters,onlyNegative:true}),[products[1]]);
  assert.deepEqual(filters,{category:'ふぐ類'});
});
test('empty inventory sorts last in either direction without moving source rows',()=>{
  assert.deepEqual(sortMaster(products,'stock',1).map(p=>p.stock),[-1,0,null]);
  assert.deepEqual(sortMaster(products,'stock',-1).map(p=>p.stock),[0,-1,null]);
  assert.deepEqual(products.map(p=>p.stock),[0,-1,null]);
});
const months=['2026-12','2026-12'];
const customers=[{name:'甲,商店',code:'0001'}];
const doc={customer:'甲,商店',docType:'請求書',date:'2026-12-30',items:[
  {productId:'p',name:'トラフグ',amount:100,taxRate:8},
  {name:'送料',amount:100,taxRate:10},
]};
test('preview uses allocated posting lines and the original CSV quoting and dates',()=>{
  const docs=[doc,{...doc,voidedAt:'2026-12-30'},{...doc,items:[{...doc.items[0],date:'2026-11-30'}]}];
  const result=preparePcaInvoices(docs,customers,products,...months);
  assert.deepEqual(result.summary,{documentCount:1,lineCount:2,net:200,tax8:8,tax10:10,gross:218});
  assert.equal(result.csv,pcaInvoicesToCSV(docs,customers,products,...months));
  assert.match(result.csv,/"甲,商店"/);
  assert.throws(()=>preparePcaInvoices(docs,customers,products,'2027-01','2026-12'),/開始月/);
});
test('receipt omissions and mismatches stay out of the totals',()=>{
  const receipt={...doc,docType:'領収書',amount:218};
  const result=pcaReceiptsToCSV([receipt,{...receipt,amount:219},{...receipt,items:[]}],products,...months);
  assert.equal(result.skippedDocuments.length,1);
  assert.equal(result.amountMismatchDocuments.length,1);
  assert.deepEqual(result.summary,{documentCount:1,lineCount:2,net:200,tax8:8,tax10:10,gross:218});
});
