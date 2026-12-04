import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { isBillable, mapDocument } from '../src/lib/workflow-client.js';

test('exclude a two-line cash sale while preserving its delivery and stock', async () => {
  const pg = new PGlite();
  try {
    await pg.exec(await readFile(new URL('./fixtures/workflow-schema.sql', import.meta.url), 'utf8'));
    await pg.exec(`
      ALTER TABLE products ADD COLUMN archived_at timestamptz;
      ALTER TABLE documents ADD COLUMN inventory_mode text;
      CREATE TABLE inventory_lots(product_id uuid);
      CREATE TABLE inventory_reservations(document_id uuid);
      CREATE TABLE inventory_movements(document_id uuid);
      CREATE TABLE payment_allocations(document_id uuid);
      CREATE FUNCTION public.current_user_role() RETURNS text LANGUAGE sql
        AS $$ SELECT current_setting('test.actor_role', true) $$;
    `);
    for (const name of [
      '20261027220243_atomic_sales_workflows.sql',
      '20261130012723_invoice_shipping_fee.sql',
      '20261130015454_append_missing_shipment.sql',
      '20261130052117_remove_duplicate_invoice_source.sql',
      '20261204055654_exclude_cash_paid_invoice_source.sql',
    ]) {
      const sql = await readFile(new URL('../supabase/migrations/' + name, import.meta.url), 'utf8');
      await pg.exec(sql.replace(/\r\n/g, '\n'));
    }
    const user = randomUUID();
    await pg.query('INSERT INTO auth.users(id,email) VALUES($1,$2)', [user, 'admin@example.invalid']);
    await pg.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]);
    const call = async (action, payload, requestId = randomUUID()) => (await pg.query(
      'SELECT public.sales_workflow($1,$2::jsonb,$3::uuid) result',
      [action, JSON.stringify(payload), requestId],
    )).rows[0].result.document;
    const line = (name, qty, price, taxIncluded = false) => ({
      name, qty, price, amount: qty * price, unit:'kg', taxRate:8, taxIncluded,
    });
    const create = (date, items) => call('create',{
      doc:{ docType:'納品書',date,customer:'検証用取引先',items,stockManaged:false },
    });
    const cash = await create('2026-11-06',[line('虎河豚アラ',10,1800,true),line('活サザエ',4,1300)]);
    const others = [
      await create('2026-11-18',[line('虎河豚アラ',10,1800),line('サザエ',4,1300),line('アワビ',1.2,5000)]),
      await create('2026-11-21',[line('虎河豚アラ',13,1800,true)]),
      await create('2026-11-25',[line('虎河豚アラ',10,1700),line('サザエ',4,1300)]),
      await create('2026-11-30',[line('虎河豚アラ',10,1800,true)]),
    ];
    const sourceIds = others.map(doc=>doc.id);
    const invoice = await call('invoice',{ sourceIds:[cash.id,...sourceIds],doc:{date:'2026-11-30'} });
    assert.equal(Number(invoice.amount),120528);
    const payload = { id:invoice.id, expectedUpdatedAt:invoice.updated_at, sourceId:cash.id,expectedAmount:96912 };
    await pg.exec("SET test.actor_role = 'employee'");
    await assert.rejects(call('exclude_cash_paid_source',payload),/管理者/);
    await pg.exec("SET test.actor_role = 'admin'");
    await assert.rejects(call('remove_duplicate_source',payload),/元の納品書/);
    await assert.rejects(call('exclude_cash_paid_source',{...payload,expectedUpdatedAt:'2026-01-01T00:00:00Z'}),/再読込/);
    await assert.rejects(call('exclude_cash_paid_source',{...payload,expectedAmount:1}),/請求金額/);
    await pg.query('INSERT INTO payment_allocations(document_id) VALUES($1)', [invoice.id]);
    await assert.rejects(call('exclude_cash_paid_source',payload),/入金消込済み/);
    await pg.query('DELETE FROM payment_allocations WHERE document_id=$1',[invoice.id]);
    const requestId = randomUUID();
    const updated = await call('exclude_cash_paid_source',payload,requestId);
    assert.deepEqual(await call('exclude_cash_paid_source',payload,requestId),updated);
    assert.equal(Number(updated.amount),96912);
    assert.equal(updated.tax_summary.total,96912);
    assert.deepEqual(updated.source_document_ids,sourceIds);
    assert.deepEqual(updated.items,invoice.items.filter(item=>item.sourceDocumentId!==cash.id));
    const delivery = (await pg.query('SELECT * FROM documents WHERE id=$1',[cash.id])).rows[0];
    assert.deepEqual(delivery.items,cash.items);
    assert.equal(Number(delivery.amount),23616);
    assert.ok(delivery.cash_paid_recorded_at);
    assert.equal(delivery.voided_at,null);
    assert.equal(delivery.converted_to_document_id,null);
    assert.equal(isBillable(mapDocument(delivery)),false);
    await assert.rejects(call('invoice',{sourceIds:[cash.id],doc:{date:'2026-11-30'}}),/未請求/);
    assert.equal(Number((await pg.query('SELECT count(*) AS n FROM stock_logs')).rows[0].n),0);
    const audit = await pg.query("SELECT count(*) AS n FROM document_audit_log WHERE document_id=$1 AND event_type='UPDATE'",[cash.id]);
    assert.ok(Number(audit.rows[0].n)>0);
  } finally {
    await pg.close();
  }
});
