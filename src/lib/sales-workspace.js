import { masterSearch } from './master-list.js';
import { historyDocumentView } from './history-display.js';
import { isBillable } from './workflow-client.js';
import { displayInvoiceSubject } from './document-summary.js';
import { getPcaReceiptIssues } from './pca-receipts.js';

// Only use documents already visible to this user. Never infer a product by name.
export function salesReferences(history, customers, customer, date, excludeId) {
  const refs = new Map();
  const exact = customer && customers.filter(c=>c.name===customer).length===1;
  for (const doc of history) {
    if (doc.voidedAt || (excludeId && (doc.id===excludeId || doc.convertedTo===excludeId))
      || !['納品書','請求書','領収書'].includes(doc.docType) || !Array.isArray(doc.items)) continue;
    // A consolidated invoice repeats the original delivery lines.
    if (doc.sourceIds?.length) continue;
    const view=historyDocumentView(doc);
    if (view.issue || (doc.docType==='領収書' && view.tax==null)) continue;
    const seen = new Set();
    for (const item of doc.items) {
      const id = item?.productId;
      const day = item?.date || doc.date;
      if (!id || item.sourceDocumentId || !day || day>date || item.receiptTaxSummary || !(Number(item.qty)>0)) continue;
      const ref = refs.get(id) || {count:0,last:'',previous:null,prices:[]};
      if (day>ref.last) ref.last=day;
      if (exact && doc.customer===customer) {
        if (!seen.has(id)) ref.count++;
        const key = day+'|'+(doc.savedAt||'');
        if (Number(item.price)>0 && Number.isFinite(Number(item.price)) && item.unit &&
          typeof item.taxIncluded==='boolean') {
          const price={key,day,unit:item.unit,price:Number(item.price),included:item.taxIncluded};
          if(!ref.previous || ref.previous.key<key)ref.previous=price;
          ref.prices.push({...price,docNo:doc.docNo,qty:Number(item.qty)});
          ref.prices.sort((a,b)=>b.key.localeCompare(a.key));
          if(ref.prices.length>5)ref.prices.pop();
        }
      }
      seen.add(id);
      refs.set(id,ref);
    }
  }
  return refs;
}

export function productChoices(products, refs, query) {
  const matches = masterSearch(query,['code','name','origin','category','unit']);
  return products.filter(p=>!p.archivedAt && matches(p)).sort((a,b)=>{
    const l=refs.get(a.id), r=refs.get(b.id);
    return (r?.count||0)-(l?.count||0) || (r?.last||'').localeCompare(l?.last||'');
  });
}

// Sum repeated lines only when quantities use the same unit as the master.
export function quantityByProduct(items,products) {
  const units=new Map(products.map(p=>[p.id,p.unit]));
  const totals=new Map();
  for(const {productId,unit,qty} of items){
    if(!productId || !unit || units.get(productId)!==unit || !(Number(qty)>0))continue;
    totals.set(productId,(totals.get(productId)||0)+Number(qty));
  }
  return totals;
}

// Copy sales fields only. Document identity, stock effects and conversion links stay on the original.
export function repeatDraft(doc, today) {
  const {docType,customer,bank,note,description,toAddr,toContact,conditions}=doc;
  return {
    docType,customer,bank,note,description,toAddr,toContact,conditions,subject:displayInvoiceSubject(doc),
    date:today,dueDate:'',expiryDate:'',amount:'',sourceIds:[],
    items:historyDocumentView(doc).items.filter(item=>!item.receiptTaxSummary).map(item=>{
      const {productId,productCode,name,origin,unit,price,qty,caseCount,qtyPerCase,taxRate,taxIncluded,amount}=item;
      return {productId,productCode,name,origin,unit,price,qty,caseCount,qtyPerCase,taxRate,taxIncluded,amount,date:today};
    }),
  };
}

export const noFilters = {from:'',to:'',min:'',max:'',rate:'',staff:'',issue:''};
export function filterError({from,to,min,max}) {
  if(from && to && from>to)return '開始日と終了日を確認してください。';
  if((min!=='' && !(Number(min)>=0)) || (max!=='' && !(Number(max)>=0)) ||
    (min!=='' && max!=='' && Number(min)>Number(max)))return '税込金額の範囲を確認してください。';
  return '';
}

export function documentIndex(history,products,from,to) {
  const numbers=new Map(history.map(doc=>[doc.id,doc.docNo]));
  const issues=from && to && from<=to ? getPcaReceiptIssues(history,products,from,to,{includeKind:true}) : [];
  const byId=new Map(issues.map(issue=>[issue.documentId||issue.docNo,issue]));
  return history.map(doc=>{
    const view=historyDocumentView(doc);
    const sourceNumbers=(Array.isArray(doc.sourceIds)?doc.sourceIds:[]).map(id=>numbers.get(id)).filter(Boolean);
    const terms=[doc.customer,doc.docNo,doc.subject,...sourceNumbers];
    for (const item of view.items) terms.push(item.name,item.productCode,item.sourceDocNo,numbers.get(item.sourceDocumentId));
    const issue=doc.docType==='領収書' && byId.get(doc.id||doc.docNo);
    return {doc,view,terms:terms.join(' '),pca:issue?.message,mismatch:issue?.kind==='mismatch'};
  });
}

export function filterHistory(index,{status,type,customer,query,extra}) {
  if(filterError(extra))return [];
  const matches=masterSearch(query,['terms']);
  return index.filter(row=>{
    const {doc,view,pca}=row;
    if(status==='active' && (doc.voidedAt || doc.convertedTo))return false;
    if(status==='voided' && !doc.voidedAt)return false;
    if(status==='converted' && (!doc.convertedTo || doc.voidedAt))return false;
    if(status==='billable' && !isBillable(doc))return false;
    if(status==='review' && (doc.voidedAt || doc.convertedTo || doc.stockManaged!=null))return false;
    if(type!=='全て' && type!==doc.docType || customer && customer!==doc.customer)return false;
    if(extra.from && (!doc.date||doc.date<extra.from) || extra.to && (!doc.date||doc.date>extra.to))return false;
    if(extra.min!=='' && (view.total==null||view.total<Number(extra.min)))return false;
    if(extra.max!=='' && (view.total==null||view.total>Number(extra.max)))return false;
    if(extra.rate && !view.items.some(item=>Number(item.taxRate)===Number(extra.rate)))return false;
    if(extra.staff && (doc.savedBy||doc.savedByEmail)!==extra.staff)return false;
    if(extra.issue==='pca' && !pca)return false;
    if(extra.issue==='mismatch' && !row.mismatch)return false;
    if(extra.issue==='review' && !view.issue)return false;
    return matches(row);
  }).map(row=>row.doc);
}
