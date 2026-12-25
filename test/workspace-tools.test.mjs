import test from 'node:test';
import assert from 'node:assert/strict';
import {dateRange} from '../src/lib/date-ranges.js';
import {normalizeLayout,moveColumn,displayColumns,sortDisplay} from '../src/lib/table-layout.js';

const columns=[['code','コード'],['name','商品名'],['stock','在庫']];
test('layout contains only known columns and widths, restores missing columns and never hides names',()=>{
  const saved={order:['stock','bogus','stock'],widths:{name:216,stock:-1},hidden:['name','old','code'],private:'ignore'};
  const layout=normalizeLayout(columns,saved);
  assert.deepEqual(layout,{order:['stock','code','name'],hidden:['code'],widths:{name:216},pinned:false});
  assert.deepEqual(displayColumns(layout),['stock','name']);
  assert.deepEqual(displayColumns({...layout,pinned:true}),['name','stock']);
  assert.deepEqual(normalizeLayout(columns,{order:true,hidden:'name'}),normalizeLayout(columns));
});
test('column moves are bounded and leave saved order intact until apply',()=>{
  const original=['name','code','stock'];
  assert.deepEqual(moveColumn(original,'stock',0),['stock','name','code']);
  assert.deepEqual(moveColumn(original,'name',2),['code','stock','name']);
  assert.deepEqual(moveColumn(original,'name',-1),original);
  assert.deepEqual(moveColumn(original,'unknown',1),original);
  assert.deepEqual(original,['name','code','stock']);
});
test('history sorting is stable, numeric, keeps unknowns last and leaves source order intact',()=>{
  const rows=[null,100,0,5,100].map((total,id)=>({id,total}));
  const sorted=direction=>sortDisplay(rows,{key:'total',direction},d=>d.total).map(d=>d.id);
  assert.deepEqual(sorted(1),[2,3,1,4,0]);
  assert.deepEqual(sorted(-1),[1,4,3,2,0]);
  assert.deepEqual(rows.map(d=>d.id),[0,1,2,3,4]);
  assert.equal(sortDisplay(rows,{key:''}),rows);
});
test('shortcuts use local days across year boundaries and leap years',()=>{
  const newYear=new Date(2027,0,1,0,1);
  assert.deepEqual(dateRange('today',newYear),{from:'2027-01-01',to:'2027-01-01'});
  assert.deepEqual(dateRange('yesterday',newYear),{from:'2026-12-31',to:'2026-12-31'});
  assert.deepEqual(dateRange('previous',newYear),{from:'2026-12-01',to:'2026-12-31'});
  assert.deepEqual(dateRange('current',new Date(2028,1,29)),{from:'2028-02-01',to:'2028-02-29'});
  assert.equal(dateRange('previous',new Date(2027,2,31)).to,'2027-02-28');
});
