import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { directSale } from '../src/lib/domain.js';

const line={name:'テスト商品',unit:'kg',qty:10,price:100,amount:1000,taxRate:8,taxIncluded:true};
const fee={name:'送料',unit:'件',qty:1,price:990,amount:990,taxRate:10,taxIncluded:false};
const draft=(docType,items=[line])=>({docType,date:'2026-12-20',customer:'テスト',items,inventoryMode:'reserve',stockManaged:false});
test('fresh sales discard stale inventory choices',()=>{
  for(const type of ['納品書','領収書','請求書']) {
    const d=directSale(draft(type));
    assert.equal(d.stockManaged,true);
    assert.equal(d.inventoryMode,'ship');
  }
  assert.equal(directSale(draft('見積書')).stockManaged,false);
  assert.equal(directSale(draft('請求書',[fee])).stockManaged,false);
});

test('sales can cross zero once, conversion and reprint never ship twice',async()=>{
 const pg=new PGlite();
 try {
  const install=async path=>pg.exec((await readFile(new URL(path,import.meta.url),'utf8')).replace(/\r\n/g,'\n'));
  await install('./fixtures/workflow-schema.sql');
  for(const script of [
    '20261027220243_atomic_sales_workflows',
    '20261101000000_operations_modules',
    '20261101080517_sync_reserved_document_changes',
    '20261103040601_admin_product_deactivation',
    '20261106024325_automatic_pending_products',
    '20261130012723_invoice_shipping_fee',
    '20261130015454_append_missing_shipment',
    '20261130052117_remove_duplicate_invoice_source',
    '20261204055654_exclude_cash_paid_invoice_source',
    '20261224000100_automatic_sales_shipment'
  ]) await install('../supabase/migrations/'+script+'.sql');
  const user=randomUUID(),id=randomUUID();
  await pg.query('INSERT INTO auth.users VALUES($1,$2)',[user,'staff@example.invalid']);
  await pg.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[user]);
  await pg.query("INSERT INTO products(id,name,unit,stock) VALUES($1,$2,'kg',1)",[id,line.name]);
  const stock=async()=>Number((await pg.query('SELECT stock FROM products WHERE id=$1',[id])).rows[0].stock);
  const call=async(action,payload,key=randomUUID())=>(await pg.query(
    'SELECT public.sales_workflow($1,$2::jsonb,$3::uuid) result',[action,JSON.stringify(payload),key])).rows[0].result.document;
  const deliveries=[];
  let expected=1;
  for(const type of ['納品書','請求書','領収書','納品書','納品書']){
    const key=randomUUID(),payload={doc:draft(type,[line,fee])};
    const saved=await call('create',payload,key);
    assert.equal(saved.stock_managed,true);
    assert.equal(saved.inventory_mode,'ship');
    assert.equal((await call('create',payload,key)).id,saved.id);
    assert.equal(await stock(),expected-=10);
    if(type==='納品書') deliveries.push(saved.id);
    if(type==='領収書'){
      const doc=draft(type,[{...line,qty:12,amount:1200},fee]);
      await call('update',{id:saved.id,expectedUpdatedAt:saved.updated_at,doc});
      assert.equal(await stock(),expected-=2);
    }
  }
  for(const sourceIds of [deliveries.slice(0,1),deliveries.slice(1)]){
    const invoice=await call('invoice',{sourceIds,doc:{date:'2026-12-31'}});
    assert.equal(invoice.stock_managed,false);
    assert.equal(await stock(),expected);
  }
  await call('create',{doc:draft('見積書')});
  assert.equal(await stock(),expected);
  assert.equal((await pg.query('SELECT * FROM stock_logs')).rows.length,6);
  assert.equal((await pg.query('SELECT * FROM products')).rows.length,1);
  const fresh=await call('create',{doc:draft('請求書',[{...line,name:'テスト新商品'}])});
  const product=(await pg.query('SELECT * FROM products WHERE id=$1',[fresh.items[0].productId])).rows[0];
  assert.equal(product.pending_review,true);
  assert.equal(Number(product.stock),-10);
 } finally {await pg.close();}
});
