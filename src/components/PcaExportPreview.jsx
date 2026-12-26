import { useMemo,useState,useEffect,useRef } from 'react';
import { preparePcaInvoices } from '../lib/pca-sales.js';
import { pcaReceiptsToCSV } from '../lib/pca-receipts.js';
import { WorkspaceButton } from '../design-system/components.jsx';
import { localDate } from '../lib/domain.js';

import {csvDigest,readBatches,recordBatch,previousBatch} from '../lib/pca-history.js';

const time=value=>new Date(value).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'});
const yen = amount => '¥' + amount.toLocaleString('ja-JP');

function prepared(fn) {
  try { return fn(); }
  catch (error) { return {error:error.message || String(error)}; }
}

function ExportRow({label, result, download, busy}) {
  const {summary, csv, error, skippedDocuments = [], amountMismatchDocuments = []} = result;
  const skipped = skippedDocuments.length + amountMismatchDocuments.length;
  return <section className="pca-preview-row" aria-label={label+'の出力プレビュー'}>
    <div>
      <strong>{label}</strong>
      {error ? <div className="history-warning">{error}</div> : <>
        <span>　{summary.documentCount}件 ／ {summary.lineCount}行</span>
        {csv && <div className="pca-figures">
          <span>税抜 {yen(summary.net)}</span><span>消費税 8% {yen(summary.tax8)}</span>
          <span>消費税 10% {yen(summary.tax10)}</span><b>税込 {yen(summary.gross)}</b>
        </div>}
        {skipped > 0 && <details className="history-warning">
          <summary>未出力 {skipped}件（明細なし {skippedDocuments.length}件・金額不一致 {amountMismatchDocuments.length}件）</summary>
          {skippedDocuments.map((doc,i)=><div key={i}>{doc.docNo} {doc.customer}　明細未登録</div>)}
          {amountMismatchDocuments.map((doc,i)=><div key={i}>{doc.docNo} {doc.customer}　領収金額 {yen(doc.receiptAmount)} ／ 明細合計 {yen(doc.detailTotal)}</div>)}
        </details>}
      </>}
    </div>
    <WorkspaceButton disabled={!csv||busy} onClick={()=>download(label,result,skipped)}>{label}PCA（45列）</WorkspaceButton>
  </section>;
}

function loadLog(userId) {
  try{return {records:readBatches(userId)};}
  catch{return {records:[],error:true};}
}

function BatchLog({log}) {
  return <details className="pca-log">
    <summary>出力履歴（このブラウザー・自分のみ） {log.records.length}件</summary>
    <p>ダウンロードを開始した記録です。PCAへの取込状況は別途確認してください。</p>
    {log.records.map(b=><div key={b.id}>
      <span>{time(b.time)}　{b.kind}　{b.from}{b.to!==b.from?' ～ '+b.to:''}</span>
      <strong>{b.documentCount}件 / {b.lineCount}行　税込 {yen(b.gross)}</strong>
      <small>バッチ {b.id.slice(0,8)}{b.skipped?'　未出力 '+b.skipped+'件':''}</small>
    </div>)}
  </details>;
}

export function PcaExportPreview({userId,history, customers, products, from, to, announce}) {
  const [log,setLog]=useState(()=>loadLog(userId));
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const [logFailure,setLogFailure]=useState(false);
  useEffect(()=>{
    const sync=()=>setLog(loadLog(userId));
    window.addEventListener('storage',sync);
    return ()=>window.removeEventListener('storage',sync);
  },[userId]);
  const results = useMemo(()=>{
    if (!from || !to || from > to) return null;
    return [
      prepared(()=>preparePcaInvoices(history,customers,products,from,to)),
      prepared(()=>pcaReceiptsToCSV(history,products,from,to)),
    ];
  },[history,customers,products,from,to]);
  const active=useRef(null);
  useEffect(()=>{
    active.current=results;
    return ()=>{active.current=null;};
  },[results]);
  async function download(label, {csv,summary}, skipped) {
    if(!csv||lock.current)return;
    lock.current=true;setBusy(true);
    try {
      const digest=await csvDigest(csv);
      if(active.current!==results)return;
      const latest=loadLog(userId);
      const prior=previousBatch(latest.records,{kind:label,from,to,digest});
      if(latest.error||logFailure){
        if(!window.confirm('出力履歴を確認できません。PCAへの重複取込に注意してください。出力しますか？'))return;
      }else if(prior){
        const b=prior.batch;
        if(!window.confirm(prior.reason+'\n'+label+' '+b.from+' ～ '+b.to+'　'+time(b.time)+'　'+yen(b.gross)
          +'\nPCAへの重複取込にご注意ください。再出力しますか？'))return;
      }
      const batch={...summary,id:crypto.randomUUID(),kind:label,from,to,digest,skipped,time:new Date().toISOString()};
      const url = URL.createObjectURL(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}));
      const link = document.createElement('a');
      link.href = url;
      link.download = `PCA仕訳_${label}_${from}-${to}_${localDate()}.csv`;
      document.body.appendChild(link);
      try { link.click(); }
      finally { link.remove(); setTimeout(()=>URL.revokeObjectURL(url),1000); }
      try {
        recordBatch(userId,batch);
        setLog(loadLog(userId));
      } catch {
        setLogFailure(true);
        announce('CSV出力を開始しましたが、履歴を保存できませんでした。重複取込にご注意ください。','warning');
        return;
      }
      announce(`${label}のCSV出力を開始しました（${summary.lineCount}行）。` +
        (skipped ? `未出力 ${skipped}件。出力欄で内訳を確認してください。` : ''),skipped?'warning':'success');
    } catch(error) { announce('CSVを出力できませんでした。'+error.message); }
    finally {lock.current=false;setBusy(false);}
  }
  if (!results) return <div role="alert" className="history-warning">開始月と終了月を正しく指定してください。</div>;
  return <div className="pca-preview">
    {(log.error||logFailure)&&<div className="history-warning" role="alert">出力履歴を保存または確認できません。重複取込にご注意ください。</div>}
    <ExportRow label="請求書" result={results[0]} download={download} busy={busy}/>
    <ExportRow label="領収書" result={results[1]} download={download} busy={busy}/>
    <BatchLog log={log}/>
  </div>;
}
