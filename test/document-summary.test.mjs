import test from 'node:test';
import assert from 'node:assert/strict';
import {quantitySummary,combineInvoiceSubjects,displayInvoiceSubject} from '../src/lib/document-summary.js';
import {buildInvoiceHTML} from '../src/lib/pdf.js';

test('invoice totals distinguish cases, weight, and shipping quantities',()=>{
  const items=[{name:'サザエ',caseCount:1,qty:10,unit:'kg'}, {name:'サザエ',caseCount:2,qty:20,unit:'kg'}, {name:'送料',qty:3,unit:'件'}];
  assert.equal(quantitySummary(items),'ケース 3 / 数量 30 kg / 数量 3 件');
  assert.equal(quantitySummary([{name:'x',qty:0.1,unit:'kg'},{name:'x',qty:0.2,unit:'キロ'}]),'数量 0.3 kg');
  assert.equal(quantitySummary([{name:'x',qty:1}]),'数量 1 単位未設定');
  const html=buildInvoiceHTML({docType:'請求書',items,subject:'サザエ・サザエ',sourceIds:['a']},{});
  assert.match(html,/明細合計：ケース 3 \/ 数量 30 kg \/ 数量 3 件/);
  assert.doesNotMatch(html,/サザエ・サザエ/);
});

test('combined invoice subjects preserve distinct or manually entered text',()=>{
  assert.equal(combineInvoiceSubjects(['サザエ','サザエ','アワビ','']), 'サザエ・アワビ');
  assert.equal(displayInvoiceSubject({docType:'請求書',sourceIds:['a'],subject:'サザエ・サザエ'}),'サザエ');
  assert.equal(displayInvoiceSubject({docType:'請求書',sourceIds:['a'],subject:'サザエ・アワビ・サザエ'}),'サザエ・アワビ・サザエ');
  assert.equal(displayInvoiceSubject({docType:'請求書',sourceIds:[],subject:'サザエ・サザエ'}),'サザエ・サザエ');
});
