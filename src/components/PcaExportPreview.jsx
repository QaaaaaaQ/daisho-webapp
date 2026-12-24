import { useMemo } from 'react';
import { preparePcaInvoices } from '../lib/pca-sales.js';
import { pcaReceiptsToCSV } from '../lib/pca-receipts.js';
import { WorkspaceButton } from '../design-system/components.jsx';
import { localDate } from '../lib/domain.js';

const yen = amount => '¥' + amount.toLocaleString('ja-JP');

function prepared(fn) {
  try { return fn(); }
  catch (error) { return {error:error.message || String(error)}; }
}

function ExportRow({label, result, download}) {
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
    <WorkspaceButton disabled={!csv} onClick={()=>download(label,result,skipped)}>{label}PCA（45列）</WorkspaceButton>
  </section>;
}

export function PcaExportPreview({history, customers, products, from, to, announce}) {
  const results = useMemo(()=>{
    if (!from || !to || from > to) return null;
    return [
      prepared(()=>preparePcaInvoices(history,customers,products,from,to)),
      prepared(()=>pcaReceiptsToCSV(history,products,from,to)),
    ];
  },[history,customers,products,from,to]);
  function download(label, {csv,summary}, skipped) {
    if (!csv) return;
    try {
      const url = URL.createObjectURL(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}));
      const link = document.createElement('a');
      link.href = url;
      link.download = `PCA仕訳_${label}_${from}-${to}_${localDate()}.csv`;
      document.body.appendChild(link);
      try { link.click(); }
      finally { link.remove(); setTimeout(()=>URL.revokeObjectURL(url),1000); }
      announce(`${label}のCSV出力を開始しました（${summary.lineCount}行）。` +
        (skipped ? `未出力 ${skipped}件。出力欄で内訳を確認してください。` : ''),skipped?'warning':'success');
    } catch(error) { announce('CSVを出力できませんでした。'+error.message); }
  }
  if (!results) return <div role="alert" className="history-warning">開始月と終了月を正しく指定してください。</div>;
  return <div className="pca-preview">
    <ExportRow label="請求書" result={results[0]} download={download}/>
    <ExportRow label="領収書" result={results[1]} download={download}/>
  </div>;
}
