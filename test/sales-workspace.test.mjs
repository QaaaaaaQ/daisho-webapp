import test from 'node:test';
import assert from 'node:assert/strict';
import {salesReferences,productChoices,quantityByProduct,repeatDraft,documentIndex,filterHistory,noFilters,filterError} from '../src/lib/sales-workspace.js';
import {filterProducts} from '../src/lib/master-list.js';

const day='2026-12-12', today='2026-12-25';
const customers=[{name:'甲'},{name:'乙'}];
const products=[{id:'q',name:'白子',pendingReview:true},{id:'p',name:'トラフグ',code:'P-1',unit:'kg',category:'ふぐ類',price:150},
  {id:'r',name:'旧品',pendingReview:true,archivedAt:day}];
const item={productId:'p',name:'トラフグ',qty:1,unit:'kg',price:100,amount:100,taxIncluded:false,taxRate:8};
const doc={id:'d',docNo:'DEL-01',docType:'納品書',customer:'甲',date:day,items:[item],savedBy:'田中',stockManaged:true};
const invoice={...doc,id:'i',docNo:'INV-1',docType:'請求書',sourceIds:['d'],items:[{...item,sourceDocumentId:'d'}]};
const receipt={...doc,id:'r',docType:'領収書',docNo:'R-1',amount:110};
const search=(index,extra={},args={})=>filterHistory(index,{status:'active',type:'全て',customer:'',query:'',extra:{...noFilters,...extra},...args}).map(d=>d.id);

test('prior price uses visible sales only, ignoring duplicates, future, void, quote and invalid receipts',()=>{
  const recent={...doc,id:'new',date:'2026-12-20',items:[{...item,price:123,amount:123,taxIncluded:true}]};
  const later={...doc,date:today};
  const rows=[recent,doc,invoice,{...later,docType:'見積書'},{...later,voidedAt:today},
    {...later,customer:'乙'},{...later,id:'editing'}, {...later,date:'2026-12-26'},
    {...receipt,date:today},{...later,items:[{...item,productId:null}]}];
  const refs=salesReferences(rows,customers,'甲',today,'editing');
  assert.equal(refs.size,1);
  assert.equal(refs.get('p').count,2);
  assert.deepEqual(refs.get('p').previous,{day:recent.date,key:recent.date+'|',unit:'kg',price:123,included:true});
  assert.equal(products[1].price,150);
});
test('no customer-specific suggestion on ambiguous names or other customers',()=>{
  for(const master of [[],[...customers,{name:'甲'}]]){
    assert.equal(salesReferences([doc],master,'甲',today).get('p').previous,null);
  }
  assert.equal(salesReferences([doc],customers,'乙',today).get('p').count,0);
  assert.equal(salesReferences([],customers,'甲',today).size,0);
});
test('customer repeat frequency precedes recency, Japanese multi-key search excludes archived items',()=>{
  const rows=[{...doc,items:[item,item]},{...doc,customer:'乙',date:today,items:[{...item,productId:'q'}]}];
  const refs=salesReferences(rows,customers,'甲',today);
  assert.equal(refs.get('p').count,1);
  assert.deepEqual(productChoices(products,refs,'').map(p=>p.id),['p','q']);
  assert.equal(productChoices(products,salesReferences(rows,customers,'',today),'')[0].id,'q');
  assert.deepEqual(productChoices(products,refs,'ﾄﾗふぐ Ｐ-１'),[products[1]]);
  assert.deepEqual(filterProducts(products,{filters:{},pendingOnly:true}),[products[0]]);
});
test('stock estimate sums repeated lines without mixing units',()=>{
  const lines=[item,{...item,qty:'3.5'},{...item,unit:'箱',qty:9},{...item,productId:null}];
  assert.equal(quantityByProduct(lines,products).get('p'),4.5);
});
test('copy keeps sale terms but removes identity, shipment links, cash and due dates',()=>{
  const src={...invoice,bank:'A',dueDate:day,expiryDate:day,subject:'魚・魚',cashPaidRecordedAt:day,
    stockManaged:true,inventoryMode:'reserved',taxSummary:{},amount:108,convertedTo:'x',voidedAt:day};
  const draft=repeatDraft(src,today);
  for(const key of ['id','docNo','savedBy','convertedTo','cashPaidRecordedAt','taxSummary','stockManaged','inventoryMode','voidedAt'])assert.ok(!(key in draft));
  assert.deepEqual(draft.sourceIds,[]);
  assert.deepEqual([draft.subject,draft.bank,draft.customer,draft.amount,draft.date,draft.expiryDate,draft.dueDate],['魚','A','甲','',today,'','']);
  assert.ok(!('sourceDocumentId' in draft.items[0]));
  assert.deepEqual([draft.items[0].date,draft.items[0].price,draft.items[0].taxRate,draft.items[0].unit],[today,100,8,'kg']);
  draft.items[0].price=999;
  assert.equal(src.items[0].price,100);
  assert.equal(repeatDraft({...receipt,items:[{...item,receiptTaxSummary:true}]},today).items.length,0);
});
test('linked number, product, staff, tax and inclusive total/date filters combine',()=>{
  const index=documentIndex([{...doc,convertedTo:'i'},invoice,receipt],products,'2026-12','2026-12');
  assert.deepEqual(search(index,{from:day,to:day,staff:'田中',rate:'8',min:'108',max:'108'},{query:'とらふぐ ＤＥＬ-０１',customer:'甲'}),['i']);
  for(const extra of [{rate:'10'},{from:today},{max:'107'},{staff:'佐藤'},{min:'111'}])assert.deepEqual(search(index,extra),[]);
  assert.deepEqual(search(index,{},{status:'converted'}),['d']);
  assert.deepEqual(search(documentIndex([invoice],products),{},{query:'DEL-01'}),[]);
});
test('PCA exception and receipt mismatch counts respect export month, voids and legacy rows',()=>{
  const docs=[receipt,{...receipt,id:'blank',items:[]},{...receipt,id:'v',voidedAt:today},
    {...doc,id:'bad',sourceIds:'legacy',items:[{...item,taxRate:0}]}];
  const index=documentIndex(docs,products,'2026-12','2026-12');
  assert.deepEqual(search(index,{issue:'mismatch'}),['r']);
  assert.deepEqual(search(index,{issue:'pca'}),['r','blank']);
  assert.deepEqual(search(index,{issue:'review'}),['bad']);
  assert.deepEqual(search(index,{},{status:'voided'}),['v']);
  assert.deepEqual(search(documentIndex(docs,products,'2027-01','2027-01'),{issue:'pca'}),[]);
});
test('invalid ranges show an error and return no rows',()=>{
  for(const extra of [{from:today,to:day},{min:'2',max:'1'},{min:'-1'}]){
    assert.ok(filterError({...noFilters,...extra}));
    assert.deepEqual(search(documentIndex([doc],products),extra),[]);
  }
});
