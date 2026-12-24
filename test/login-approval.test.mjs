import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';

test('Google users require owner approval for data and privileged operations, including existing sessions',async()=>{
 const pg=new PGlite();
 try {
  const install=async path=>pg.exec((await readFile(new URL(path,import.meta.url),'utf8')).replace(/\r\n/g,'\n'));
  await install('./fixtures/workflow-schema.sql');
  for(const file of ['20261027220243_atomic_sales_workflows','20261101000000_operations_modules','20261101083428_fix_user_list_email_type'])
    await install('../supabase/migrations/'+file+'.sql');
  await pg.exec(`
    ALTER TABLE auth.users ADD COLUMN email_confirmed_at timestamptz DEFAULT now();
    CREATE TABLE auth.identities(user_id uuid,provider text);
    CREATE OR REPLACE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
      SELECT EXISTS(SELECT 1 FROM auth.users WHERE id=auth.uid() AND email='owner@example.invalid')
    $$;
    ALTER TABLE public.company_settings ENABLE ROW LEVEL SECURITY;
    CREATE POLICY company_read ON public.company_settings FOR SELECT TO authenticated USING(true);
    GRANT SELECT ON public.company_settings TO authenticated;
    INSERT INTO company_settings(name) VALUES('Fixture');
    GRANT USAGE ON SCHEMA auth TO authenticated;
  `);
  const owner=randomUUID(),staff=randomUUID(),other=randomUUID();
  for(const [id,name] of [[owner,'owner'],[staff,'staff'],[other,'other']]){
    await pg.query('INSERT INTO auth.users(id,email) VALUES($1,$2)',[id,name+'@example.invalid']);
    await pg.query("INSERT INTO auth.identities VALUES($1,'google')",[id]);
  }
  await install('../supabase/migrations/20261224012212_google_login_approval.sql');
  const login=id=>pg.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[id]);
  const role=async()=>(await pg.query('SELECT public.current_user_role() role')).rows[0].role;
  const read=async()=>(await pg.query('SELECT * FROM company_settings')).rows.length;
  const grant=(id,value)=>pg.query("SELECT public.set_user_role($1,$2)",[id,value]);
  const users=async()=>(await pg.query("SELECT * FROM public.list_app_users()")).rows;
  const sale=()=>pg.query("SELECT public.sales_workflow('create','{}',$1)",[randomUUID()]);
  await pg.exec('SET ROLE authenticated');
  await login(staff);
  assert.equal(await role(),'pending');assert.equal(await read(),0);
  await assert.rejects(sale(),/ログイン承認/);
  await assert.rejects(users(),/管理者/);
  await assert.rejects(grant(staff,'admin'),/オーナー/);
  await login(owner);
  assert.equal(await role(),'admin');assert.equal(await read(),1);
  assert.equal((await users()).filter(u=>u.role==='pending').length,2);
  await assert.rejects(grant(owner,'blocked'));
  await grant(staff,'employee');
  await login(staff);assert.equal(await role(),'employee');assert.equal(await read(),1);
  await assert.rejects(grant(other,'employee'),/オーナー/);
  await login(owner);await grant(staff,'admin');
  await login(staff);await assert.rejects(grant(other,'employee'),/オーナー/);
  await login(owner);await grant(staff,'blocked');
  await login(staff);assert.equal(await role(),'blocked');assert.equal(await read(),0);
  await assert.rejects(sale(),/ログイン承認/);
 } finally {await pg.close();}
});
