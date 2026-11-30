import test from 'node:test';
import assert from 'node:assert/strict';
import {removedInvoiceSources} from '../src/lib/removed-invoice-source.js';

test('detects only source deliveries with removed invoice lines',()=>{
  const a={sourceDocumentId:'a'},b={sourceDocumentId:'b'},fee={name:'送料'};
  assert.deepEqual(removedInvoiceSources([a,b,fee],[a,{...fee,qty:3}]),['b']);
  assert.deepEqual(removedInvoiceSources([a,a,b],[a,b]),['a']);
  assert.deepEqual(removedInvoiceSources([a,b],[b,a,fee]),[]);
});
