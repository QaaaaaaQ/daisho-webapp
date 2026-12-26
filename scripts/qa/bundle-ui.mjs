import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,'../..');
await build({entryPoints:[resolve(root,'src/main.jsx')],bundle:true,jsx:'automatic',format:'iife',platform:'browser',outfile:resolve(root,'tmp/qa/ui-test.js'),define:{'import.meta.env':JSON.stringify({VITE_PAYMENT_RECONCILIATION:process.env.QA_PAYMENTS==='1'?'true':'false'}),__APP_VERSION__:'"test"',__GIT_COMMIT__:'"offline-fixture"',__BUILD_TIME__:'"test"','process.env.NODE_ENV':'"production"'},plugins:[{name:'offline-fixture',setup(b){
  if(process.env.QA_MOCK_PDF) b.onResolve({filter:/\/lib\/pdf$/},()=>({path:resolve(here,'mock-pdf.js')}));
  b.onResolve({filter:/\/supabase(?:\.js)?$/},()=>({path:resolve(here,'mock-supabase.js')}));}}]});
