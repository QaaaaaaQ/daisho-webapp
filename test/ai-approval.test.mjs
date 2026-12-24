import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
import {runInNewContext} from 'node:vm';

test('AI checks approval before sending any input to the model',async()=>{
  const source=await readFile(new URL('../supabase/functions/ai/index.ts',import.meta.url),'utf8');
  const {code}=await transform(source.replace(/^import .*serve.*$/m,''),{loader:'ts'});
  let handler,role,calls=0;
  runInNewContext(code,{
    serve:fn=>{handler=fn;},Response,
    Deno:{env:{get:()=> 'fixture'}},
    fetch:async(url,init)=>{
      if(url.endsWith('/rpc/current_user_role')){
        assert.equal(init.headers.Authorization,'Bearer fixture');
        return Response.json(role);
      }
      calls++;
      return Response.json({candidates:[]});
    }
  });
  const request=()=>handler(new Request('https://test.invalid',{method:'POST',headers:{Authorization:'Bearer fixture'},body:'{"messages":[],"type":"chat"}'}));
  for(role of ['pending','blocked',null])assert.equal((await request()).status,403);
  assert.equal(calls,0);
  for(role of ['employee','admin'])assert.equal((await request()).status,200);
  assert.equal(calls,2);
});
