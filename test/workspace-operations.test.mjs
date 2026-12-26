import test from 'node:test';
import assert from 'node:assert/strict';
import {salesReferences} from '../src/lib/sales-workspace.js';
import {inventoryAlerts,pdfBatch,showPayments,unbilledGroups} from '../src/lib/workspace-operations.js';

const item={productId:'p',name:'魚',qty:1,price:100,amount:100,unit:'kg',taxIncluded:false,taxRate:8};
const doc={id:'a',docNo:'A',customer:'甲',docType:'納品書',date:'2026-11-30',items:[item]};
const current={...doc,id:'b',docNo:'B',date:'2026-12-01'};
const other={...current,id:'c',docNo:'C',customer:'乙'};
const invoice={...current,id:'i',docNo:'I',docType:'請求書',sourceIds:['a']};
const voided={...current,id:'v',docNo:'V',voidedAt:'2026-12-05'};

test('payment reconciliation is off by default',()=>assert.equal(showPayments,false));
test('unbilled notes are grouped by customer with prior months, earliest date and gross amount',()=>{
  const rows=[other,doc,current,invoice,voided,{...current,convertedTo:'i'},{...doc,cashPaidRecordedAt:'2026-12-01'}];
  assert.deepEqual(unbilledGroups(rows,'2026-12'),[
    {name:'甲',count:2,prior:1,earliest:'2026-11-30',total:216,review:0},
    {name:'乙',count:1,prior:0,earliest:'2026-12-01',total:108,review:0}
  ]);
  const [invalid]=unbilledGroups([{...doc,items:[{...item,taxRate:0}]}],'2027-01');
  assert.equal(invalid.review,1);
  assert.equal(invalid.total,0);
});
test('batch PDF respects filtered order, customer, type and voids',()=>{
  const docs=[current,other,voided,invoice,doc];
  assert.deepEqual(pdfBatch(docs,'納品書','甲'),[current,doc]);
  assert.deepEqual(pdfBatch(docs,'請求書','甲'),[invoice]);
  assert.deepEqual(pdfBatch(docs,'納品書','乙'),[other]);
  assert.throws(()=>pdfBatch(docs,'請求書','乙'));
  assert.throws(()=>pdfBatch(docs,'納品書',''));
  assert.throws(()=>pdfBatch(docs,'領収書','甲'));
});
test('bad or duplicated PDF sources block the whole batch',()=>{
  for(const bad of [doc,{...current,items:[]},{...current,items:[{...item,taxRate:0}]},{...current,items:[{...item,amount:null}]}])
    assert.throws(()=>pdfBatch([doc,bad],'納品書','甲'));
});
test('latest five visible prices preserve tax basis and units, excluding other buyers and consolidated invoices',()=>{
  const history=Array.from({length:8},(_,i)=>({...doc,id:String(i),docNo:'D'+i,date:'2026-11-0'+(i+1),
    items:[{...item,taxIncluded:i%2===1,price:10+i,amount:10+i}]}));
  const refs=salesReferences([...history,invoice,voided,other],[{name:'甲'}],'甲','2026-12-25');
  assert.deepEqual(refs.get('p').prices.map(p=>p.docNo),['D7','D6','D5','D4','D3']);
  assert.equal(refs.get('p').prices[0].included,true);
  assert.equal(refs.get('p').prices[1].price,16);
  assert.equal(salesReferences(history,[{name:'甲'},{name:'甲'}],'甲','2026-12-25').get('p').prices.length,0);
});
test('stock warnings aggregate lots before comparing kg, ignore empty expired lots and do not mix units',()=>{
  const lot={product_id:'p',lot_code:'X',on_hand_kg:3,on_hand_cases:1,reserved_kg:1,reserved_cases:0,expires_on:'2026-12-25'};
  const product={id:'p',stock:5,name:'魚',unit:'kg'};
  const today='2026-12-25';
  assert.deepEqual(inventoryAlerts([product],[lot,{...lot,on_hand_kg:2}],today),[]);
  assert.deepEqual(inventoryAlerts([{...product,unit:'箱'}],[lot],today),[]);
  assert.deepEqual(inventoryAlerts([],[{...lot,expires_on:'2026-12-24',on_hand_kg:0,on_hand_cases:0,reserved_kg:0}],today),[]);
  const warnings=inventoryAlerts([product,{id:'q',stock:-1}],[{...lot,reserved_cases:2,expires_on:'2026-12-24'}],today);
  assert.equal(warnings.length,4);
  for(const msg of ['予約数','賞味期限切れ','ロット合計','マイナス'])assert.ok(warnings.some(s=>s.includes(msg)));
});
