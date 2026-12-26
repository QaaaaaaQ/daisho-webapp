import {documentsToCSV} from './csv.js';
import {historyDocumentView} from './history-display.js';

const escape = value => {
  const raw=String(value??'');
  // Keep free text as text when the file is opened in a spreadsheet.
  const text=typeof value==='string' && /^\s*[=+@-]/.test(raw) ? "'"+raw : raw;
  return '"'+text.replaceAll('"','""')+'"';
};
const csv=rows=>'\uFEFF'+rows.map(row=>row.map(escape).join(',')).join('\r\n')+'\r\n';

// Keep fractional allocations exact at the same precision as money.js.
function units(value) {
  const match=String(value).match(/^(\d+)(?:\.(\d{1,6}))?$/);
  if(!match||Number(value)<=0||Number(value)>1e12)throw new Error('入金額・割当額を確認してください。');
  return BigInt(match[1]+(match[2]||'').padEnd(6,'0'));
}
const amount=n=>(n/1000000n)+'.'+String(n%1000000n).padStart(6,'0');
const money=n=>amount(n).replace(/\.?0+$/,''); // fractional zeros only

export function reconciliationFiles(payments) {
  const overview=[['入金ID','入金日','振込人','摘要','入金額','割当済額','未割当額']];
  const detail=[['入金ID','入金日','振込人','割当ID','請求書番号','取引先','割当額']];
  const ids=new Set(), allocations=new Set();
  let received=0n, applied=0n;
  for(const p of payments) {
    if(!p.id||ids.has(p.id)||!Array.isArray(p.payment_allocations))throw new Error('入金データの重複・欠落を確認してください。');
    ids.add(p.id);
    const gross=units(p.amount);
    let sum=0n;
    for(const a of p.payment_allocations) {
      if(!a.id||allocations.has(a.id))throw new Error('割当データの重複・欠落を確認してください。');
      allocations.add(a.id);
      const value=units(a.amount);
      sum+=value;
      detail.push([p.id,p.payment_date,p.payer,a.id,a.documents?.doc_no,a.documents?.customer,money(value)]);
    }
    if(sum>gross)throw new Error('割当済額が入金額を超えています。');
    overview.push([p.id,p.payment_date,p.payer,p.reference,money(gross),money(sum),money(gross-sum)]);
    received+=gross;
    applied+=sum;
  }
  return {payments:csv(overview),allocations:csv(detail),count:payments.length,allocationCount:allocations.size,
    received:money(received),allocated:money(applied),unapplied:money(received-applied)};
}

export function invoiceDetails(documents) {
  const invoices=documents.filter(d=>d.docType==='請求書'&&!d.voidedAt);
  const invalid=invoices.filter(d=>{
    const view=historyDocumentView(d);
    return view.issue||!view.items.length||view.items.some(item=>item.amount==null||item.amount==='');
  });
  if(invalid.length)throw new Error('明細・税区分・金額を確認してください。'+invalid.map(d=>d.docNo).join('、'));
  if(!invoices.length)throw new Error('出力対象の請求書がありません。');
  return documentsToCSV(invoices);
}
