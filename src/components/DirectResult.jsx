import {useRef,useState} from 'react';
import {db,isEmployeePreview} from '../lib/supabase.js';
import {generateAndDownloadPDF} from '../lib/pdf';
import {WorkspaceButton,WorkspaceNotice} from '../design-system/components.jsx';
import {Modal} from './FormControls.jsx';

// The document transaction has finished. Neither recovery path can submit a document.
export function useDirectResult({co,setProducts,setCustomers,onDone}) {
  const [result,setResult]=useState(null);
  const lock=useRef(false);

  async function run(state,retry) {
    if(lock.current || isEmployeePreview())return;
    lock.current=true;
    const {doc}=state;
    const next={...state,busy:''};
    try {
      if(retry==='refresh'||(!retry && state.refresh)) {
        setResult({...next,busy:'最新の在庫・マスターを確認中…'});
        try {
          const [products,customers]=await Promise.all([db.getProducts(),db.getCustomers()]);
          setProducts(products);setCustomers(customers);
          next.refresh=null;
        } catch(e) { next.refresh=e.message||'読込失敗'; }
      }
      if(retry==='pdf'||(!retry && state.pdf)) {
        setResult({...next,busy:'PDFを作成中…'});
        try {
          const current=retry?(await db.getDocuments()).find(row=>row.id===doc.id):doc;
          if(!current||current.voidedAt||current.updatedAt!==doc.updatedAt)
            throw new Error('書類の状態が変わりました。発行履歴で最新の書類を確認してください。');
          await generateAndDownloadPDF(current,co);
          next.pdf=null;
        } catch(e) { next.pdf=e.message||'PDF作成失敗'; }
      }
      if(next.pdf||next.refresh)setResult(next);
      else onDone(next.notice);
    } finally {lock.current=false;}
  }

  function finish(doc,print) {
    const {newCustomer,newProducts=[],stockLogs=[]}=doc._effects||{};
    const messages=[];
    if(newCustomer)messages.push('顧客「'+newCustomer+'」を自動登録しました。');
    if(newProducts.length)messages.push('登録商品：'+newProducts.join('・'));
    if(stockLogs.length)messages.push('出庫記録：'+stockLogs.map(l=>l.name+' × '+l.qty).join('、'));
    const notice=doc._duplicate
      ? {tone:'warning',text:doc.docNo+' は作成済みです。重複登録を防止しました。'}
      : {tone:'success',text:[doc.docType+' '+doc.docNo+' を保存しました。',...messages].join('\n')};
    return run({doc,notice,refresh:!doc._duplicate&&messages.length>0,pdf:print});
  }
  function close() {
    if(!lock.current)onDone({tone:'warning',text:result.doc.docNo+' は保存済みです。'+
      (result.refresh?'在庫とマスターを再読込してください。':'')+(result.pdf?'発行履歴からPDFを再出力してください。':'')});
  }
  const panel=result&&<Modal title={result.doc.docType+' '+result.doc.docNo+'（保存済み）'} onClose={close}>
    <WorkspaceNotice tone={result.notice.tone}>{result.notice.text}</WorkspaceNotice>
    {result.busy?<WorkspaceNotice>{result.busy}</WorkspaceNotice>:<>
      {['refresh','pdf'].map(key=>result[key]&&<WorkspaceNotice key={key} tone="warning">
        <div>{key==='pdf'?'PDFを作成できませんでした。':'在庫・マスターの再読込に失敗しました。'}
          <details><summary>詳細</summary>{result[key]}</details></div>
        <WorkspaceButton onClick={()=>run(result,key)}>{key==='pdf'?'PDFのみ再生成':'マスターを再読込'}</WorkspaceButton>
      </WorkspaceNotice>)}
      <WorkspaceButton onClick={close}>閉じる</WorkspaceButton>
    </>}
  </Modal>;
  return {panel,finish};
}
