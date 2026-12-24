import { DOC_TYPES, directSale, validateDocument } from './domain.js';
import { documentTax } from './money.js';
import { pcaInputIssues } from './input-quality.js';

const deferred = new Set(['customer_missing','customer_code_missing','product_category_missing']);
export function draftChecks(doc,customers,products) {
  const issues = pcaInputIssues(doc,customers,products);
  const blocking = issues.filter(issue=>!deferred.has(issue.code));
  const notices = [];
  if (issues.some(i=>i.code==='customer_missing')) notices.push('新しい取引先は保存時に登録します。');
  if (issues.some(i=>i.code==='customer_missing'||i.code==='customer_code_missing')) notices.push('顧客コードはPCA出力前に登録してください。');
  if (issues.some(i=>i.code==='product_category_missing')) notices.push('商品分類はPCA出力前に確認してください。');
  for (const [index,item] of doc.items.entries()) {
    const problem = ![8,10].includes(Number(item.taxRate)) || typeof item.taxIncluded!=='boolean' ? '税率・税区分' : !String(item.unit||'').trim() ? '単位' : String(item.price??'').trim()==='' ? '単価' :
      !item.productId && products.filter(p=>!p.archivedAt && p.name.trim()===String(item.name||'').trim()).length>1 ? '同名商品の選択' : '';
    if (problem) blocking.push({code:'validation_invalid',field:'items',message:'明細 '+(index+1)+'：'+problem+'を確認してください。'});
  }
  return {blocking,notices};
}

const registrationOnly = x =>
  /^(customer|items(?:\[\d+\]|\.\d+)?\.name|取引先|品名|商品名)$/.test(x.field) &&
  /^(?:未登録の(?:取引先|商品)|(?:取引先|商品)(?:マスター?)?に未登録|未登録)(?:です)?[。.]?$/.test(x.reason);

const pick = (source,keys)=>Object.fromEntries(keys.split(' ').filter(k=>['number','string','boolean'].includes(typeof source?.[k])).map(k=>[k,source[k]]));
export function salesDraft(response,text,customers=[],products=[]) {
  const raw = response?.doc ?? response ?? {};
  const doc = pick(raw,'docType date customer subject dueDate bank note amount description');
  doc.customer = String(doc.customer??'');
  doc.items = (Array.isArray(raw.items)?raw.items:[]).map(row=>{
    const item = pick(row,'date origin name qty unit price amount taxRate taxIncluded caseCount qtyPerCase');
    item.name = String(item.name??'');
    if (item.amount==null && Number(item.qty)>0 && Number(item.price)>=0)
      item.amount = Number((item.qty*item.price).toFixed(6));
    return item;
  });
  Object.assign(doc,directSale(doc));
  const missing = Array.isArray(response?.missing)?response.missing.filter(x=>typeof x==='string'):[];
  const unknown = Array.isArray(response?.unrecognized)?response.unrecognized.filter(x=>x&&typeof x==='object'):[];
  const unrecognized = unknown.filter(x=>!registrationOnly(x));
  const review = message=>({doc,missing,unrecognized,message:String(message),review:true});
  if (!DOC_TYPES.includes(doc.docType)) { doc.docType=''; return review('書類種別を選択してください。'); }
  const error = validateDocument(doc);
  if (error) return review(error);
  if (missing.length || unrecognized.length || (response.need_info && (!unknown.length || /候補|どちら|不一致|一致しません|税率|数量|単価/.test(response.message))))
    return review(response.message || '明細を確認してください。');
  const stated = text.normalize('NFKC').match(/(?:^|\s|合計)\s*([\d,]+)\s*円?\s*税込(?:み)?\s*(?:請求書|納品書|領収書|見積書|$)/);
  // Registration questions skip the service's normal inclusive-total reconciliation.
  if (response.need_info && stated && !/外税|税抜|×1\.0?8|×1\.1/.test(text) &&
      Number(stated[1].replaceAll(',',''))===doc.items.reduce((sum,i)=>sum+Number(i.amount),0)) {
    doc.items.forEach(i=>{i.taxIncluded=true;});
  }
  if (doc.items.some(i=>typeof i.taxIncluded!=='boolean'||![8,10].includes(Number(i.taxRate))))
    return review('税率と内税・外税を確認してください。');
  const {blocking,notices} = draftChecks(doc,customers,products);
  if (blocking.length) return review(blocking[0].message);
  let total;
  try { total=documentTax(doc).total; } catch { return review('明細金額を確認してください。'); }
  if ((stated && Number(stated[1].replaceAll(',',''))!==total) || (Number(doc.amount)>0 && Number(doc.amount)!==total))
    return review('明細の税込合計は'+total.toLocaleString('ja-JP')+'円です。入力した合計と異なるため、単価・数量・税区分を確認してください。');
  const stock = doc.stockManaged?'保存時に出庫します。未登録の商品は確認待ちで登録します。':'在庫は動きません。';
  return {doc,review:false,message:['下書き（未保存）',stock,...notices].join(' ')};
}
