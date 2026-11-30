import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {unrecordedShipmentIndexes} from '../src/lib/unrecorded-shipment.js';

test('editing freight alone is not a missing shipment',()=>{
  const old=[{name:'魚',sourceDocumentId:'a'},{name:'送料',qty:16}];
  assert.deepEqual(unrecordedShipmentIndexes(old,[old[0],{name:'送料',qty:17}]),[]);
  assert.deepEqual(unrecordedShipmentIndexes(old,[old[0],{name:'送料',qty:17},{name:'魚',date:'2026-11-18',qty:10}]),[2]);
});

test('one administrator correction creates a linked delivery and deducts stock once',async()=>{
  const pg=new PGlite();
  try {
    await pg.exec(await readFile(new URL('./fixtures/workflow-schema.sql',import.meta.url),'utf8'));
    await pg.exec('ALTER TABLE products ADD COLUMN archived_at timestamptz; ALTER TABLE documents ADD COLUMN inventory_mode text; CREATE TABLE inventory_lots(product_id uuid)');
    await pg.exec(await readFile(new URL('../supabase/migrations/20261027220243_atomic_sales_workflows.sql',import.meta.url),'utf8'));
    await pg.exec("CREATE FUNCTION public.current_user_role() RETURNS text LANGUAGE sql AS $$ SELECT 'admin'::text $$");
    for(const path of ['20261130012723_invoice_shipping_fee.sql','20261130014828_append_missing_shipment.sql']) {
      const sql=await readFile(new URL('../supabase/migrations/'+path,import.meta.url),'utf8');
      await pg.exec(sql.replace(/\r\n/g,'\n'));
    }
    const user=randomUUID(), product=randomUUID(), fee=randomUUID();
    await pg.query('INSERT INTO auth.users(id,email) VALUES($1,$2)',[user,'admin@example.invalid']);
    await pg.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[user]);
    await pg.query("INSERT INTO products(id,name,unit,stock) VALUES($1,'活サザエ','kg',11),($2,'送料','件',0)",[product,fee]);
    const call=(action,payload,request=randomUUID())=>pg.query('SELECT public.sales_workflow($1,$2::jsonb,$3::uuid) result',[action,JSON.stringify(payload),request]).then(r=>r.rows[0].result);
    const line={productId:product,name:'活サザエ',unit:'kg',qty:10,price:1400,amount:14000,taxRate:8,date:'2026-11-16'};
    const delivery=(await call('create',{doc:{docType:'納品書',date:'2026-11-16',customer:'試験取引先',items:[line]}})).document;
    const invoice=(await call('invoice',{sourceIds:[delivery.id],doc:{date:'2026-11-30'}})).document;
    const newLine={...line,date:'2026-11-18',caseCount:1};
    const shipping={productId:fee,name:'送料',unit:'件',qty:17,price:990,amount:16830,taxRate:10};
    const payload={id:invoice.id,expectedUpdatedAt:invoice.updated_at,doc:{docType:'請求書',date:'2026-11-30',customer:'試験取引先',items:[...invoice.items,shipping,newLine]},addedIndex:2,expectedStock:1,allowNegative:true};
    const req=randomUUID();
    await assert.rejects(call('append_missing_shipment',{...payload,allowNegative:false}),/在庫不足/);
    await assert.rejects(call('append_missing_shipment',{...payload,expectedStock:2}),/在庫が変更/);
    const changedSource={...payload,doc:{...payload.doc,items:[{...invoice.items[0],qty:5,amount:7000},shipping,newLine]}};
    await assert.rejects(call('append_missing_shipment',changedSource),/元の納品明細/);
    const badFee={...payload,doc:{...payload.doc,items:[invoice.items[0],{...shipping,amount:1},newLine]}};
    await assert.rejects(call('append_missing_shipment',badFee),/金額/);
    assert.equal(Number((await pg.query('SELECT stock FROM products WHERE id=$1',[product])).rows[0].stock),1);
    assert.equal(Number((await pg.query("SELECT count(*) n FROM documents WHERE doc_type='納品書'")).rows[0].n),1);
    await pg.exec("CREATE OR REPLACE FUNCTION public.current_user_role() RETURNS text LANGUAGE sql AS $$ SELECT 'employee'::text $$");
    await assert.rejects(call('append_missing_shipment',payload),/管理者/);
    await pg.exec("CREATE OR REPLACE FUNCTION public.current_user_role() RETURNS text LANGUAGE sql AS $$ SELECT 'admin'::text $$");
    const saved=await call('append_missing_shipment',payload,req);
    const retry=await call('append_missing_shipment',payload,req);
    assert.equal(saved.document.id,retry.document.id);
    assert.equal(saved.document.source_document_ids.length,2);
    assert.equal(saved.document.items.length,3);
    assert.equal(saved.document.items[2].sourceDocumentId,saved.document.source_document_ids[1]);
    assert.equal(Number((await pg.query('SELECT stock FROM products WHERE id=$1',[product])).rows[0].stock),-9);
    assert.equal(Number((await pg.query('SELECT count(*) n FROM stock_logs')).rows[0].n),2);
    assert.equal(Number((await pg.query("SELECT count(*) n FROM documents WHERE doc_type='納品書'")).rows[0].n),2);
    await assert.rejects(call('append_missing_shipment',payload),/別の操作/);
    const duplicate={...payload,expectedUpdatedAt:saved.document.updated_at,doc:{...payload.doc,items:[...saved.document.items,newLine]},addedIndex:3,expectedStock:-9};
    await assert.rejects(call('append_missing_shipment',duplicate),/同じ取引先/);
    assert.equal(Number((await pg.query('SELECT stock FROM products WHERE id=$1',[product])).rows[0].stock),-9);
  } finally { await pg.close(); }
});
