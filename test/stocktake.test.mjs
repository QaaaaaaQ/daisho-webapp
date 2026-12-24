import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {countSheet,countRow,retainCounts} from '../src/lib/stocktake.js';

const a={id:'00000000-0000-4000-8000-000000000001',name:'商品A',unit:'kg',stock:-9};
const b={...a,id:'00000000-0000-4000-8000-000000000002',name:'商品B',stock:12.5};
test('negative first; distinguish zero and empty, preserve unaffected counts',()=>{
 const items=[b,a,{...b,name:'送料'},{...a,archivedAt:'2026-01-01'}];
 const [first,last]=countSheet(items,{[a.id]:'０'});
 assert.equal(first.delta,9);assert.equal(last.delta,null);
 assert.equal(countRow(b,'10.25').delta,-2.25);
 for(const bad of ['-1','1e2','0.0000001','NaN','1000000001'])assert.equal(countRow(b,bad).invalid,true);
 assert.deepEqual(retainCounts([a,b],[a,{...b,stock:11}],{[a.id]:'0',[b.id]:'9'},new Set()),{[a.id]:'0'});
});

test('month-end stocktake: atomic, admin-only, logged, retry-safe and conflict-safe',async()=>{
 const pg=new PGlite();
 try {
   for(const path of ['./fixtures/workflow-schema.sql',...['20261027220243_atomic_sales_workflows','20261101000000_operations_modules','20261103040601_admin_product_deactivation','20261224003504_month_end_stocktake'].map(f=>'../supabase/migrations/'+f+'.sql')])
     await pg.exec((await readFile(new URL(path,import.meta.url),'utf8')).replace(/\r\n/g,'\n'));
   const actor=randomUUID(),month='2026-12';
   await pg.query("INSERT INTO auth.users VALUES($1,'test@example.invalid')",[actor]);
   await pg.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[actor]);
   for(const p of [a,b]) await pg.query("INSERT INTO products(id,name,unit,stock) VALUES($1,$2,$3,$4)",[p.id,p.name,p.unit,p.stock]);
   const call=async(rows,id=randomUUID(),action='stocktake')=>(await pg.query('SELECT public.month_end_stocktake($1,$2::jsonb,$3) AS data',[action,JSON.stringify({month,rows}),id])).rows[0].data;
   const rows=[countRow(a,'0'),countRow(b,'11.25')];
   await assert.rejects(call(rows),/管理者/);
   await assert.rejects(call([],null,'history'),/管理者/);
   await pg.query("INSERT INTO app_private.user_roles(user_id,role) VALUES($1,'admin')",[actor]);
   for(const bad of [{book:10},{unit:'箱'},{actual:-1},{actual:null},{actual:1.00000001},{id:a.id}])
     await assert.rejects(call([rows[0],{...rows[1],...bad}]));
   const balances=async()=>(await pg.query('SELECT stock FROM products ORDER BY id')).rows.map(r=>Number(r.stock));
   assert.deepEqual(await balances(),[-9,12.5]);
   const key=randomUUID(),result=await call(rows,key);
   assert.deepEqual(await call(rows,key),result);
   assert.deepEqual(await balances(),[0,11.25]);
   await assert.rejects(call(rows),/再読込/);
   const logs=(await pg.query('SELECT * FROM stock_logs ORDER BY product_id')).rows;
   assert.deepEqual(logs.map(r=>Number(r.change)),[9,-1.25]);
   assert.equal(logs[0].created_by,actor);
   const history=await call([],null,'history');
   assert.equal(history.length,1);
   assert.equal(history[0].changes[0].book,-9);
   assert.equal(history[0].changes[0].actual,0);
   assert.equal(history[0].actor,'test@example.invalid');
 } finally {await pg.close();}
});
