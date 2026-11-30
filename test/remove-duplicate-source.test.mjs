import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';

test('confirmed duplicate line cancels only its unshipped source without touching stock',async()=>{
 const pg=new PGlite();
 try {
  await pg.exec(await readFile(new URL('./fixtures/workflow-schema.sql',import.meta.url),'utf8'));
  await pg.exec('ALTER TABLE products ADD COLUMN archived_at timestamptz; ALTER TABLE documents ADD COLUMN inventory_mode text; CREATE TABLE inventory_lots(product_id uuid); CREATE TABLE inventory_reservations(document_id uuid); CREATE TABLE inventory_movements(document_id uuid)');
  await pg.exec(await readFile(new URL('../supabase/migrations/20261027220243_atomic_sales_workflows.sql',import.meta.url),'utf8'));
  await pg.exec("CREATE FUNCTION public.current_user_role() RETURNS text LANGUAGE sql AS $$ SELECT 'admin'::text $$");
  for(const name of ['20261130012723_invoice_shipping_fee.sql','20261130015454_append_missing_shipment.sql','20261130051637_remove_duplicate_invoice_source.sql']) {
   const sql=await readFile(new URL('../supabase/migrations/'+name,import.meta.url),'utf8');await pg.exec(sql.replace(/\r\n/g,'\n'));
  }
  const user=randomUUID(),product=randomUUID();
  await pg.query('INSERT INTO auth.users(id,email) VALUES($1,$2)',[user,'admin@example.invalid']);
  await pg.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[user]);
  await pg.query("INSERT INTO products(id,name,unit,stock) VALUES($1,'とらふくひれ','g',25)",[product]);
  const call=(action,payload,id=randomUUID())=>pg.query('SELECT public.sales_workflow($1,$2::jsonb,$3::uuid) result',[action,JSON.stringify(payload),id]).then(r=>r.rows[0].result);
  const line={productId:product,name:'とらふくひれ',unit:'g',qty:100,price:15,amount:1500,taxRate:8,taxIncluded:false,date:'2026-11-14'};
  const extra={...line,name:'別の商品',qty:1,unit:'個',price:1000,amount:1000};
  const mk=items=>call('create',{doc:{docType:'納品書',date:'2026-11-14',customer:'試験',items,stockManaged:false}}).then(x=>x.document);
  const duplicate=await mk([line]), keep=await mk([line,extra]);
  const invoice=(await call('invoice',{sourceIds:[duplicate.id,keep.id],doc:{date:'2026-11-30'}})).document;
  const items=invoice.items.filter(i=>i.sourceDocumentId!==duplicate.id);
  const payload={id:invoice.id,expectedUpdatedAt:invoice.updated_at,sourceId:duplicate.id,doc:{docType:'請求書',date:'2026-11-30',customer:'試験',items}};
  await pg.exec("CREATE OR REPLACE FUNCTION public.current_user_role() RETURNS text LANGUAGE sql AS $$ SELECT 'employee'::text $$");
  await assert.rejects(call('remove_duplicate_source',payload),/管理者/);
  await pg.exec("CREATE OR REPLACE FUNCTION public.current_user_role() RETURNS text LANGUAGE sql AS $$ SELECT 'admin'::text $$");
  await pg.query("INSERT INTO stock_logs(product_id,change,doc_id) VALUES($1,0,$2)",[product,duplicate.id]);
  await assert.rejects(call('remove_duplicate_source',payload),/在庫記録/);
  await pg.query('DELETE FROM stock_logs WHERE doc_id=$1',[duplicate.id]);
  await assert.rejects(call('remove_duplicate_source',{...payload,doc:{...payload.doc,items:[{...items[0],qty:101},items[1]]}}),/他の納品明細/);
  const request=randomUUID(),result=await call('remove_duplicate_source',payload,request);
  const retry=await call('remove_duplicate_source',payload,request);
  assert.equal(retry.document.id,result.document.id);
  assert.deepEqual(result.document.source_document_ids,[keep.id]);
  assert.equal(Number(result.document.amount),2700);
  const source=(await pg.query('SELECT voided_at,void_reason,converted_to_document_id FROM documents WHERE id=$1',[duplicate.id])).rows[0];
  assert.ok(source.voided_at);assert.match(source.void_reason,/重複/);assert.equal(source.converted_to_document_id,null);
  assert.equal(Number((await pg.query('SELECT stock FROM products WHERE id=$1',[product])).rows[0].stock),25);
  assert.equal(Number((await pg.query('SELECT count(*) n FROM stock_logs')).rows[0].n),0);
  assert.equal(Number((await pg.query('SELECT count(*) n FROM document_audit_log WHERE document_id=$1 AND event_type=$2',[duplicate.id,'UPDATE'])).rows[0].n)>0,true);
  await assert.rejects(call('remove_duplicate_source',payload));
 } finally {await pg.close();}
});
