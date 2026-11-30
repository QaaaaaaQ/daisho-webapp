import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';

test('shipping charges can be edited on combined invoices without changing source shipments',async()=>{
  const pg=new PGlite();
  try {
    await pg.exec(await readFile(new URL('./fixtures/workflow-schema.sql',import.meta.url),'utf8'));
    await pg.exec('ALTER TABLE products ADD COLUMN archived_at timestamptz');
    await pg.exec(await readFile(new URL('../supabase/migrations/20261027220243_atomic_sales_workflows.sql',import.meta.url),'utf8'));
    const sql=await readFile(new URL('../supabase/migrations/20261130012723_invoice_shipping_fee.sql',import.meta.url),'utf8');
    await pg.exec(sql.replace(/\r\n/g,'\n'));
    const user=randomUUID(), product=randomUUID(),fee=randomUUID();
    await pg.query('INSERT INTO auth.users(id,email) VALUES($1,$2)',[user,'test@example.invalid']);
    await pg.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[user]);
    await pg.query("INSERT INTO products(id,name,unit,stock) VALUES($1,'魚','kg',100),($2,'送料','件',0)",[product,fee]);
    const call=(a,p)=>pg.query('SELECT public.sales_workflow($1,$2::jsonb,$3::uuid) result',[a,JSON.stringify(p),randomUUID()]).then(r=>r.rows[0].result.document);
    const item={productId:product,name:'魚',unit:'kg',qty:2,price:100,amount:200,taxRate:8};
    const delivery=await call('create',{doc:{docType:'納品書',date:'2026-11-30',customer:'顧客',items:[item]}});
    let invoice=await call('invoice',{sourceIds:[delivery.id],doc:{date:'2026-11-30'}});
    const original=invoice.items[0];
    const shipping={productId:fee,name:'送料',unit:'件',qty:16,price:990,amount:15840,taxRate:10};
    const update=items=>call('update',{id:invoice.id,expectedUpdatedAt:invoice.updated_at,doc:{docType:'請求書',date:'2026-11-30',customer:'顧客',items}});
    invoice=await update([original,shipping]);
    assert.equal(invoice.items.length,2); assert.equal(invoice.items[1].amount,15840);
    assert.equal(Number((await pg.query('SELECT stock FROM products WHERE id=$1',[product])).rows[0].stock),98);
    assert.equal(Number((await pg.query('SELECT stock FROM products WHERE id=$1',[fee])).rows[0].stock),0);
    assert.equal(Number((await pg.query('SELECT count(*) n FROM stock_logs')).rows[0].n),1);
    await assert.rejects(update([{...original,qty:3,amount:300},shipping]),/原始記録/);
    await assert.rejects(update([original,{...shipping,productId:product}]),/原始記録/);
    await assert.rejects(update([original,{...shipping,sourceDocumentId:delivery.id}]),/原始記録/);
    invoice=await update([original,{...shipping,qty:10,amount:9900}]);
    invoice=await update([original]);
    assert.equal(invoice.items.length,1);
    assert.deepEqual((await pg.query('SELECT items FROM documents WHERE id=$1',[delivery.id])).rows[0].items,delivery.items);
  } finally { await pg.close(); }
});
