import {useEffect,useRef,useState} from 'react';
import {createPdfForDocuments} from '../lib/pdf';
import {pdfBatch} from '../lib/workspace-operations.js';
import {localDate} from '../lib/domain.js';
import {invoiceDetails} from '../lib/reconciliation.js';

const fmt=n=>n.toLocaleString('ja-JP',{maximumFractionDigits:6});

export function PriceHistory({reference}) {
  const p=reference.previous;
  return <details className="price-history">
    <summary>前回 ¥{fmt(p.price)} / {p.unit}（{p.included?'税込':'税抜'}・{p.day}）</summary>
    {reference.prices.map((row,i)=><div key={i}>
      <span>{row.day}　{row.docNo}</span>
      <strong>¥{fmt(row.price)} / {row.unit}　{row.included?'税込':'税抜'}</strong>
      <span>数量 {fmt(row.qty)} {row.unit}</span>
    </div>)}
  </details>;
}

export function UnbilledBar({groups,month,priorOnly,onPrior,onPick,onSelect,disabled}) {
  const prior=groups.reduce((n,g)=>n+g.prior,0);
  const first=groups.find(g=>g.earliest);
  const review=groups.reduce((n,g)=>n+g.review,0);
  return <div className="unbilled-bar">
    <select className="workspace-input" aria-label="取引先別の未請求" value="" onChange={e=>onPick(e.target.value)}>
      <option value="" disabled>{groups.length===1?(first?.name||'取引先未設定'):groups.length+'社'}　{first?'最古 '+first.earliest:''}</option>
      {groups.map(g=><option key={g.name} value={g.name} disabled={!g.name}>
        {g.name||'取引先未設定'}　{g.count}件　{g.earliest}〜　{g.review?'要確認 '+g.review+'件':'納品額 ¥'+fmt(g.total)}
      </option>)}
    </select>
    <button type="button" className="workspace-button" aria-pressed={priorOnly} onClick={onPrior}
      title={month+' より前の納品書'}>前月以前 {prior}件</button>
    {review>0&&<strong className="history-warning">明細要確認 {review}件</strong>}
    {groups.length===1&&groups[0].name&&!review&&
      <button type="button" className="workspace-button" disabled={disabled} onClick={onSelect}>まとめて選択（{groups[0].count}件）</button>}
  </div>;
}

export function DocumentDownloads({documents,co,disabled,announce,masters}) {
  const [choice,setChoice]=useState('');
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const current=useRef(null);
  useEffect(()=>{
    current.current=disabled?null:documents;
    return ()=>{current.current=null;};
  },[documents,disabled]);
  const candidates=documents.filter(d=>!d.voidedAt&&['納品書','請求書'].includes(d.docType));
  const customers=[...new Set(candidates.map(d=>d.customer).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ja'));
  const customer=customers.length===1?customers[0]:customers.includes(choice)?choice:'';
  const ambiguous=customer&&masters.filter(c=>c.name===customer).length>1;
  const invoices=candidates.filter(d=>d.docType==='請求書');
  function csv(){
    try{
      const url=URL.createObjectURL(new Blob([invoiceDetails(invoices)],{type:'text/csv;charset=utf-8'}));
      const link=document.createElement('a');
      link.href=url;link.download='請求書明細.csv';
      document.body.appendChild(link);
      try{link.click();}finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
    }catch(e){announce(e.message);}
  }
  async function generate(kind){
    if(disabled||lock.current||!customer||ambiguous)return;
    lock.current=true;setBusy(true);
    try{
      const docs=pdfBatch(candidates,kind,customer);
      const pdf=await createPdfForDocuments(docs,co);
      if(current.current!==documents){
        announce('対象が変わりました。書類を確認してから再出力してください。','warning');
        return;
      }
      const name=customer.replace(/[\\/:*?"<>|]/g,'_');
      await pdf.save(name+'_'+kind+'_'+docs.length+'件_'+localDate()+'.pdf',{returnPromise:true});
      announce(customer+' の'+kind+' '+docs.length+'件を1つのPDFにまとめました。','success');
    }catch(e){announce('PDFを作成できませんでした。'+e.message);}
    finally{lock.current=false;setBusy(false);}
  }
  return <div className="history-export-section">
      <button className="workspace-button" type="button" onClick={csv} disabled={disabled||busy||!invoices.length}>
        請求書明細CSV（{invoices.length}件）
      </button>
      <strong>一括PDF</strong>
      <select aria-label="一括PDFの取引先" value={customer} className="workspace-input pdf-customer"
        disabled={disabled||busy||customers.length<2} onChange={e=>setChoice(e.target.value)}>
        <option value="">取引先を選択</option>
        {customers.map(name=><option key={name}>{name}</option>)}
      </select>
      {['納品書','請求書'].map(kind=>{
        const count=candidates.filter(d=>customer&&d.customer===customer&&kind===d.docType).length;
        return <button type="button" className="workspace-button" key={kind}
          onClick={()=>generate(kind)} disabled={disabled||busy||ambiguous||!count}>{kind}PDF{customer?'（'+count+'件）':''}</button>;
      })}
      {ambiguous&&<span className="history-warning">同名の取引先が複数あります。個別に書類を確認してください。</span>}
      {busy&&<span role="status">PDF作成中…</span>}
  </div>;
}
