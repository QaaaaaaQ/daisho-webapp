import {isBillable} from './workflow-client.js';
import {historyDocumentView} from './history-display.js';

// Opt-in only. The inventory workspace does not need access to payment data.
export const showPayments=import.meta.env?.VITE_PAYMENT_RECONCILIATION==='true';
export const operationsTitle=showPayments?'在庫・入金連携':'予約・入出庫';

export function unbilledGroups(documents,month) {
  const groups=new Map();
  for(const doc of documents){
    if(!isBillable(doc))continue;
    const name=doc.customer||'';
    const group=groups.get(name)||{name,count:0,earliest:'',prior:0,total:0,review:0};
    const view=historyDocumentView(doc);
    group.count++;
    if(doc.date&&(!group.earliest||doc.date<group.earliest))group.earliest=doc.date;
    if(doc.date&&doc.date.slice(0,7)<month)group.prior++;
    if(view.issue||view.total==null||!view.items.length)group.review++;
    else group.total+=view.total;
    groups.set(name,group);
  }
  return [...groups.values()].sort((a,b)=>a.earliest.localeCompare(b.earliest)||a.name.localeCompare(b.name,'ja'));
}

// A single file may be handed to a customer. Never include another recipient.
export function pdfBatch(documents,kind,customer) {
  if(!customer||!['請求書','納品書'].includes(kind))throw new Error('取引先と書類種別を選択してください。');
  const docs=documents.filter(d=>!d.voidedAt&&d.docType===kind&&d.customer===customer);
  if(!docs.length)throw new Error('出力対象の書類がありません。');
  const ids=new Set();
  const invalid=docs.filter(d=>{
    const view=historyDocumentView(d);
    if(!d.id||ids.has(d.id)||!d.docNo||!view.items.length||view.issue||view.items.some(i=>i.amount==null||i.amount===''))return true;
    ids.add(d.id);
    return false;
  });
  if(invalid.length)throw new Error('書類番号・明細・税区分を確認してください。'+invalid.map(d=>d.docNo||'番号なし').join('、'));
  return docs;
}

export function inventoryAlerts(products,lots,today) {
  const totals=new Map(),alerts=[];
  for(const lot of lots){
    const kg=Number(lot.on_hand_kg),cases=Number(lot.on_hand_cases);
    const name=[lot.products?.name,lot.inventory_locations?.name,lot.lot_code].filter(Boolean).join(' / ');
    totals.set(lot.product_id,(totals.get(lot.product_id)??0)+kg);
    if(kg<Number(lot.reserved_kg)||cases<Number(lot.reserved_cases))
      alerts.push(name+'　予約数が在庫を超えています');
    if(lot.expires_on&&lot.expires_on<today&&(kg>0||cases>0))
      alerts.push(name+'　賞味期限切れ '+lot.expires_on);
  }
  for(const p of products){
    const name=[p.code,p.name].filter(Boolean).join(' ');
    if(Number(p.stock)<0)alerts.push(name+'　マイナス在庫 '+p.stock+' '+(p.unit||''));
    if(p.unit==='kg'&&totals.has(p.id)&&Math.abs(totals.get(p.id)-Number(p.stock))>0.000001)
      alerts.push(name+'　帳簿 '+p.stock+' kg / ロット合計 '+Number(totals.get(p.id).toFixed(6))+' kg');
  }
  return alerts;
}
