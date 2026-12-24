import {test} from 'node:test';
import assert from 'node:assert/strict';
import {salesDraft} from '../src/lib/ai-draft.js';
import {saveValidatedDocument} from '../src/lib/save-document.js';
import {documentTax} from '../src/lib/money.js';
import {pcaInputIssues} from '../src/lib/input-quality.js';

const line = {name:'小セット',qty:2,unit:'セット',price:11000,taxIncluded:true,taxRate:8};
const doc = {docType:'請求書',customer:'新規テスト商店',date:'2026-12-20',items:[line,{...line,name:'大セット',qty:1,price:15000}]};
const res = {need_info:true,doc,unrecognized:[{field:'customer',reason:'未登録の取引先です'},{field:'items.name',reason:'未登録の商品です'}]};
const text = '小セット11000×2 大セット15000 37,000税込み請求書';
test('registration alone allows one new invoice, with shipment and no implicit master codes',async()=>{
  const draft=salesDraft({...res,doc:{...doc,id:'unsafe',stockManaged:true}},text);
  assert.equal(draft.review,false);
  assert.equal(draft.doc.id,undefined);
  assert.equal(draft.doc.stockManaged,true);
  assert.equal(documentTax(draft.doc).total,37000);
  const reconciled=salesDraft({...res,doc:{...doc,items:doc.items.map(i=>({...i,taxIncluded:false}))}},text);
  assert.equal(reconciled.review,false);
  assert.equal(documentTax(reconciled.doc).total,37000);
  assert.ok(pcaInputIssues(draft.doc).length);
  let calls=0;
  await saveValidatedDocument(draft.doc,[],[],async()=>calls++,{salesDraft:true});
  assert.equal(calls,1);
});
test('ambiguous, missing or conflicting values require editing',()=>{
  assert.ok(salesDraft(res,text.replace('37,000','38,000')).review);
  assert.ok(salesDraft({...res,unrecognized:[{field:'items.name',reason:'複数候補'}]},text).review);
  for(const patch of [{price:null},{qty:0},{amount:1},{taxRate:0},{unit:''},{taxIncluded:null}]) {
    const draft=salesDraft({...res,doc:{...doc,items:[{...line,...patch}]}},'請求書');
    assert.ok(draft.review);
    assert.equal(draft.doc.items[0].name,line.name);
  }
});
test('PCA exceptions never bypass amount, duplicate customer or receipt checks',async()=>{
  const {doc:d}=salesDraft(res,text);
  for(const [draft,customers] of [[d,[{name:d.customer},{name:d.customer}]],[{...d,docType:'領収書',amount:123},[]],[{...d,items:[]},[]]]) {
    const result=await saveValidatedDocument(draft,customers,[],()=>assert.fail(),{salesDraft:true});
    assert.ok(result.issues||result.validationError);
  }
  assert.equal(salesDraft({...res,doc:{...doc,docType:'納品書'}},text).doc.stockManaged,true);
});
