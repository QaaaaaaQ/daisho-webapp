import './mobile.css';
import LoginApprovals from './components/LoginApprovals.jsx';
import Stocktake from './components/Stocktake.jsx';
import './design-system/tokens.css';
import './design-system/primitives.css';
import './workspace.css';
import './workspace-page.css';
import './operations-ui.css';
import { DetailPanel } from './components/WorkspaceUI.jsx';
import { WorkspaceButton, WorkspaceField, WorkspaceIcon, WorkspaceNotice, WorkspaceSection } from './design-system/components.jsx';
import { initialTab } from './lib/navigation.js';
import HistoryErrorBoundary from "./components/HistoryErrorBoundary.jsx";
import { historyDocumentView } from "./lib/history-display.js";
import { HomeDashboard, VoidDocumentModal } from "./components/WorkflowPanels.jsx";
import { isBillable, documentStatus } from "./lib/workflow-client.js";
import { documentTax } from "./lib/money.js";
import { confirmLegacyPdfAmounts, taxCorrectionPreview } from "./lib/operations.js";
import { OperationsView } from "./components/OperationsPanels.jsx";
import { InputEventsPanel } from "./components/InputEventsPanel.jsx";
import { useState, useEffect, useMemo, useRef } from "react";
import { supabase, db, aiParse, aiChat, signInWithGoogle, autoRegisterAndStock, getStockLogs, receiveStock, setEmployeePreview, isEmployeePreview } from "./lib/supabase";
import { generateAndDownloadPDF, calcTax } from "./lib/pdf";
import { downloadDocumentsCSV } from "./lib/csv";
import { ProductPicker } from "./components/ProductPicker.jsx";
import { HistoryFilters } from "./components/HistoryFilters.jsx";
import { salesReferences, quantityByProduct, repeatDraft, documentIndex, noFilters, filterHistory } from "./lib/sales-workspace.js";
import "./sales-workspace.css";
import { PcaExportPreview } from "./components/PcaExportPreview.jsx";
import { filterProducts, masterSearch, productMargin, sortMaster, toggleFilter } from "./lib/master-list.js";
import { draftItem, localDate, validItems, validateDocument, documentTotal } from "./lib/domain";
import { PcaReadiness } from './components/PcaReadiness.jsx';
import { draftChecks, salesDraft } from './lib/ai-draft.js';
import { saveValidatedDocument } from './lib/save-document.js';
import { alignUnitsWithMaster } from './lib/unit-matching.js';
import { itemProductSelection } from './lib/item-product-selection.js';
import {quantitySummary, combineInvoiceSubjects, displayInvoiceSubject} from './lib/document-summary.js';
import {unrecordedShipmentIndexes} from './lib/unrecorded-shipment.js';
import {removedInvoiceSources} from './lib/removed-invoice-source.js';
import { pcaInputIssues } from './lib/input-quality.js';
import { recordInputEvents, validationEvent, failureEvent } from './lib/input-events.js';

const tod = () => localDate();
const fm = (n) => Number(n || 0).toLocaleString("ja-JP");
const fd = (d) => { if (!d) return ""; try { const t = new Date(d); return isNaN(t) ? String(d) : `${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,"0")}-${String(t.getDate()).padStart(2,"0")}`; } catch { return String(d); } };
const totalFor = (doc) => documentTotal(doc, documentTax(doc).total);
const previewTax = items => {try{return calcTax(items);}catch(e){return {...calcTax([]),error:e.message};}};
const receiptDetailTotal = (doc) => previewTax(validItems(doc?.items)).total;
const receiptAmountMismatch = (doc) => doc?.docType === "領収書" && validItems(doc?.items).length > 0 && Number(doc?.amount || 0) > 0 && Math.abs(Number(doc.amount) - receiptDetailTotal(doc)) > 0.01;
const normalizeReceiptForSave = (doc) => {
  if (doc?.docType !== "領収書") return doc;
  const items = validItems(doc.items);
  return {
    ...doc,
    items,
    amount: Number(doc.amount || 0) > 0 ? Number(doc.amount) : calcTax(items).total,
    description: doc.description || doc.subject || "商品代として",
  };
};
const confirmReceiptAmount = (doc) => {
  if (!receiptAmountMismatch(doc)) return true;
  const detailTotal = receiptDetailTotal(doc);
  return window.confirm(`領収金額 ¥${fm(doc.amount)} と明細合計 ¥${fm(detailTotal)} が一致しません。\n手入力の領収金額を正とし、PDFでは不一致の明細を表示しません。\nこの金額で保存しますか？`);
};
const recordOrWarn=async(docType,eventType,issues,documentId=null)=>{
  const ok=await recordInputEvents(docType,eventType,issues,documentId);
  if(!ok)alert('操作履歴を記録できませんでした。管理者に連絡してください。');
};
const tid = () => Date.now().toString(36) + Math.random().toString(36).slice(2,5);
const DOC_KW = ["納品書","請求書","領収書","見積書"];
const isDocReq = (t) => {
  if (!DOC_KW.some(k => t.includes(k))) return false;
  if (t.includes("見積書") || t.includes("見積り") || t.includes("見積もり")) return true;
  return !!(t.match(/作成|お願い|発行|作る|欲しい|ください/) || t.match(/[×x＊*]/) || t.match(/\d+円/) || t.match(/\d+kg/i) ||
    t.match(/[1-9]\d*\s*[枚本個パック袋箱ケース]/) || t.match(/\d+,\d+/) || t.length > 80);
};
const N = "#1a2744";
const INP = { width:"100%", padding:"7px 9px", border:"1px solid #d1d5db", borderRadius:6, fontSize:13, fontFamily:"inherit", background:"#fff", color:"#111", outline:"none" };
const SEL = { ...INP };

function Btn({ children, onClick, variant="ghost", disabled, style={}, small }) {
  const V = { primary:{background:N,color:"#fff",border:"none"}, blue:{background:"#2563eb",color:"#fff",border:"none"}, red:{background:"#dc2626",color:"#fff",border:"none"}, green:{background:"#16a34a",color:"#fff",border:"none"}, ghost:{background:"#f3f4f6",color:"#111",border:"1px solid #e5e7eb"} };
  return <button onClick={onClick} disabled={disabled} style={{ padding:small?"4px 9px":"7px 13px", borderRadius:6, cursor:disabled?"not-allowed":"pointer", fontSize:small?11:13, fontFamily:"inherit", opacity:disabled?0.5:1, ...V[variant], ...style }}>{children}</button>;
}
function Field({ label, children }) {
  return <div style={{ marginBottom:10 }}><label style={{ display:"block", fontSize:11, color:"#6b7280", fontWeight:500 }}><span style={{display:"block",marginBottom:4}}>{label}</span>{children}</label></div>;
}
function Modal({ title, onClose, children, maxW=560, tall, footer, editor=false }) {
  return <div className="app-modal-overlay" onClick={e=>e.target===e.currentTarget&&onClose()} style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.5)", display:"flex", alignItems:"center", justifyContent:"center", zIndex:300, padding:12 }}>
    <div className={editor?"app-modal sales-editor":"app-modal"} style={{ background:"#fff", borderRadius:12, width:"100%", maxWidth:maxW, maxHeight:tall?"96vh":"90vh", overflow:"auto", boxShadow:"0 20px 60px rgba(0,0,0,0.3)" }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"12px 18px", borderBottom:"1px solid #f0f0f0", position:"sticky", top:0, background:"#fff", zIndex:1 }}>
        <span style={{ fontWeight:600, fontSize:15 }}>{title}</span>
        <button onClick={onClose} style={{ background:"none", border:"none", cursor:"pointer", fontSize:22, color:"#9ca3af", lineHeight:1 }}>×</button>
      </div>
      <div className={editor?"sales-editor-content":undefined} style={{ padding:16 }}>{children}</div>
      {footer&&<footer className="sales-editor-footer">{footer}</footer>}
    </div>
  </div>;
}

function ItemsEditor({ editableName=false, items, products, onChange, docType="納品書", history, customers, customer, date, excludeId }) {
  const [picking,setPicking]=useState(null);
  const qtyInputs=useRef([]);
  const requested=useMemo(()=>quantityByProduct(items,products),[items,products]);
  const refs=useMemo(()=>salesReferences(history,customers,customer,date||tod(),excludeId),
    [history,customers,customer,date,excludeId]);
  const [openLines,setOpenLines] = useState([]);
  const toggleLine = index=>setOpenLines(lines=>lines.includes(index)?lines.filter(line=>line!==index):[...lines,index]);
  const upd = (i, k, v) => {
    onChange(items.map((it, j) => {
      if (j !== i) return it;
      const u = { ...it, [k]: v };
      if(k==="name"){delete u.productId;delete u.productCode;}
      if (k === "qty" || k === "price") u.amount = Number(u.qty||0) * Number(u.price||0);
      return u;
    }));
  };
  const addItem = () => onChange([...items, draftItem(tod(), docType)]);
  const remItem = (index) => {
    setOpenLines(lines=>lines.filter(line=>line!==index).map(line=>line>index?line-1:line));
    onChange(items.filter((_,i)=>i!==index));
  };
  const fill = (i, p) => {
    const u = { ...items[i], productId:p.id, productCode:p.code, name:p.name, unit:p.unit, price:p.price, origin:p.origin||"", taxRate:p.taxRate||8, taxIncluded: docType === "領収書" ? true : Boolean(items[i].taxIncluded) };
    u.amount = Number(u.qty||0) * Number(u.price||0);
    onChange(items.map((it,j)=>j===i?u:it));
  };
  const tx = previewTax(items);
  return <div>
    {picking!==null&&<ProductPicker products={products} customer={customer} refs={refs}
      onDismiss={()=>setPicking(null)} onChoose={product=>{
        fill(picking,product);
        setPicking(null);
        requestAnimationFrame(()=>{const input=qtyInputs.current[picking];input?.focus();input?.select();});
      }}/>}
    {tx.error&&<p role="alert" style={{color:"#b91c1c",fontSize:12}}>{"\u6570\u91cf\u30fb\u91d1\u984d\u306e\u5165\u529b\u3092\u78ba\u8a8d\u3057\u3066\u304f\u3060\u3055\u3044"}</p>}
    <div className="items-scroll" role="region" aria-label="明細一覧" tabIndex={0}>
      <table className="items-table sales-items-table" style={{ width:"100%", borderCollapse:"separate", borderSpacing:0, fontSize:12, minWidth:1020 }}>
        <thead><tr style={{ background:N, color:"#fff" }}>
          {["日付","品名","産地","ケース","入数","数量","単位","単価","金額","税率","税種",""].map((h,i)=><th key={i} style={{ padding:"7px 6px", fontWeight:400, whiteSpace:"nowrap",position:"sticky",top:0,zIndex:1,background:N }}>{h}</th>)}
        </tr></thead>
        <tbody>
          {items.map((it,i)=>{
            const selected=itemProductSelection(it,products);
            const product=products.find(p=>p.id===selected);
            const previous=refs.get(it.productId)?.previous;
            return <tr key={i} className={openLines.includes(i)?"is-expanded":undefined} style={{ borderBottom:"1px solid #f0f0f0" }}>
            <td style={{ padding:"3px 4px" }}><input style={{ ...INP, width:110, fontSize:11, padding:"4px 5px" }} type="date" aria-label={`明細 ${i+1} の日付`} value={it.date||""} onChange={e=>upd(i,"date",e.target.value)}/></td>
            <td style={{ padding:"3px 4px" }}>
              <div className="line-product">
                <button type="button" aria-haspopup="dialog" className="workspace-button line-pick"
                  aria-label={`明細 ${i+1} の品名を検索`} onClick={()=>setPicking(i)}>
                  {product?[product.code,product.name,product.archivedAt?'停用済み':''].filter(Boolean).join(' / '):it.name?'商品要確認':'品名を検索'}
                </button>
                {it.name&&<button className="workspace-button" type="button" aria-label={`明細 ${i+1} の品名を解除`} onClick={()=>onChange(items.map((row,j)=>j===i?{...row,...draftItem(row.date,docType),productId:undefined,productCode:undefined}:row))}>×</button>}
              </div>
              {previous&&<span className="item-name-full">前回 ¥{previous.price.toLocaleString('ja-JP',{maximumFractionDigits:6})} / {previous.unit}（{previous.included?'税込':'税抜'}・{previous.day}）</span>}
              {product?.stock!=null && product.unit && it.unit===product.unit && !excludeId &&
                docType!=='見積書' && Number(it.qty)>0 && requested.get(it.productId)>Number(product.stock)+1e-9 &&
                <span className="history-warning">在庫不足の可能性　現在庫 {product.stock} {product.unit}</span>}
              {editableName && (!it.name || selected==="__draft_name__") ? <input style={{...INP,marginTop:4}} aria-label={`明細 ${i+1} の新規品名`} placeholder="新しい品名" value={it.name||""} onChange={e=>upd(i,"name",e.target.value)}/> : !product&&it.name&&<span className="item-name-full">{it.name}</span>}
            </td>
            <td style={{ padding:"3px 4px" }}><input style={{ ...INP, width:70, fontSize:11, padding:"4px 5px" }} aria-label={`明細 ${i+1} の産地`} value={it.origin||""} onChange={e=>upd(i,"origin",e.target.value)} placeholder="韓国産"/></td>
            <td style={{ padding:"3px 4px" }}><input style={{ ...INP, width:55, fontSize:11, padding:"4px 5px" }} type="number" aria-label={`明細 ${i+1} のケース数`} value={it.caseCount||""} onChange={e=>upd(i,"caseCount",e.target.value)}/></td>
            <td style={{ padding:"3px 4px" }}><input style={{ ...INP, width:50, fontSize:11, padding:"4px 5px" }} type="number" aria-label={`明細 ${i+1} の入数`} value={it.qtyPerCase||""} onChange={e=>upd(i,"qtyPerCase",e.target.value)}/></td>
            <td style={{ padding:"3px 4px" }}><input style={{ ...INP, width:60, fontSize:11, padding:"4px 5px" }} type="number" inputMode="decimal" ref={el=>{qtyInputs.current[i]=el;}} aria-label={`明細 ${i+1} の数量`} value={it.qty||""} onChange={e=>upd(i,"qty",e.target.value)}/></td>
            <td style={{ padding:"3px 4px" }}><input style={{ ...INP, width:55, fontSize:11, padding:"4px 5px" }} aria-label={`明細 ${i+1} の単位`} value={it.unit||""} onChange={e=>upd(i,"unit",e.target.value)}/></td>
            <td style={{ padding:"3px 4px" }}><input style={{ ...INP, width:72, fontSize:11, padding:"4px 5px" }} type="number" inputMode="decimal" aria-label={`明細 ${i+1} の単価`} value={it.price||""} onChange={e=>upd(i,"price",e.target.value)}/></td>
            <td style={{ padding:"3px 4px" }}><input style={{ ...INP, width:78, fontSize:11, padding:"4px 5px", background:"#f3f4f6" }} type="number" aria-label={`明細 ${i+1} の金額`} value={it.amount||""} readOnly title="数量×単価から自動計算"/></td>
            <td style={{ padding:"3px 4px" }}>
              <select style={{ ...SEL, width:62, fontSize:11, padding:"4px 5px" }} aria-label={`明細 ${i+1} の税率`} value={editableName && ![8,10].includes(Number(it.taxRate))?"":it.taxRate||8} onChange={e=>upd(i,"taxRate",Number(e.target.value))}>
                {editableName&&<option value="" disabled>選択</option>}
                <option value={8}>8%</option><option value={10}>10%</option>
              </select>
            </td>
            <td style={{ padding:"3px 4px" }}>
              <select style={{ ...SEL, width:60, fontSize:11, padding:"4px 5px" }} aria-label={`明細 ${i+1} の税種`} value={editableName && typeof it.taxIncluded!=="boolean"?"":it.taxIncluded?"in":"ex"} onChange={e=>upd(i,"taxIncluded",e.target.value==="in")}>
                {editableName&&<option value="" disabled>選択</option>}
                <option value="ex">外税</option><option value="in">内税</option>
              </select>
            </td>
            <td style={{ padding:"3px 4px" }}><button aria-label={`明細 ${i+1} を削除`} onClick={()=>remItem(i)} style={{ background:"none", border:"none", cursor:"pointer", color:"#9ca3af", fontSize:16 }}>×</button></td>
            <td className="sales-line-toggle-cell">
              <button type="button" className="workspace-button" aria-expanded={openLines.includes(i)}
                aria-label={`明細 ${i+1} の日付・税・ケース設定`} onClick={()=>toggleLine(i)}>
                {openLines.includes(i)?"詳細を閉じる":"日付・税・ケース"}
              </button>
              <span>{it.date||"日付未入力"} · {it.taxRate||8}% {it.taxIncluded?"内税":"外税"}</span>
            </td>
          </tr>})}
        </tbody>
      </table>
    </div>
    <div className="sales-items-summary">
      <Btn small onClick={addItem}>＋ 品目追加</Btn>
      {items.length>0&&<div style={{ fontSize:12, color:"#6b7280" }}>
        {"小計: " + fm(tx.sub) + "円 ／ 消費税: " + fm(tx.tax) + "円 ／ "}
        <strong>{"合計: " + fm(tx.total) + "円"}</strong>
      </div>}
    </div>
    {quantitySummary(items)&&<div role="status" style={{fontSize:12,color:'#374151',marginTop:6}}>明細合計（入力分）：{quantitySummary(items)}</div>}
  </div>;
}

function DirectDocForm({ co, products, customers, history, setHistory, setProducts, setCustomers, user, onClose }) {
  const empty = draftItem(tod(), "納品書");
  const [f, setF] = useState({ docType:"納品書", date:tod(), customer:"", subject:"", dueDate:"", expiryDate:"", conditions:"", bank:co.bankA||"", note:"", amount:"", description:"商品代として", items:[empty] });
  const [saving, setSaving] = useState(false);
  const [formError,setFormError] = useState("");
  const errorRef = useRef(null);
  useEffect(()=>{if(formError)errorRef.current?.focus();},[formError]);
  const receiptPreviewItems = validItems(f.items);
  const receiptItemsTotal = previewTax(receiptPreviewItems).total;
  const receiptPreviewAmount = Number(f.amount||0) > 0 ? Number(f.amount) : receiptItemsTotal;
  const receiptAmountIsMismatched = receiptPreviewItems.length > 0 && Number(f.amount||0) > 0 && Math.abs(Number(f.amount) - receiptItemsTotal) > 0.01;
  const upd = (k,v) => setF(x=>({...x,[k]:v}));
  const fillCust = (name) => {
    const c = customers.find(x=>x.name===name);
    upd("customer", name);
    if (c && c.bank) upd("bank", c.bank);
  };
  const handleSave = async (print) => {
    setFormError("");
    if (!f.customer) { await recordOrWarn(f.docType,'validation_error',[{code:'customer_missing',field:'customer'}]); setFormError("取引先を選択してください"); return; }
    const aligned=alignUnitsWithMaster(f,products);
    const receiptItems = validItems(aligned.items);
    const validationError = validateDocument({ ...aligned, items: receiptItems });
    if (validationError) { await recordOrWarn(f.docType,'validation_error',[validationEvent(validationError)]); setFormError(validationError); return; }
    const issues=pcaInputIssues(aligned,customers,products);
    if(issues.length){await recordOrWarn(f.docType,'validation_error',issues);setFormError('PCA出力のため、表示された項目を確認してください。');return;}
    const normalizedDoc = normalizeReceiptForSave({ ...aligned, items: receiptItems });
    if (!confirmReceiptAmount(normalizedDoc)) return;
    setSaving(true);
    let savedDocument;
    try {
      const doc = f.docType === "領収書" ? normalizedDoc : aligned;
      const saved = await db.saveDocument(doc, user);
      savedDocument = saved;
      if (saved._duplicate) {
        // 重複検知: 出庫処理はスキップ（在庫の二重減算防止）。PDFは既存書類で生成可
        setHistory(h=>[saved,...h.filter(x=>x.id!==saved.id)]);
        if (print) await generateAndDownloadPDF(saved, co);
        alert("⚠️ 同じ内容の"+(saved.docType||"書類")+"が既に作成済みです（"+saved.docNo+"）。\n重複作成を防止しました。");
        onClose(); setSaving(false); return;
      }
      await recordOrWarn(saved.docType,'saved',[{code:'saved',field:'document'}],saved.id);
      setHistory(h=>[saved,...h.filter(x=>x.id!==saved.id)]);
      const result = await autoRegisterAndStock({...saved}, user);
      if (result.newCustomer || result.newProducts.length > 0) {
        const [prods, custs] = await Promise.all([db.getProducts(), db.getCustomers()]);
        setProducts(prods); setCustomers(custs);
      } else if (result.stockLogs.length > 0) {
        setProducts(await db.getProducts());
      }
      if (print) await generateAndDownloadPDF(saved, co);
      const msgs = [];
      if (result.newCustomer) msgs.push(`顧客「${result.newCustomer}」を自動登録しました`);
      if (result.newProducts.length > 0) msgs.push(`商品「${result.newProducts.join("・")}」を自動登録しました`);
      if (result.stockLogs.length > 0) msgs.push("出庫記録: " + result.stockLogs.map(l=>l.name+"×"+l.qty).join("、"));
      if (msgs.length > 0) alert(msgs.join("\n"));
      onClose();
    } catch(e) {
      await recordOrWarn(f.docType,'save_error',[failureEvent(e)]);
      setFormError(savedDocument ? `書類 ${savedDocument.docNo||""} は保存済みです。発行履歴を確認してください。 ${e.message}` : e.message);
    }
    setSaving(false);
  };
  return <Modal title={`${f.docType}を直接作成`} onClose={onClose} maxW={1400} tall editor footer={
    <div className="sales-editor-actions">
      <button type="button" className="workspace-button" onClick={onClose}>キャンセル</button>
      <button type="button" className="workspace-button" onClick={()=>handleSave(false)} disabled={saving}>{saving?"保存中…":"保存"}</button>
      <button type="button" className="workspace-button is-primary" onClick={()=>handleSave(true)} disabled={saving}>保存してPDF生成</button>
    </div>
  }>
    {formError&&<div className="sales-form-error" tabIndex={-1} ref={errorRef}><WorkspaceNotice tone="error">{formError}</WorkspaceNotice></div>}
    <div className="document-form-grid" style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:10, marginBottom:12 }}>
      <Field label="書類種別">
        <select style={SEL} value={f.docType} onChange={e=>{ const type=e.target.value; setF(x=>({...x,docType:type,items:(x.items||[]).map(it=>({...it,taxIncluded:type==="領収書"?true:Boolean(it.taxIncluded)}))})); }}>
          <option>納品書</option><option>請求書</option><option>領収書</option><option>見積書</option>
        </select>
      </Field>
      <Field label="日付"><input style={INP} type="date" value={f.date} onChange={e=>upd("date",e.target.value)}/></Field>
      <Field label="入金期日"><input style={INP} type="date" value={f.dueDate} onChange={e=>upd("dueDate",e.target.value)}/></Field>
      <Field label="取引先">
        <select style={SEL} value={f.customer} onChange={e=>fillCust(e.target.value)}>
          <option value="">選択してください</option>
          {customers.map(c=><option key={c.id} value={c.name}>{c.name}</option>)}
        </select>
      </Field>
      <Field label="件名"><input style={INP} value={f.subject} onChange={e=>upd("subject",e.target.value)} placeholder="例: さざえ"/></Field>
      {f.docType==="請求書"&&<Field label="振込先"><input style={INP} value={f.bank} onChange={e=>upd("bank",e.target.value)}/></Field>}
      {f.docType==="見積書"&&<Field label="有効期限"><input style={INP} type="date" value={f.expiryDate||""} onChange={e=>upd("expiryDate",e.target.value)}/></Field>}
      {f.docType==="見積書"&&<Field label="取引条件"><input style={INP} value={f.conditions||""} onChange={e=>upd("conditions",e.target.value)} placeholder="例: 現金払い"/></Field>}
    </div>
    {f.docType==="領収書"&&<div style={{ background:"#faf5ff", border:"1px solid #c4b5fd", borderRadius:8, padding:12, marginBottom:12 }}>
      <div style={{ fontWeight:500, fontSize:13, marginBottom:10, color:"#7c3aed" }}>🧾 領収書の金額・内容</div>
      <div className="receipt-form-grid" style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10 }}>
        <Field label="領収金額（税込・円）*">
          <input style={{ ...INP, fontSize:15, fontWeight:500 }} type="number" value={f.amount||""} onChange={e=>upd("amount",e.target.value)} placeholder={receiptPreviewItems.length > 0 ? "空欄なら明細合計" : "例: 50000"}/>
        </Field>
        <Field label="但し書き">
          <input style={INP} value={f.description||"商品代として"} onChange={e=>upd("description",e.target.value)} placeholder="商品代として"/>
        </Field>
      </div>
      {f.docType==="領収書"&&receiptPreviewAmount>0&&<div style={{ textAlign:"right", fontSize:14, color:"#7c3aed", fontWeight:500 }}>
        {"領収金額: ¥" + receiptPreviewAmount.toLocaleString("ja-JP") + " -"}
      </div>}
      {f.docType==="領収書"&&receiptPreviewItems.length>0&&<div style={{ fontSize:11, color:"#7c3aed", marginTop:4 }}>金額を空欄にした場合は明細合計（税込）を使用します（現在の明細合計: ¥{receiptItemsTotal.toLocaleString("ja-JP")}）。</div>}
      {f.docType==="領収書"&&receiptAmountIsMismatched&&<div style={{ fontSize:11, color:"#b45309", background:"#fffbeb", border:"1px solid #fcd34d", borderRadius:6, padding:"6px 8px", marginTop:6 }}>⚠️ 領収金額と明細合計を一致させてから保存してください。</div>}
    </div>}
    <>
    <div style={{ fontWeight:500, fontSize:13, marginBottom:8, color:"#374151" }}>{f.docType==="領収書"?"内容明細":"品目"}</div>
    <ItemsEditor history={history} customers={customers} customer={f.customer} date={f.date} items={f.items} products={products} docType={f.docType} onChange={items=>upd("items",items)}/>
    <PcaReadiness doc={f} customers={customers} products={products} onCustomersChange={setCustomers} onProductsChange={setProducts} onItemsChange={(index,item)=>setF(x=>({...x,items:x.items.map((it,i)=>i===index?item:it)}))}/>
    </>
    <Field label="備考"><input style={{ ...INP, marginTop:10 }} value={f.note} onChange={e=>upd("note",e.target.value)} placeholder="任意"/></Field>
  </Modal>;
}

function DocEditModal({ chatDraft=false, history, doc, onClose, onSave, co, products, customers, setProducts, setCustomers }) {
  const [d, setD] = useState(()=>alignUnitsWithMaster({...doc,subject:displayInvoiceSubject(doc)},products||[]));
  const [saving,setSaving]=useState(false);
  const [formError,setFormError] = useState("");
  const errorRef = useRef(null);
  useEffect(()=>{if(formError)errorRef.current?.focus();},[formError]);
  const saveLock=useRef(false);
  const checks = chatDraft ? draftChecks(d,customers,products) : null;
  const editReceiptItems = validItems(d.items);
  const editReceiptItemsTotal = previewTax(editReceiptItems).total;
  const editReceiptAmountIsMismatched = editReceiptItems.length > 0 && Number(d.amount||0) > 0 && Math.abs(Number(d.amount) - editReceiptItemsTotal) > 0.01;
  const upd = (k,v) => setD(x=>({...x,[k]:v}));
  const submit = async () => {
    if(saveLock.current)return;
    setFormError("");
    const aligned=alignUnitsWithMaster(d,products||[]);
    const validationError=validateDocument(aligned);
    if(validationError){await recordOrWarn(d.docType,'validation_error',[validationEvent(validationError)]);setFormError(validationError);return;}
    const issues=checks?.blocking ?? pcaInputIssues(aligned,customers,products);
    if(issues.length){await recordOrWarn(d.docType,'validation_error',issues);setFormError(issues[0].message);return;}
    if(!confirmReceiptAmount(aligned))return;
    saveLock.current=true;setSaving(true);
    try{await onSave(aligned);}finally{saveLock.current=false;setSaving(false);}
  };
  const needsProduct=doc.repeatFrom && d.items.some(item=>{
    if(!item.name && !item.productId)return false;
    const selected=itemProductSelection(item,products);
    return !products.some(p=>p.id===selected && !p.archivedAt);
  });
  return <Modal title={doc.repeatFrom?`${d.docType} 新規作成（未保存）`:`${d.docType||"下書き"} 編集`} onClose={onClose} maxW={1400} tall editor footer={
    <div className="sales-editor-actions">
      <button type="button" className="workspace-button" onClick={onClose}>キャンセル</button>
      <button type="button" className="workspace-button is-primary" disabled={saving||!!needsProduct} onClick={submit}>{saving?"保存中…":"保存"}</button>
    </div>
  }>
    {doc.repeatFrom&&<WorkspaceNotice tone={needsProduct?"warning":"info"}>
      <span>コピー元 {doc.repeatFrom}　数量・単価・税区分・振込先を確認してください。{d.docType!=="見積書"&&"新規保存時に出庫対象となります。"}
        {needsProduct&&"停用・未特定の商品を選び直してください。"}</span>
    </WorkspaceNotice>}
    {formError&&<div className="sales-form-error" tabIndex={-1} ref={errorRef}><WorkspaceNotice tone="error">{formError}</WorkspaceNotice></div>}
    <div className="document-form-grid" style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:10, marginBottom:12 }}>
      <Field label="書類種別"><select style={SEL} disabled={Boolean(d.id)} value={d.docType||""} onChange={e=>{const type=e.target.value;if(chatDraft)setD(x=>({...x,docType:type,stockManaged:undefined,inventoryMode:undefined}));else upd("docType",type);}}>{!d.docType&&<option value="">種類を選択</option>}<option>納品書</option><option>請求書</option><option>領収書</option><option>見積書</option></select></Field>
      <Field label="日付"><input style={INP} type="date" value={d.date||""} onChange={e=>upd("date",e.target.value)}/></Field>
      <Field label="入金期日"><input style={INP} type="date" value={d.dueDate||""} onChange={e=>upd("dueDate",e.target.value)}/></Field>
      <Field label="取引先"><input style={INP} value={d.customer||""} onChange={e=>upd("customer",e.target.value)}/></Field>
      <Field label="件名"><input style={INP} value={d.subject||""} onChange={e=>upd("subject",e.target.value)}/></Field>
      {d.docType==="請求書"&&<Field label="振込先"><input style={INP} value={d.bank||""} onChange={e=>upd("bank",e.target.value)}/></Field>}
      {d.docType==="見積書"&&<Field label="有効期限"><input style={INP} type="date" value={d.expiryDate||""} onChange={e=>upd("expiryDate",e.target.value)}/></Field>}
      {d.docType==="見積書"&&<Field label="取引条件"><input style={INP} value={d.conditions||""} onChange={e=>upd("conditions",e.target.value)}/></Field>}
    </div>
    {displayInvoiceSubject(doc)!==(doc.subject||'')&&<p style={{fontSize:12,color:'#64748b'}}>重複した件名をまとめて表示しています。保存すると反映されます。</p>}
    <>
      <div style={{ fontWeight:500, fontSize:13, marginBottom:8 }}>{d.docType==="領収書"?"内容明細":"品目"}</div>
      <ItemsEditor history={history} customers={customers} customer={d.customer} date={d.date} excludeId={d.id} editableName={chatDraft} items={d.items||[]} products={products||[]} docType={d.docType} onChange={items=>upd("items",items)}/>
      {checks ? <div role="status">{checks.notices.join(" ")}{checks.blocking.map((issue,i)=><div key={i}>{issue.message}</div>)}</div> : <PcaReadiness doc={d} customers={customers||[]} products={products||[]} onCustomersChange={setCustomers} onProductsChange={setProducts} onItemsChange={(index,item)=>setD(x=>({...x,items:(x.items||[]).map((it,i)=>i===index?item:it)}))}/>}
    </>
    {d.docType==="領収書"&&<>
      <Field label="金額（税込）"><input style={INP} type="number" value={d.amount||""} onChange={e=>upd("amount",e.target.value)} placeholder={editReceiptItems.length > 0 ? "空欄なら明細合計" : "例: 50000"}/></Field>
      {editReceiptItems.length > 0&&<div style={{ fontSize:11, color:"#7c3aed", marginTop:-6, marginBottom:8 }}>金額が空欄の場合は明細合計（税込）¥{editReceiptItemsTotal.toLocaleString("ja-JP")}を使用します。</div>}
      {editReceiptAmountIsMismatched&&<div style={{ fontSize:11, color:"#b45309", background:"#fffbeb", border:"1px solid #fcd34d", borderRadius:6, padding:"6px 8px", marginBottom:8 }}>⚠️ 領収金額と明細合計を一致させてから保存してください。</div>}
      <Field label="但し書き"><input style={INP} value={d.description||"商品代として"} onChange={e=>upd("description",e.target.value)}/></Field>
    </>}
    <Field label="備考"><input style={{ ...INP, marginTop:8 }} value={d.note||""} onChange={e=>upd("note",e.target.value)}/></Field>
  </Modal>;
}

function DocCard({ doc, co, onEdit, onPrint, onSavePrint, saved, saving }) {
  const tx = documentTax(doc);
  const docTotal = totalFor(doc);
  const hasReceiptDetails = validItems(doc.items).length > 0;
  const tc = doc.docType==="請求書"?"#1d4ed8":doc.docType==="領収書"?"#7c3aed":doc.docType==="見積書"?"#d97706":"#047857";
  return <div style={{ background:"#fff", border:"1.5px solid #e5e7eb", borderRadius:10, overflow:"hidden", marginTop:8, width:"100%", maxWidth:460, boxSizing:"border-box", boxShadow:"0 2px 8px rgba(0,0,0,0.07)" }}>
    <div style={{ background:N, padding:"9px 13px", display:"flex", alignItems:"center", gap:10 }}>
      <span style={{ background:tc, color:"#fff", fontSize:11, padding:"2px 7px", borderRadius:4, fontWeight:500 }}>{doc.docType}</span>
      <span style={{ color:"#fff", fontWeight:500, fontSize:14 }}>{doc.customer}</span>
      <span style={{ color:"rgba(255,255,255,0.6)", fontSize:11, marginLeft:"auto" }}>{doc.date}</span>
    </div>
    <div style={{ padding:"9px 13px" }}>
      {doc.subject&&<div style={{ fontSize:11, color:"#6b7280", marginBottom:5 }}>{"件名: " + doc.subject}</div>}
      {(doc.items||[]).slice(0,3).map((it,i)=><div key={i} style={{ display:"flex", justifyContent:"space-between", fontSize:12, padding:"2px 0", borderBottom:"1px solid #f3f4f6" }}>
        <span>{(it.origin?it.origin+" ":"") + it.name + (Number(it.taxRate)!==10?" ※":"") + " × " + it.qty + it.unit}</span>
        <span style={{ fontWeight:500 }}>{fm(it.amount) + "円"}</span>
      </div>)}
      {(doc.items||[]).length>3&&<div style={{ fontSize:11, color:"#9ca3af", padding:"2px 0" }}>{"...他 " + (doc.items.length-3) + "品目"}</div>}
      {doc.docType==="領収書"&&receiptAmountMismatch(doc)&&<div style={{ fontSize:11, color:"#b45309", background:"#fffbeb", borderRadius:5, padding:"4px 6px", marginTop:5 }}>⚠️ 手入力金額を優先（明細は参考）</div>}
      <div style={{ display:"grid", gap:10, marginTop:7, paddingTop:7, borderTop:"1px solid #f3f4f6" }}>
        <div>
          <div style={{ fontSize:11, color:"#6b7280" }}>{doc.docType==="領収書"&&!hasReceiptDetails ? "領収金額" : "小計 " + fm(tx.sub) + "円 / 消費税 " + fm(tx.tax) + "円"}</div>
          <div style={{ fontSize:15, fontWeight:600, marginTop:2 }}>{"合計 " + fm(docTotal) + "円"}</div>
        </div>
        <div className="sales-draft-actions" style={{ display:"flex", gap:8, flexWrap:"wrap", justifyContent:"flex-end" }}>
          <Btn small disabled={saving} onClick={onEdit}>{saved?"\u7de8\u96c6":"\u5185\u5bb9\u78ba\u8a8d\u30fb\u4fdd\u5b58"}</Btn>
          {!saved&&<Btn small variant="blue" disabled={saving} onClick={onSavePrint}>保存してPDF生成</Btn>}
          {saved&&<Btn small variant="primary" disabled={saving} onClick={onPrint}>PDF生成</Btn>}
          {saving&&<span style={{ fontSize:11, color:"#9ca3af", alignSelf:"center" }}>保存中...</span>}
          {!saving&&saved&&<span style={{ fontSize:11, color:"#16a34a", alignSelf:"center" }}>✓ 保存済</span>}
        </div>
      </div>
    </div>
  </div>;
}

function fieldLabel(field) {
  if(typeof field!=="string")return "入力内容";
  return ({customer:'取引先',name:'品名',date:'日付',qty:'数量',price:'単価',amount:'金額',unit:'単位',taxRate:'税率',taxIncluded:'税区分',items:'明細',docType:'書類種別'})[String(field).split('.').pop()] || (/[ぁ-龯]/.test(field)?field:'入力内容');
}

function ParseReviewCard({ result, onEdit, onCancel }) {
  const doc = result?.doc || {};
  const items = Array.isArray(doc.items) ? doc.items : [];
  const missing = Array.isArray(result?.missing) ? result.missing : [];
  const unrecognized = Array.isArray(result?.unrecognized) ? result.unrecognized : [];
  const recognized = [
    doc.docType && `書類: ${doc.docType}`,
    doc.date && `日付: ${doc.date}`,
    doc.customer && `取引先: ${doc.customer}`,
  ].filter(Boolean);
  return <div style={{ background:"#fff", border:"1px solid #dbeafe", borderRadius:9, padding:"9px 12px", marginTop:8, maxWidth:460, fontSize:12 }}>
    <div style={{ color:"#1d4ed8", fontWeight:600, marginBottom:6 }}>認識できた内容（未保存の下書き）</div>
    {result?.requestId&&<div style={{ color:"#9ca3af", fontSize:10, marginBottom:5 }}>AIログID: {result.requestId}</div>}
    {recognized.length>0&&<div style={{ color:"#374151", marginBottom:5 }}>{recognized.join(" / ")}</div>}
    {items.length>0&&<div style={{ borderTop:"1px solid #eff6ff", paddingTop:5 }}>
      {items.map((it,i)=><div key={i} style={{ display:"flex", justifyContent:"space-between", gap:8, padding:"2px 0" }}>
        <span>{it.name || "品名未認識"}{it.origin ? `（${it.origin}）` : ""} × {it.qty ?? "数量未認識"}{it.unit || ""}</span>
        <span>{it.price != null ? `単価 ${fm(it.price)}円` : "単価未認識"}</span>
      </div>)}
    </div>}
    {recognized.length===0&&items.length===0&&<div style={{ color:"#6b7280", marginBottom:5 }}>認識できた項目はありません。</div>}
    {missing.length>0&&<div style={{ color:"#b45309", marginTop:7 }}>不足: {missing.map(fieldLabel).join("、")}</div>}
    {unrecognized.length>0&&<div style={{ color:"#b91c1c", marginTop:5 }}>
      <div>未認識・要確認:</div>
      {unrecognized.map((x,i)=><div key={i} style={{ paddingLeft:8, marginTop:2 }}>・{fieldLabel(x.field)}{x.raw ? `「${String(x.raw).slice(0,80)}」` : ""}{x.reason ? ` — ${String(x.reason)}` : ""}</div>)}
    </div>}
    {onEdit&&<div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:10}}>
      <button className="workspace-button is-primary" onClick={onEdit}>下書きを編集</button>
      <button className="workspace-button" onClick={onCancel}>作成を中止</button>
    </div>}
  </div>;
}

function parseReviewContext(result, question) {
  const parts = [question];
  if (result?.missing?.length) parts.push(`不足: ${result.missing.join("、")}`);
  if (result?.unrecognized?.length) parts.push(`未認識: ${result.unrecognized.map(x=>x.raw || x.field || "項目").join("、")}`);
  return parts.join("\n");
}

export function ChatView({ co, products, customers, history, setHistory, setProducts, setCustomers, user }) {
  const [msgs, setMsgs] = useState([{ role:"assistant", text:"こんにちは！\n自然な言葉で書類を作成できます。\n例：「5/5 サンプル商店 真河豚ドレス30×1,700円 税込 納品書お願いします」" }]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [docStates, setDocStates] = useState({});
  const [editTarget, setEditTarget] = useState(null);
  const [showDirect, setShowDirect] = useState(false);
  const [pendingParse, setPendingParse] = useState(null); // 書類作成の質問ループ中の会話履歴
  const threadRef = useRef(null);
  const quickSaveLocks = useRef(new Set());
  const SUGG = ["5/5 サンプル商店 真河豚ドレス30×1,700円 税込 納品書","4月分 サンプル水産 さざえ請求書","サンプル食堂 まふぐ刺身6パック×6,600円 納品書"];
  useEffect(()=>{
    const thread = threadRef.current;
    if(thread) thread.scrollTop = thread.scrollHeight;
  }, [msgs, loading]);

  const send = async (text) => {
    if (!text.trim() || loading) return;
    if(isEmployeePreview()){alert('スタッフ画面の確認中は送信できません。');return;}
    setMsgs(m=>[...m, { id:tid(), role:"user", text:text.trim() }]);
    setInput(""); setLoading(true);
    try {
      if (pendingParse || isDocReq(text)) {
        if (pendingParse && /^(キャンセル|中止|やめ|やめて|cancel)/i.test(text.trim())) {
          setPendingParse(null);
          setMsgs(m=>[...m,{ id:tid(), role:"assistant", text:"書類作成を中止しました。最初からやり直せます。" }]);
        } else {
        const convo = [...(pendingParse?.conversation || []), { role:"user", content:text.trim() }];
        const res = await aiParse(convo, co, customers, products);
        if (res?.errorCode) {
          setMsgs(m=>[...m,{ id:tid(), role:"assistant", text:res.message || "AIサービスに接続できませんでした。書類は保存されていません。" }]);
        } else {
          const draft = salesDraft(res,convo.filter(m=>m.role==="user").map(m=>m.content).join("\n"),customers,products);
          const msgId = tid();
          if (draft.review) {
            if (!res?.need_info) await recordOrWarn(draft.doc.docType,'validation_error',[validationEvent(draft.message)]);
            setPendingParse({msgId,conversation:[...convo,{role:"assistant",content:parseReviewContext(draft,draft.message)}]});
            setMsgs(m=>[...m,{id:msgId,role:"assistant",text:draft.message,parseResult:draft}]);
          } else {
            setPendingParse(null);
            const prepared = normalizeReceiptForSave(alignUnitsWithMaster(draft.doc,products));
            setDocStates(s=>({...s,[msgId]:{doc:prepared,saved:false,saving:false}}));
            setMsgs(m=>[...m,{id:msgId,role:"assistant",text:draft.message,doc:prepared}]);
          }
        }
        }
      } else {
        const lastPending = [...msgs].reverse().find(m=>m.pendingOrigin);
        if (lastPending && /^(?:\u56fd\u7523|.{1,24}\u7523)$/.test(text.trim())) {
          const origin = text.trim();
          const { docId, items: itemNames } = lastPending.pendingOrigin;
          const targetDoc = history.find(h=>h.id===docId);
          if (targetDoc) {
            const updatedItems = (targetDoc.items||[]).map(it=>itemNames.includes(it.name)?{...it,origin}:it);
            const updated = await db.updateDocument(docId, {...targetDoc, items:updatedItems});
            setHistory(h=>h.map(x=>x.id===docId?updated:x));
            // チャット上のDocCardも更新
            setDocStates(s=>{
              const newS = {...s};
              Object.keys(newS).forEach(msgId=>{
                if (newS[msgId]?.doc?.id===docId) {
                  newS[msgId] = {...newS[msgId], doc:updated};
                }
              });
              return newS;
            });
            setMsgs(m=>m.map(msg=>msg.doc?.id===docId ? {...msg, doc:updated} : msg));
            setMsgs(m=>m.map(msg=>msg.pendingOrigin?.docId===docId?{...msg,pendingOrigin:null}:msg));
            setMsgs(m=>[...m,{ id:tid(), role:"assistant", text:`✅ 「${itemNames.join("・")}」の産地を「${origin}」に設定しました。納品書のPDFを再生成してください。` }]);
          }
        } else {
          const apiMsgs = msgs.slice(-8).map(m=>({ role:m.role, content:m.text }));
          apiMsgs.push({ role:"user", content:text });
          const reply = await aiChat(apiMsgs, co);
          setMsgs(m=>[...m,{ id:tid(), role:"assistant", text:reply }]);
        }
      }
    } catch(e) { setMsgs(m=>[...m,{ id:tid(), role:"assistant", text:"エラー: " + e.message }]); }
    setLoading(false);
  };

  const refreshMasters = async () => {
    try {
      const [freshProducts,freshCustomers] = await Promise.all([db.getProducts(),db.getCustomers()]);
      setProducts(freshProducts);
      setCustomers(freshCustomers);
    } catch { alert('書類は保存済みです。商品・取引先の再読み込みに失敗しました。'); }
  };

  const handleEditSave = async (newDoc) => {
    const prepared = normalizeReceiptForSave(newDoc);
    try {
      const result=await saveValidatedDocument(prepared,customers,products,doc=>doc.id ? db.updateDocument(doc.id,doc) : db.saveDocument(doc,user),{salesDraft:true});
      if(result.validationError){await recordOrWarn(prepared.docType,'validation_error',[validationEvent(result.validationError)]);alert(result.validationError);return;}
      if(result.issues){await recordOrWarn(prepared.docType,'validation_error',result.issues);alert('PCA出力のため、表示された項目を確認してください。');return;}
      const saved=result.saved;
      if(!saved?.id)throw new Error("保存結果を確認できませんでした。履歴を確認してください。");
      if (saved.id) {
        await recordOrWarn(saved.docType,'saved',[{code:'saved',field:'document'}],saved.id);
        setHistory(h=>[saved,...h.filter(x=>x.id!==saved.id)]);
      }
      setDocStates(s=>({...s,[editTarget.msgId]:{ ...s[editTarget.msgId], doc:saved, saved:Boolean(saved.id), saving:false }}));
      setMsgs(m=>m.map(msg=>msg.id===editTarget.msgId?{...msg,parseResult:null,doc:saved,text:(saved.docType||"書類")+"を保存しました ✓"}:msg));
      setEditTarget(null);
      if(pendingParse?.msgId===editTarget.msgId)setPendingParse(null);
      await refreshMasters();
    } catch (e) { await recordOrWarn(prepared.docType,'save_error',[failureEvent(e)]);alert("編集保存エラー: " + e.message); }
  };

  const handleQuickSavePrint = async (msgId,doc) => {
    if(quickSaveLocks.current.has(msgId)||isEmployeePreview())return;
    quickSaveLocks.current.add(msgId);
    setDocStates(s=>({...s,[msgId]:{...s[msgId],saving:true}}));
    let saved;
    try {
      const result=await saveValidatedDocument(doc,customers,products,d=>db.saveDocument(d,user),{salesDraft:true});
      if(result.validationError)throw new Error(result.validationError);
      if(result.issues)throw new Error(result.issues.map(x=>x.message).join('\n'));
      saved=result.saved;
      if(!saved?.id)throw new Error('保存結果を確認できませんでした。履歴を確認してください。');
      setDocStates(s=>({...s,[msgId]:{...s[msgId],doc:saved,saved:true,saving:false}}));
      setHistory(h=>[saved,...h.filter(x=>x.id!==saved.id)]);
      setMsgs(m=>m.map(x=>x.id===msgId?{...x,doc:saved,text:'保存しました ✓'}:x));
      await recordOrWarn(saved.docType,'saved',[{code:'saved',field:'document'}],saved.id);
      await refreshMasters();
    } catch(e) {
      await recordOrWarn(doc.docType,'save_error',[failureEvent(e)]);
      alert('保存エラー: '+e.message);
      setDocStates(s=>({...s,[msgId]:{...s[msgId],saving:false}}));
    } finally { quickSaveLocks.current.delete(msgId); }
    if(saved?.id)try { await generateAndDownloadPDF(saved,co); } catch(e) { alert('書類は保存済みですが、PDFを作成できませんでした: '+e.message); }
  };

  return <div className="sales-view" style={{ display:"flex", flexDirection:"column", height:"100%" }}>
    <div className="sales-toolbar" style={{ padding:"8px 16px", borderBottom:"1px solid #f0f0f0", display:"flex", gap:8 }}>
      <button type="button" className="workspace-button is-primary" onClick={()=>setShowDirect(true)}>直接作成</button>
      <span style={{ fontSize:11, color:"#9ca3af", alignSelf:"center" }}>または下のチャットでAI作成</span>
    </div>
    <div ref={threadRef} className="sales-thread" style={{ flex:1, overflowY:"auto", padding:"14px 18px", display:"flex", flexDirection:"column", gap:10 }}>
      {msgs.map((msg,i)=>{
        const isUser = msg.role==="user";
        const ds = msg.id ? docStates[msg.id] : null;
        const curDoc = ds?.doc || msg.doc;
        return <div key={i} style={{ display:"flex", flexDirection:"column", alignItems:isUser?"flex-end":"flex-start" }}>
          <div style={{ maxWidth:"78%", background:isUser?N:"#f3f4f6", color:isUser?"#fff":"#111", borderRadius:isUser?"12px 12px 3px 12px":"12px 12px 12px 3px", padding:"9px 13px", fontSize:13, lineHeight:1.6, whiteSpace:"pre-wrap" }}>{msg.text}</div>
          {curDoc&&<DocCard doc={curDoc} co={co}
            onEdit={()=>setEditTarget({ msgId:msg.id, doc:curDoc })}
            onSavePrint={()=>handleQuickSavePrint(msg.id,curDoc)}
            onPrint={()=>generateAndDownloadPDF(curDoc,co).catch(e=>alert('書類は保存済みですが、PDFを作成できませんでした: '+e.message))}
            saved={ds?.saved||false} saving={ds?.saving||false}
          />}
          {msg.parseResult&&<ParseReviewCard result={msg.parseResult}
            onEdit={!loading&&pendingParse?.msgId===msg.id ? ()=>setEditTarget({msgId:msg.id,doc:msg.parseResult.doc}) : null}
            onCancel={()=>{setPendingParse(null);setMsgs(m=>m.map(x=>x.id===msg.id?{...x,text:"作成を中止しました。",parseResult:null}:x));}}/>}
        </div>;
      })}
      {loading&&<WorkspaceNotice>書類の入力内容を確認中…</WorkspaceNotice>}
    </div>
    {msgs.length<=1&&<div className="sales-suggestions" style={{ padding:"0 18px 8px", display:"flex", gap:6, flexWrap:"wrap" }}>
      {SUGG.map((s,i)=><button key={i} onClick={()=>send(s)} style={{ padding:"5px 11px", background:"#f3f4f6", border:"1px solid #e5e7eb", borderRadius:16, fontSize:11, cursor:"pointer", color:"#374151", fontFamily:"inherit" }}>{s}</button>)}
    </div>}
    <div className="sales-composer" style={{ padding:"10px 18px", borderTop:"1px solid #f0f0f0" }}>
      <div style={{ display:"flex", gap:8, alignItems:"flex-end" }}>
        <textarea aria-label="メッセージ" value={input} onChange={e=>setInput(e.target.value)}
          onKeyDown={e=>{ if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing&&e.keyCode!==229){ e.preventDefault(); send(input); } }}
          placeholder={window.innerWidth<=600 ? "取引先・商品・数量を入力" : "例：5/5 サンプル商店 真河豚ドレス30×1,700円 税込 納品書（Shift+Enterで改行）"}
          style={{ flex:1, padding:"9px 11px", border:"1px solid #e5e7eb", borderRadius:8, fontSize:13, fontFamily:"inherit", outline:"none", resize:"none", minHeight:42, maxHeight:110, lineHeight:1.5 }}
          rows={1} onInput={e=>{ e.target.style.height="auto"; e.target.style.height=Math.min(e.target.scrollHeight,110)+"px"; }}
        />
        <button onClick={()=>send(input)} disabled={!input.trim()||loading}
          style={{ padding:"9px 14px", background:N, color:"#fff", border:"none", borderRadius:8, cursor:"pointer", fontSize:13, fontFamily:"inherit", height:42, opacity:(!input.trim()||loading)?0.5:1 }}>送信 ↑</button>
      </div>
    </div>
    {editTarget&&<DocEditModal history={history} chatDraft={!editTarget.doc.id} doc={editTarget.doc} co={co} products={products} customers={customers} setProducts={setProducts} setCustomers={setCustomers} onClose={()=>setEditTarget(null)} onSave={handleEditSave}/>}
    {showDirect&&<DirectDocForm co={co} products={products} customers={customers} history={history} setHistory={setHistory} setProducts={setProducts} setCustomers={setCustomers} user={user} onClose={()=>setShowDirect(false)}/>}
  </div>;
}

function HistoryView({ history, setHistory, co, products, setProducts, customers, setCustomers, user, role, initialStatus="active", previewMode=false, loading=false, loadError="" }) {
  const [voidTarget,setVoidTarget]=useState(null);
  const [cashSourceBusy,setCashSourceBusy]=useState(false);
  const [batchBusy,setBatchBusy]=useState(false);
  const batchLock=useRef(false);
  const [statusFilter,setStatusFilter]=useState(initialStatus==="pca"||initialStatus==="taxReview"?"active":initialStatus);
  const [advanced,setAdvanced]=useState(false);
  const [extra,setExtra]=useState(()=>({...noFilters,issue:initialStatus==="pca"?"pca":initialStatus==="taxReview"?"review":""}));
  const [sel, setSel] = useState(null);
  const [q, setQ] = useState("");
  const [editTarget, setEditTarget] = useState(null);
  const [typeFilter, setTypeFilter] = useState("全て");
  const [customerFilter, setCustomerFilter] = useState("");
  const [checked, setChecked] = useState({});
  const [batchMode, setBatchMode] = useState(false);
  const [batchModal, setBatchModal] = useState(false);
  const [batchDueDate, setBatchDueDate] = useState("");
  const [batchBank, setBatchBank] = useState(co.bankA||"");
  const [bulkDownloading, setBulkDownloading] = useState(false);
  const [batchResult,setBatchResult]=useState(null);
  const [pcaFromMonth, setPcaFromMonth] = useState(tod().slice(0, 7));
  const [pcaToMonth, setPcaToMonth] = useState(tod().slice(0, 7));
  const [taxRates,setTaxRates]=useState([]);
  const [notice,setNotice]=useState(null);
  const [detailNotice,setDetailNotice]=useState(null);
  const [filterOpen,setFilterOpen]=useState(false);
  const [exportOpen,setExportOpen]=useState(false);
  const [pdfBusy,setPdfBusy]=useState(false);
  const announce = (text,tone='error')=>setNotice({text,tone});
  const announceDetail = (text,tone='error')=>setDetailNotice({text,tone,docId:sel?.id});
  const openDetail = doc=>{
    setDetailNotice(null);
    setSel(doc);
    setTaxRates(viewFor(doc).items.map(item=>Number(item.taxRate)||0));
  };
  async function downloadDetailPdf() {
    if (pdfBusy) return;
    setPdfBusy(true);
    setDetailNotice(null);
    try {
      await generateAndDownloadPDF(sel,co);
      announceDetail('PDFを出力しました。','success');
    } catch (error) {
      announceDetail('PDFを出力できませんでした。'+error.message);
    } finally {
      setPdfBusy(false);
    }
  }
  useEffect(()=>{
    if(!sel)return;
    const latest=(history||[]).find(doc=>doc.id===sel.id);
    if(!latest){setSel(null);return;}
    if(latest.updatedAt!==sel.updatedAt){setSel(latest);setTaxRates((latest.items||[]).map(i=>Number(i.taxRate)||0));}
  },[history,sel]);
  const index=useMemo(()=>documentIndex(history,products,pcaFromMonth,pcaToMonth),
    [history,products,pcaFromMonth,pcaToMonth]);
  const byDoc=useMemo(()=>new Map(index.map(row=>[row.doc,row])),[index]);
  const staff=useMemo(()=>[...new Set(history.map(d=>d.savedBy||d.savedByEmail).filter(Boolean))].sort(),[history]);
  const viewFor = doc => byDoc.get(doc)?.view || historyDocumentView(doc);
  const canBill = doc => isBillable(doc) && !viewFor(doc).issue;
  const excludedLegacyDocument = sel?.docNo === "DEL-9102950006";
  const selectedView = sel ? viewFor(sel) : null;
  const amountLabel = view => view.total == null ? "\u8981\u78ba\u8a8d" : fm(view.total) + "\u5186";
  const cashSources = role==='admin' && !previewMode && sel?.docType==='請求書' &&
    sel.stockManaged===false && !sel.voidedAt && !selectedView.issue && Array.isArray(sel.sourceIds) && sel.sourceIds.length>1
    ? sel.sourceIds.map(id=>history.find(doc=>doc.id===id))
      .filter(source=>source?.convertedTo===sel.id && !source.voidedAt && !source.cashPaidRecordedAt)
    : [];

  async function excludeCashSource(source) {
    const invoice = sel;
    if (cashSourceBusy || !cashSources.includes(source)) return;
    const remaining = selectedView.items.filter(item=>item.sourceDocumentId!==source.id);
    if (!remaining.length || remaining.length===selectedView.items.length) {
      alert('請求書と元の納品書の明細を確認してください。');
      return;
    }
    const total = calcTax(remaining).total;
    if (!window.confirm(
      `${source.date} ${source.docNo} を現金受領済みとして請求対象から外します。\n` +
      `請求額 ${fm(selectedView.total)} 円 → ${fm(total)} 円\n` +
      '納品書と在庫記録はそのまま残ります。現金の受領を確認しましたか？'
    )) return;
    setCashSourceBusy(true);
    try {
      const updated = await db.excludeCashPaidSource(invoice,source.id,total);
      setHistory(history=>history.map(doc=>{
        if (doc.id===updated.id) return updated;
        if (doc.id===source.id) return {...doc,convertedTo:null,convertedAt:null,cashPaidRecordedAt:updated.updatedAt};
        return doc;
      }));
      announceDetail('請求対象から外しました。','success');
      try { setHistory(await db.getDocuments()); }
      catch { announceDetail('請求書は保存済みです。最新情報を取得できませんでした。','warning'); }
    } catch (error) {
      announceDetail('請求対象から外せませんでした: '+error.message);
    } finally {
      setCashSourceBusy(false);
    }
  }

  const filt = useMemo(()=>filterHistory(index,{status:statusFilter,type:typeFilter,customer:customerFilter,query:q,extra}),
    [index,statusFilter,typeFilter,customerFilter,q,extra]);
  const totalToday = (history||[]).filter(h=>h.savedAt?.slice(0,10)===tod()).length;
  const checkedList = filt.filter(h=>checked[h.id] && canBill(h));
  const bulkDocs = filt.filter(h=>!h.voidedAt&&(h.docType==="請求書"||h.docType==="領収書"));
  const checkedCustomers = [...new Set(checkedList.map(h=>h.customer))];
  const customerOptions = [...new Set((history||[]).map(h=>h.customer).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ja'));
  const selectable = filt.filter(canBill);
  const allVisibleSelected = selectable.length>0 && selectable.every(h=>checked[h.id]);
  const toggleVisible = () => setChecked(c=>{
    const next={...c};
    selectable.forEach(h=>{if(allVisibleSelected)delete next[h.id];else next[h.id]=true;});
    return next;
  });
  const toggleCheck = (id, e) => { e.stopPropagation(); setChecked(c=>({...c,[id]:!c[id]})); };
  const clearCheck = () => setChecked({});

  const downloadAllBillingDetails = async () => {
    if(previewMode){announce('スタッフ画面の確認中は出力できません。');return;}
    if (bulkDocs.length===0 || bulkDownloading) return;
    const needsReview = bulkDocs.filter(d=>viewFor(d).issue);
    if (needsReview.length) {
      announce('税区分・金額要確認: '+needsReview.map(d=>d.docNo).join(', ')+'。原票の確認後にCSVを出力してください。','warning');
      return;
    }
    setBulkDownloading(true);
    try {
      downloadDocumentsCSV(bulkDocs);
      announce("明細CSVを出力しました。","success");
    } catch(e) {
      announce("明細CSVを出力できませんでした。 " + e.message);
    } finally {
      setBulkDownloading(false);
    }
  };

  // A completed invoice must never be reissued just to recover its PDF or refresh the list.
  const recoverBatch = async (doc, step) => {
    if(batchLock.current || previewMode)return;
    batchLock.current=true; setBatchBusy(true);
    try {
      if(step==='pdf') {
        const current=history.find(item=>item.id===doc.id);
        if(!current || current.voidedAt || current.updatedAt!==doc.updatedAt)
          throw new Error("書類が変更されました。発行履歴で最新の内容を確認してください。");
        await generateAndDownloadPDF(current,co);
      }
      else setHistory(await db.getDocuments());
      setBatchResult(prev=>prev && {...prev,[step]:null});
    } catch(e) {
      setBatchResult(prev=>prev && {...prev,[step]:e.message || '再試行してください。'});
    } finally {batchLock.current=false;setBatchBusy(false);}
  };



  const batchToInvoice = async () => {
    if (previewMode||checkedList.length===0||batchLock.current) return;
    if (checkedList.some(d=>d.docType!=="納品書")) { alert("納品書だけを選択してください"); return; }
    if (checkedCustomers.length>1) { alert("同じ取引先の納品書のみ選択してください"); return; }
    const customer = checkedCustomers[0];
    const allItems = checkedList
      .sort((a,b)=>a.date>b.date?1:-1)
      .flatMap(dn=>(dn.items||[]).map(it=>({...it, date:it.date||dn.date})));
    const inv = { docType:"請求書", date:tod(), customer,
      subject:combineInvoiceSubjects(checkedList.map(d=>d.subject)),
      dueDate:batchDueDate, bank:batchBank, items:allItems };
    const validationError = validateDocument(inv);
    if (validationError) { await recordOrWarn('請求書','validation_error',[validationEvent(validationError)]);alert(validationError); return; }
    const issues=pcaInputIssues(inv,customers,products);
    if(issues.length){await recordOrWarn('請求書','validation_error',issues);alert('PCA出力のため、表示された項目を確認してください。');return;}
    batchLock.current=true;setBatchBusy(true);
    try {
      let saved;
      try {
        saved = await db.invoiceDeliveryNotes(checkedList.map(d=>d.id),inv);
      } catch(e) {
        await recordOrWarn('請求書','save_error',[failureEvent(e)]);
        alert(e.message+'　結果が不明な場合は発行履歴を確認してください。');
        return;
      }
      clearCheck(); setBatchMode(false); setBatchModal(false);
      // Mark the source rows immediately, even if the follow-up read fails.
      const sources=new Set(saved.sourceIds?.length ? saved.sourceIds : checkedList.map(d=>d.id));
      setHistory(prev=>[saved,...prev.filter(d=>d.id!==saved.id).map(d=>
        sources.has(d.id) ? {...d,convertedTo:saved.id} : d)]);
      const result={doc:saved,history:null,pdf:null};
      if(!saved._duplicate) await recordOrWarn('請求書','saved',[{code:'saved',field:'document'}],saved.id);
      try { setHistory(await db.getDocuments()); }
      catch(e) { result.history=e.message || '再読込してください。'; }
      if(!saved._duplicate) {
        try { await generateAndDownloadPDF(saved,co); }
        catch(e) { result.pdf=e.message || '再出力してください。'; }
      }
      setBatchResult(result);
    } finally {batchLock.current=false;setBatchBusy(false);}
  };

  const asDraft = (src,type=src.docType) => ({...src,docType:type,id:undefined,docNo:undefined,
    updatedAt:undefined,date:tod(),voidedAt:null,convertedTo:null,sourceIds:[],taxSummary:null,
    stockManaged:undefined,inventoryMode:undefined,items:(src.items||[]).map(({sourceDocumentId,sourceDocNo,...it})=>({...it,date:tod()}))});
  const convertDoc = async (fromDoc,toType) => {
    if(viewFor(fromDoc).issue) {alert(viewFor(fromDoc).issue);return;}
    try {
      if(fromDoc.docType==="\u7d0d\u54c1\u66f8"&&toType==="\u8acb\u6c42\u66f8") {
        const inv={...fromDoc,docType:'請求書',date:tod(),items:(fromDoc.items||[]).map(item=>({...item,date:item.date||fromDoc.date}))};
        const error=validateDocument(inv);
        if(error){await recordOrWarn('請求書','validation_error',[validationEvent(error)]);alert(error);return;}
        const issues=pcaInputIssues(inv,customers,products);
        if(issues.length){await recordOrWarn('請求書','validation_error',issues);alert('PCA出力のため、表示された項目を確認してください。');return;}
        const saved=await db.invoiceDeliveryNotes([fromDoc.id],{date:tod(),bank:co.bankA||""});
        if(!saved._duplicate)await recordOrWarn('請求書','saved',[{code:'saved',field:'document'}],saved.id);
        setHistory(await db.getDocuments());setSel(saved);
      } else {setEditTarget(asDraft(fromDoc,toType));setSel(null);}
    } catch(e){await recordOrWarn(toType,'save_error',[failureEvent(e)]);alert(e.message);}
  };
  const copyDoc = src => {if(viewFor(src).issue){alert(viewFor(src).issue);return;}if(previewMode)return;
    setEditTarget({...repeatDraft(src,tod()),repeatFrom:src.docNo||"過去の書類"});setSel(null);};
  const repairTax = async () => {
    try {
      const preview=taxCorrectionPreview(sel,taxRates);
      const lines=preview.changes.map(c=>`${c.name}: ${c.from}% → ${c.to}%`).join('\n');
      if(!window.confirm(`${sel.docNo} の税率修正をこの明細だけに適用し、監査記録を残しますか？\n${lines}\n修正後の税込合計 ¥${fm(preview.summary.total)} / 消費税 ¥${fm(preview.summary.tax)}\n元の税率は監査履歴に保存されます。`))return;
      await db.repairLegacyTax(sel.id,sel.updatedAt,taxRates.map(Number));
      const refreshed=await db.getDocuments();setHistory(refreshed);setSel(refreshed.find(d=>d.id===sel.id)||null);
    } catch(e) { alert(e.message); }
  };
  const reissueLegacyPdf = () => {
    try {
      const gross=window.prompt('原票の税込合計金額（円）を入力してください');if(gross===null)return;
      const tax=window.prompt('原票の消費税額（円）を入力してください');if(tax===null)return;
      const rates=taxRates.map(Number);
      const preview=confirmLegacyPdfAmounts(sel,{gross,tax,rates},true);
      if(!window.confirm(`${sel.docNo}\n税込合計 ¥${fm(preview.taxSummary.total)} / 消費税 ¥${fm(preview.taxSummary.tax)}\nこの内容を確認済みPDFとして再発行しますか？`))return;
      generateAndDownloadPDF(preview,co);
    } catch(e) { alert(e.message); }
  };

  const detailActions = sel && <div className="history-detail-actions">
    {(isBillable(sel)||(!sel.voidedAt&&!sel.convertedTo&&sel.docType==="見積書"))&&<button type="button" className="workspace-button" disabled={Boolean(selectedView.issue)} onClick={()=>convertDoc(sel,"請求書")}>請求書に変換</button>}
    {!sel.voidedAt&&sel.docType==="見積書"&&<button type="button" className="workspace-button" disabled={Boolean(selectedView.issue)} onClick={()=>convertDoc(sel,"納品書")}>納品書に変換</button>}
    <button type="button" className="workspace-button" disabled={previewMode||Boolean(selectedView.issue)} onClick={()=>copyDoc(sel)}>コピー作成（当日）</button>
    <button type="button" className="workspace-button is-danger" disabled={Boolean(sel.voidedAt||sel.convertedTo)} onClick={()=>{setVoidTarget(sel);setSel(null);}}>取消</button>
    <button type="button" className="workspace-button" disabled={Boolean(sel.voidedAt||sel.convertedTo||selectedView.issue)} onClick={()=>{setEditTarget(sel);setSel(null);}}>編集</button>
    <button type="button" className="workspace-button is-primary" disabled={pdfBusy||Boolean(sel.voidedAt||selectedView.issue)} onClick={downloadDetailPdf}>{pdfBusy?"PDF作成中…":"PDFを出力"}</button>
  </div>;

  const extraCount=Object.values(extra).filter(Boolean).length;
  const filterCount = Number(Boolean(customerFilter)) + Number(typeFilter!=="全て") + Number(statusFilter!=="active");
  const reviewCount = filt.filter(doc=>viewFor(doc).issue).length;
  const resetFilters = ()=>{
    setQ("");setCustomerFilter("");setTypeFilter("全て");setStatusFilter("active");setExtra(noFilters);clearCheck();
  };

  return <div className="history-workspace">
    <section className="history-list" aria-label="書類一覧" aria-busy={loading}>
      <div className="history-toolbar">
        <input className="workspace-input history-search" type="search" aria-label="書類を検索"
          placeholder="取引先・書類番号・品名・件名" value={q}
          onChange={e=>{setQ(e.target.value);clearCheck();}}/>
        <button type="button" className="workspace-button history-filter-toggle" aria-expanded={filterOpen}
          aria-controls="history-filter-fields" onClick={()=>{setFilterOpen(open=>!open);setAdvanced(false);}}>
          <WorkspaceIcon name="filter"/>絞り込み{filterCount>0&&<span className="workspace-count">{filterCount}</span>}
        </button>
        <div id="history-filter-fields" className={`history-filters${filterOpen?' is-open':''}`}>
          <select aria-label="取引先で絞り込み" className="workspace-input" value={customerFilter}
            onChange={e=>{setCustomerFilter(e.target.value);clearCheck();}}>
            <option value="">全ての取引先</option>{customerOptions.map(name=><option key={name} value={name}>{name}</option>)}
          </select>
          <select aria-label="書類種別" className="workspace-input" value={typeFilter}
            onChange={e=>{setTypeFilter(e.target.value);clearCheck();}}>
            <option>全て</option><option>納品書</option><option>請求書</option><option>領収書</option><option>見積書</option>
          </select>
          <select aria-label="状態" className="workspace-input" value={statusFilter}
            onChange={e=>{setStatusFilter(e.target.value);clearCheck();}}>
            <option value="active">有効な書類</option><option value="billable">未請求の納品書</option>
            <option value="review">在庫要確認</option>
            <option value="voided">取消済みのみ</option><option value="converted">変換済みのみ</option>
            <option value="all">取消・変換済みを含む</option>
          </select>
        </div>
      </div>
      {advanced&&<HistoryFilters extra={extra} staff={staff} fromMonth={pcaFromMonth} toMonth={pcaToMonth}
        onChange={value=>{setExtra(value);clearCheck();}}/>}
      <div className="history-actions">
        <WorkspaceButton aria-expanded={advanced} aria-controls="history-advanced"
          onClick={()=>{setAdvanced(!advanced);setFilterOpen(false);setExportOpen(false);}}>
          詳細条件{extraCount>0&&` (${extraCount})`}
        </WorkspaceButton>
        {(extraCount>0||filterCount>0||q)&&<WorkspaceButton onClick={resetFilters}>全解除</WorkspaceButton>}
        <span className="history-result-count">{filt.length}件表示
          {extra.issue&&<strong className="issue-filter">{extra.issue==="review"?"税区分・金額要確認":
            (extra.issue==="pca"?"領収書 PCA要確認":"領収金額不一致")+" "+pcaFromMonth+(pcaFromMonth===pcaToMonth?"":" ～ "+pcaToMonth)}</strong>}
          <span>／ 本日{totalToday}件</span></span>
        <button type="button" className="workspace-button" aria-pressed={batchMode} disabled={previewMode||batchBusy||!!batchResult?.history}
          onClick={()=>{setBatchMode(mode=>!mode);clearCheck();}}>
          <WorkspaceIcon name="check"/>{batchMode?"選択を終了":"複数選択"}
        </button>
        <button type="button" className="workspace-button" aria-expanded={exportOpen} aria-controls="history-export"
          onClick={()=>{setExportOpen(open=>!open);setAdvanced(false);}}>
          <WorkspaceIcon name="download"/>出力
        </button>
      </div>
      {exportOpen&&<section id="history-export" className="history-export" aria-label="書類データの出力">
        <div className="history-export-section">
          <strong>明細CSV（一覧の絞り込みを適用）</strong>
          <button type="button" className="workspace-button" onClick={downloadAllBillingDetails}
            disabled={previewMode||loading||batchBusy||!!loadError||!!batchResult?.history||!bulkDocs.length||bulkDownloading}>
            {bulkDownloading?"CSV作成中…":`請求書・領収書（${bulkDocs.length}件）`}
          </button>
        </div>
        <div className="history-export-section">
          <strong>PCA仕訳（指定期間・読込済みの全取引先）</strong>
          <div className="history-export-period">
            <input aria-label="PCA売上出力の開始月" className="workspace-input" type="month" value={pcaFromMonth} onChange={e=>{setPcaFromMonth(e.target.value);clearCheck();}}/>
            <span>〜</span>
            <input aria-label="PCA売上出力の終了月" className="workspace-input" type="month" value={pcaToMonth} onChange={e=>{setPcaToMonth(e.target.value);clearCheck();}}/>
          </div>
          <p>一覧の絞り込みは反映されません。請求書は明細日付、領収書は書類日付が対象です。</p>
          {previewMode ? <p>スタッフ画面の確認中は出力できません。</p>
            : loading || loadError || batchResult?.history || batchBusy
              ? <p role="status">{loading||batchBusy?'更新中…':'最新の発行履歴を再読込してください。'}</p>
              : <PcaExportPreview history={history} customers={customers} products={products}
                  from={pcaFromMonth} to={pcaToMonth} announce={announce}/>}
        </div>
      </section>}
      {batchResult&&<WorkspaceNotice tone={batchResult.history||batchResult.pdf?'warning':'success'}>
        <div>
          <strong>請求書 {batchResult.doc.docNo} {batchResult.doc._duplicate?'は発行済みです。重複作成を防ぎました。':'を発行しました。'}</strong>
          <div>{batchResult.doc.customer}　{batchResult.doc.items?.length}明細</div>
          {batchResult.history&&<div>履歴の更新に失敗しました。{batchResult.history}
            <WorkspaceButton disabled={batchBusy} onClick={()=>recoverBatch(batchResult.doc,'history')}>履歴を再読込</WorkspaceButton>
          </div>}
          {batchResult.pdf&&<div>PDFを作成できませんでした。{batchResult.pdf}
            <WorkspaceButton disabled={batchBusy} onClick={()=>recoverBatch(batchResult.doc,'pdf')}>PDFのみ再生成</WorkspaceButton>
          </div>}
        </div>
        {!batchResult.history&&<WorkspaceButton disabled={batchBusy} onClick={()=>setBatchResult(null)}>閉じる</WorkspaceButton>}
      </WorkspaceNotice>}
      {batchMode&&<div className="history-selection">
        <strong>{checkedList.length}件選択中</strong>
        <button type="button" className="workspace-button" onClick={toggleVisible} disabled={!selectable.length}>
          {allVisibleSelected?"表示中の選択解除":"表示中を一括選択"}（{selectable.length}件）
        </button>
        {checkedList.length>0&&<>
          <button type="button" className="workspace-button is-primary" onClick={()=>setBatchModal(true)}>請求書まとめ発行</button>
          <button type="button" className="workspace-button" onClick={clearCheck}>クリア</button>
          <span className={checkedCustomers.length>1?'history-warning':''}>{checkedCustomers.length===1
            ? checkedCustomers[0] : `取引先が混在しています（${checkedCustomers.join("・")}）`}</span>
        </>}
      </div>}
      {notice&&<WorkspaceNotice tone={notice.tone}><span>{notice.text}</span>
        <button type="button" className="workspace-icon-button" aria-label="通知を閉じる" onClick={()=>setNotice(null)}><WorkspaceIcon name="close"/></button>
      </WorkspaceNotice>}
      {reviewCount>0&&<WorkspaceNotice tone="warning">税区分・金額要確認 {reviewCount}件。対象の書類詳細で確認できます。</WorkspaceNotice>}
      <div className="history-scroll">
        {loading&&!history.length
          ? <div className="history-empty" role="status"><strong>書類を読み込み中…</strong><div className="history-skeleton" aria-hidden="true"/></div>
          : !filt.length
          ? <div className="history-empty">
              <strong>{loadError?"発行履歴を取得できませんでした":history.length?"条件に一致する書類がありません":"書類はまだありません"}</strong>
              {loadError?<button type="button" className="workspace-button" onClick={()=>window.location.reload()}>再読み込み</button>
                : history.length>0&&(q || filterCount>0 || extraCount>0)&&<button type="button" className="workspace-button" onClick={resetFilters}>検索・絞り込みを解除</button>}
            </div>
          : <table className="history-table" aria-label="発行履歴">
            <thead><tr>{batchMode&&<th scope="col" className="history-select-cell">選択</th>}
              <th scope="col">取引先・書類</th><th scope="col" className="history-date-cell">日付</th>
              <th scope="col" className="history-status-cell">状態</th><th scope="col" className="history-amount">金額</th>
            </tr></thead>
            <tbody>{filt.map(doc=>{
              const view = viewFor(doc);
              const pcaIssue = byDoc.get(doc)?.pca;
              return <tr key={doc.id} className={checked[doc.id]||sel?.id===doc.id?'is-selected':undefined}
                onClick={batchMode?undefined:()=>openDetail(doc)}>
                {batchMode&&<td className="history-select-cell"><input type="checkbox" checked={Boolean(checked[doc.id])}
                  aria-label={`${doc.docNo} を選択`} disabled={!canBill(doc)} onChange={event=>toggleCheck(doc.id,event)}/></td>}
                <td className="history-identity">
                  <div className="history-title"><span className="history-kind">{doc.docType}</span>
                    {batchMode?<span>{doc.customer}</span>:<button type="button" className="history-open"
                      aria-label={`${doc.docNo} ${doc.customer} の詳細`} onClick={event=>{event.stopPropagation();openDetail(doc);}}>
                      {doc.customer}
                    </button>}
                  </div>
                  <div className="history-meta"><span>{doc.docNo}</span><span className="history-date-mobile">{doc.date}</span>
                    {doc.subject&&<span>{displayInvoiceSubject(doc)}</span>}</div>
                  <div className="history-status-mobile">{documentStatus(doc)}</div>
                  {!batchMode&&!previewMode&&!doc.voidedAt&&!view.issue&&
                    <button type="button" className="quick-copy" aria-label={`${doc.docNo} から新規作成`}
                      onClick={e=>{e.stopPropagation();copyDoc(doc);}}>コピー作成</button>}
                  {pcaIssue&&<div className="history-warning">PCA未出力：{pcaIssue}</div>}
                </td>
                <td className="history-date-cell">{doc.date}</td>
                <td className="history-status-cell">{documentStatus(doc)}</td>
                <td className="history-amount"><strong>{amountLabel(view)}</strong>
                  {view.issue&&<span className="history-warning">{view.total!=null?"保存額（参考）":view.label}</span>}
                  {doc.savedBy&&<span>{doc.savedBy}</span>}
                </td>
              </tr>;
            })}</tbody>
          </table>}
      </div>
    </section>
    {batchModal&&<Modal title={"📄 請求書まとめ発行 — " + checkedCustomers[0]} onClose={()=>{if(!batchBusy)setBatchModal(false);}}>
      <div style={{ fontSize:13, marginBottom:12, color:"#6b7280" }}>{"選択した納品書 " + checkedList.length + "件の品目をまとめて1枚の請求書に変換します。"}</div>
      <div style={{ marginBottom:12 }}>
        {checkedList.sort((a,b)=>a.date>b.date?1:-1).map(d=>{
          const tx={total:viewFor(d).total};
          return <div key={d.id} style={{ display:"flex", justifyContent:"space-between", padding:"5px 0", borderBottom:"1px solid #f3f4f6", fontSize:12 }}>
            <span>{d.date + " " + d.docNo}</span><span style={{ fontWeight:500 }}>{fm(tx.total) + "円"}</span>
          </div>;
        })}
        <div style={{ display:"flex", justifyContent:"space-between", padding:"8px 0", fontWeight:600, fontSize:14 }}>
          <span>合計（税率別に再計算）</span><span>{fm(calcTax(checkedList.flatMap(d=>d.items||[])).total) + "円"}</span>
        </div>
      </div>
      <Field label="支払期限"><input style={INP} type="date" value={batchDueDate} onChange={e=>setBatchDueDate(e.target.value)}/></Field>
      <Field label="振込先"><input style={INP} value={batchBank} onChange={e=>setBatchBank(e.target.value)}/></Field>
      <PcaReadiness doc={{docType:'請求書',date:tod(),customer:checkedCustomers[0],items:checkedList.flatMap(d=>(d.items||[]).map(it=>({...it,date:it.date||d.date})))}} customers={customers} products={products} onCustomersChange={setCustomers} onProductsChange={setProducts} onItemsChange={()=>{}}/>
      <div style={{ display:"flex", gap:8, marginTop:14 }}>
        <Btn disabled={batchBusy} onClick={()=>setBatchModal(false)} style={{ flex:1 }}>キャンセル</Btn>
        <Btn variant="primary" disabled={batchBusy} onClick={batchToInvoice} style={{ flex:1 }}>📄 請求書発行＋PDF生成</Btn>
      </div>
    </Modal>}
    {sel&&<DetailPanel title={sel.customer} onClose={()=>setSel(null)} footer={detailActions}>
      {detailNotice?.docId===sel.id&&<WorkspaceNotice tone={detailNotice.tone}>{detailNotice.text}</WorkspaceNotice>}
      <div className="history-detail-overview"><span className="history-kind">{sel.docType}</span><strong>{amountLabel(selectedView)}</strong>
        {selectedView.issue&&selectedView.total!=null&&<span className="history-warning">保存額（参考）</span>}</div>
      {[["書類番号",sel.docNo],["日付",sel.date],["入金期日",sel.dueDate],["件名",displayInvoiceSubject(sel)],["作成者",sel.savedBy]].map(([l,v])=>v?<div key={l} style={{ display:"flex", gap:8, padding:"5px 0", borderBottom:"1px solid #f3f4f6", fontSize:13 }}><span style={{ color:"#6b7280", minWidth:80 }}>{l}</span><span>{v}</span></div>:null)}
      <p className="history-detail-status">{documentStatus(sel)}{sel.voidReason ? ' / '+sel.voidReason : ''}</p>
      {Array.isArray(sel.sourceIds)&&sel.sourceIds.length>0&&<p style={{fontSize:12}}>{'\u5143\u306e\u7d0d\u54c1\u66f8: '}{sel.sourceIds.map(id=>history.find(d=>d.id===id)?.docNo||id).join(', ')}</p>}
      {cashSources.length>0&&<details style={{fontSize:13,marginBottom:10}}>
        <summary style={{cursor:'pointer'}}>現金受領済みの納品書を請求対象から外す</summary>
        {cashSources.map(source=><div key={source.id} style={{display:'flex',alignItems:'center',flexWrap:'wrap',gap:8,padding:'5px 0'}}>
          <span style={{flex:1}}>{source.date} {source.docNo} ・ {amountLabel(viewFor(source))}</span>
          <Btn small disabled={cashSourceBusy} onClick={()=>excludeCashSource(source)}>請求対象から外す</Btn>
        </div>)}
      </details>}
      {selectedView.items.map((it,i)=><div key={i} style={{ display:"flex", justifyContent:"space-between", fontSize:12, padding:"4px 0", borderBottom:"1px solid #f3f4f6" }}>
        <span>{(it.origin?it.origin+" ":"") + it.name + " × " + it.qty + it.unit}</span><span style={{ fontWeight:500 }}>{fm(it.amount) + "円"}</span>
      </div>)}
      {quantitySummary(selectedView.items)&&<div role="status" style={{fontSize:12,color:'#374151',marginTop:6}}>明細合計：{quantitySummary(selectedView.items)}</div>}
      {!selectedView.issue&&receiptAmountMismatch(sel)&&<div style={{ fontSize:11, color:"#b45309", background:"#fffbeb", border:"1px solid #fcd34d", borderRadius:6, padding:"6px 8px", marginTop:8 }}>⚠️ 明細合計と領収金額が不一致です。領収金額 ¥{fm(sel.amount)} を正とし、明細は参考扱いです。</div>}
      {selectedView.issue&&<div role="alert" className="history-detail-warning">
        <strong>{selectedView.label}</strong><p>{selectedView.issue}</p>
        <p>{"\u5143\u30c7\u30fc\u30bf\u306f\u81ea\u52d5\u4fee\u6b63\u3057\u307e\u305b\u3093\u3002\u7a0e\u7387\u306e\u4fee\u6b63\u306f\u7ba1\u7406\u8005\u304c\u539f\u7968\u78ba\u8a8d\u5f8c\u306b\u66f8\u985e\u5358\u4f4d\u3067\u78ba\u5b9a\u3067\u304d\u307e\u3059\u3002"}</p>
        <p>{"\u4fdd\u5b58\u6e08\u307f\u660e\u7d30\u306e\u7a0e\u7387: " + selectedView.items.map(i=>String(i.taxRate??"\u672a\u8a2d\u5b9a")).join(", ")}</p>
        {excludedLegacyDocument?<p>この書類は今回の修正対象外です。</p>:<>
          {selectedView.items.map((item,index)=><div key={index} style={{display:'flex',alignItems:'center',gap:8,padding:'4px 0'}}><span style={{flex:1}}>{item.name||`明細 ${index+1}`}</span><span>{String(item.taxRate??'未設定')}%</span><select aria-label={`${item.name||`明細 ${index+1}`} の確認税率`} value={taxRates[index]??''} onChange={e=>setTaxRates(r=>r.map((v,i)=>i===index?Number(e.target.value):v))}><option value="">原票確認後に選択</option>{![8,10].includes(Number(item.taxRate))&&<option value={Number(item.taxRate)||0} disabled>保存済み {String(item.taxRate??'未設定')}%</option>}<option value={8}>8%</option><option value={10}>10%</option></select></div>)}
          <p>原票で全明細の税率を確認してください。修正は1件ずつ保存され、過去データは監査履歴に残ります。</p>
          {role==='admin'&&<Btn variant="blue" onClick={repairTax}>税率を確認・この書類だけ修正</Btn>}
          <Btn variant="primary" onClick={reissueLegacyPdf}>原票確認後にPDF再発行</Btn>
        </>}
      </div>}
      <div style={{textAlign:"right",marginTop:8,fontSize:13}}>
        <div style={{color:"#6b7280"}}>{selectedView.tax==null ? "\u6d88\u8cbb\u7a0e: \u672a\u78ba\u5b9a" : "\u6d88\u8cbb\u7a0e: " + fm(selectedView.tax) + "\u5186"}</div>
        <div style={{fontWeight:600,fontSize:15}}>{(selectedView.issue&&selectedView.total!=null ? "\u4fdd\u5b58\u984d\uff08\u53c2\u8003\uff09: " : "\u5408\u8a08: ") + amountLabel(selectedView)}</div>
      </div>
      {isBillable(sel)&&<PcaReadiness doc={{...sel,docType:'請求書',date:tod()}} customers={customers} products={products} onCustomersChange={setCustomers} onProductsChange={setProducts} onItemsChange={()=>{}}/>}
    </DetailPanel>}
    {voidTarget&&<VoidDocumentModal doc={voidTarget} onClose={()=>setVoidTarget(null)} onSubmit={async(reason,reverse)=>{await db.voidDocument(voidTarget.id,reason,reverse);setHistory(await db.getDocuments());setProducts(await db.getProducts());}}/>}
    {editTarget&&<DocEditModal history={history} doc={editTarget} co={co} products={products||[]} customers={customers} setProducts={setProducts} setCustomers={setCustomers} onClose={()=>setEditTarget(null)} onSave={async(nd)=>{
      const receiptItems = validItems(nd.items);
      const validationError = validateDocument({ ...nd, items: receiptItems });
      if (validationError) { alert(validationError); return; }
      const {repeatFrom,...documentFields}=nd;
      const normalized = normalizeReceiptForSave({ ...documentFields, items:receiptItems });
      try {
        const added=editTarget.id && editTarget.docType==='請求書' && editTarget.sourceIds?.length
          ? unrecordedShipmentIndexes(editTarget.items,normalized.items) : [];
        const removed=editTarget.id && editTarget.docType==='請求書' && editTarget.sourceIds?.length
          ? removedInvoiceSources(editTarget.items,normalized.items) : [];
        let updated;
        if(removed.length){
          if(added.length || removed.length!==1)throw new Error('重複明細は1件ずつ修正してください。');
          if(role!=='admin'||previewMode)throw new Error('重複明細の修正は管理者のみ実行できます。');
          const source=history.find(h=>h.id===removed[0]);
          if(!source || source.stockManaged!==false || source.items?.length!==1)throw new Error('元の納品書を確認してください。現金を受領済みの場合は請求書の詳細から「現金受領済みの納品書を請求対象から外す」を選んでください。');
          const line=source.items[0];
          if(!window.confirm(`${source.docNo} の ${line.name} ${line.qty}${line.unit||''} を重複として請求書から除き、元の納品書を取消します。\n取消履歴は残り、在庫は変更しません。\n原票を確認した上で実行しますか？`))return;
          updated=await db.removeDuplicateInvoiceSource(editTarget.id,normalized,removed[0]);
        } else if(added.length){
          if(added.length!==1)throw new Error('追加できる未登録の出荷明細は一度に1件です。');
          if(role!=='admin'||previewMode)throw new Error('未登録の出荷追加は管理者のみ実行できます。');
          const line=normalized.items[added[0]], product=products.find(p=>p.id===line.productId);
          if(!product || !line.date)throw new Error('商品マスターと出荷日を選択してください。');
          const stock=Number(product.stock), quantity=Number(line.qty), after=stock-quantity;
          if(!Number.isFinite(stock)||!Number.isFinite(quantity))throw new Error('在庫・出荷数量を確認してください。');
          if(!window.confirm(`${line.date} ${line.name} ${quantity}${line.unit} の納品書を新規作成し、この請求書に追加します。\n在庫 ${stock} → ${after} ${line.unit}${after<0?'（マイナス在庫・要確認）':''}\n送料など他の編集内容も保存します。よろしいですか？`))return;
          updated=await db.appendMissingShipment(editTarget.id,normalized,added[0],stock,after<0);
        } else updated = editTarget.id ? await db.updateDocument(editTarget.id, normalized) : await db.saveDocument(normalized,user);
        await recordOrWarn(updated.docType,'saved',[{code:'saved',field:'document'}],updated.id);
        setEditTarget(null);
        setHistory(h=>[updated,...h.filter(x=>x.id!==updated.id)]);
        try { const [freshHistory,freshProducts]=await Promise.all([db.getDocuments(),db.getProducts()]);setHistory(freshHistory);setProducts(freshProducts); }
        catch { alert('書類は保存済みです。最新情報を取得できませんでした。画面を再読み込みしてください。'); }
      } catch (e) { await recordOrWarn(normalized.docType,'save_error',[failureEvent(e)]);alert("編集保存エラー: " + e.message); }
    }}/>}
  </div>;
}

function ProductsView({ products, setProducts, user, role, initialNegative=false, initialPending=false }) {
  const [m, setM] = useState(null);
  const [f, setF] = useState({});
  const [logs, setLogs] = useState([]);
  const [statusLogs,setStatusLogs]=useState([]);
  const [deletedHistory,setDeletedHistory]=useState([]);
  const [logProduct, setLogProduct] = useState(null);
  const [onlyNegative,setOnlyNegative]=useState(initialNegative);
  const [pendingOnly,setPendingOnly]=useState(initialPending);
  const [sortKey, setSortKey] = useState("code");
  const [sortDir, setSortDir] = useState(1);
  const [query,setQuery]=useState('');
  const [filters,setFilters]=useState({});
  const [stockMessage,setStockMessage]=useState(null);
  const [expandedProduct, setExpandedProduct] = useState(null);
  const columns = [
    ["code","コード"],["category","分類"],["name","商品名"],["origin","産地"],["unit","単位"],
    ["purchasePrice","仕入単価"],["price","販売単価"],["margin","利益率"],["taxRate","税率"],["stock","在庫"],
  ];
  const columnLabel = key=>columns.find(([name])=>name===key)?.[1];
  const [receiving, setReceiving] = useState({ qty:"", supplier:"", note:"" });
  const [adjustQty, setAdjustQty] = useState("");
  const [adjustReason,setAdjustReason]=useState("");
  const [stockBusy,setStockBusy]=useState(false);
  const [showArchived,setShowArchived]=useState(false);
  const [statusBusy,setStatusBusy]=useState(false);
  const stockLock=useRef(false);
  const categories = [...new Set(products.map(p=>p.category).filter(Boolean))].sort();
  const upd = (k,v) => setF(x=>({...x,[k]:v}));
  const updR = (k,v) => setReceiving(x=>({...x,[k]:v}));
  const selectCell = (key,value) => setFilters(prev=>toggleFilter(prev,key,value));
  const filterableCell = (key, value, children) => {
    const active = filters[key]===String(value??"");
    return <td role="cell" className={`product-cell product-${key}`} data-label={columnLabel(key)}>
      <button type="button" className="master-cell-filter" aria-pressed={active}
        title="この内容で絞り込み（再度選択して解除）" onClick={()=>selectCell(key,value)}>{children||"—"}</button>
    </td>;
  };
  const sort = (key) => { if(sortKey===key) setSortDir(d=>-d); else { setSortKey(key); setSortDir(1); } };
  const filtered = useMemo(()=>filterProducts(products,{query,filters,onlyNegative,showArchived,pendingOnly}),
    [products,query,filters,onlyNegative,showArchived,pendingOnly]);
  const sorted = useMemo(()=>sortMaster(filtered,sortKey,sortDir),[filtered,sortKey,sortDir]);
  const open = (p) => { setF(p||{ name:"", code:"", category:"", origin:"", unit:"kg", price:"", purchasePrice:"", taxRate:8, caseQty:"", qtyPerCase:"", stock:0, note:"" }); setM("edit"); };
  const openLogs = async p => {
    if(stockLock.current)return;
    stockLock.current=true;
    try {
      const [stockEvents,statusEvents]=await Promise.all([
        getStockLogs(p.id),role==='admin'?db.getProductStatusAudit(p.id):Promise.resolve([]),
      ]);
      setStockMessage(null);setReceiving({qty:"",supplier:"",note:""});
      setAdjustQty("");setAdjustReason("");setLogProduct(p);
      setLogs(stockEvents);setStatusLogs(statusEvents);setM("logs");
    } catch(e) { alert("在庫履歴の取得エラー: "+e.message); }
    finally { stockLock.current=false; }
  };
  const save = async () => {
    if (!f.name) { alert("商品名は必須です"); return; }
    try { await db.saveProduct(f); setProducts(await db.getProducts()); setM(null); }
    catch(e) { alert("保存エラー: " + e.message); }
  };
  const reviewProduct = async product => {
    if(statusBusy)return;
    if(!window.confirm(`${product.name} の商品情報を確認済みにします。現在庫は ${product.stock} ${product.unit||''} です。在庫数は変更されません。よろしいですか？`))return;
    try { setStatusBusy(true); await db.reviewPendingProduct(product.id); setProducts(await db.getProducts()); }
    catch(e) { alert('確認エラー: '+e.message); } finally { setStatusBusy(false); }
  };
  const changeStatus = async (product,archive) => {
    if(statusBusy)return;
    const reason=window.prompt(archive?'停用する理由を入力してください':'再開する理由を入力してください');
    if(reason===null)return;
    if(!reason.trim()){alert('理由を入力してください');return;}
    if(!window.confirm(`${product.name} を${archive?'停用':'再開'}します。現在庫 ${product.stock} ${product.unit||''} は変更されず、在庫・取引履歴も残ります。よろしいですか？`))return;
    try {setStatusBusy(true);await db.setProductArchived(product.id,archive,reason.trim(),Number(product.stock));setProducts(await db.getProducts());}
    catch(e) { alert('商品状態の変更エラー: ' + e.message); } finally {setStatusBusy(false);}
  };
  const deleteProduct = async product => {
    if(statusBusy)return;
    const reason=window.prompt('削除する理由を入力してください。削除は取り消せません。');
    if(reason===null)return;
    if(!reason.trim()){alert('削除理由を入力してください');return;}
    if(!window.confirm(`${product.name}（コード: ${product.code||'なし'}）を完全に削除します。\nこの商品の在庫 ${product.stock} ${product.unit||''} は商品一覧と在庫合計からなくなります。\n削除履歴と入出庫履歴は保存されます。よろしいですか？`))return;
    try {setStatusBusy(true);await db.deleteMisregisteredProduct(product.id,Number(product.stock),reason.trim());setProducts(current=>current.filter(p=>p.id!==product.id));try{setProducts(await db.getProducts());}catch{alert('商品は削除済みです。最新情報の取得に失敗しました。画面を再読み込みしてください。');}}
    catch(e){alert('削除エラー: '+e.message);}finally{setStatusBusy(false);}
  };
  const openDeletedHistory=async()=>{try{setDeletedHistory(await db.getDeletedProductHistory());setM('deletedHistory');}catch(e){alert('削除履歴を取得できません: '+e.message);}};
  const refreshStock = async (id, label) => {
    try {
      const [prods,events] = await Promise.all([db.getProducts(), getStockLogs(id)]);
      const updated = prods.find(p=>p.id===id);
      if (!updated) throw new Error("対象商品が見つかりません。");
      setProducts(prods); setLogProduct(updated); setLogs(events);
      setStockMessage({tone:"success",text:label+"しました。"});
    } catch(e) {
      setStockMessage({tone:"warning",label,text:label+"しました。再登録せず、在庫と履歴を再読込してください。 "+e.message});
    }
  };
  const changeStock = async action => {
    if(stockLock.current || !logProduct || (stockMessage?.label && action!=="refresh"))return;
    stockLock.current=true; setStockBusy(true);
    try {
      const {id,name}=logProduct;
      if(action==="refresh")return await refreshStock(id,stockMessage.label);
      const receive=action==="receive";
      const label=receive?"入庫を登録":"在庫を調整";
      const qty=Number(receive?receiving.qty:adjustQty);
      if(!Number.isFinite(qty) || (receive?qty<=0:!qty) || (!receive&&!adjustReason.trim())){
        setStockMessage({tone:"error",text:receive?"入庫数量は0より大きくしてください。":"調整数量と理由を入力してください。"});
        return;
      }
      let stock;
      try {
        stock=receive ? await receiveStock(id,name,qty,receiving.supplier,receiving.note,user?.id)
                      : await db.updateStock(id,qty,adjustReason);
      } catch(e) {
        setStockMessage({tone:"error",text:e.message+"　結果が不明な場合は履歴を確認してください。"});
        return;
      }
      if(receive)setReceiving({qty:"",supplier:"",note:""});
      else {setAdjustQty("");setAdjustReason("");}
      setLogProduct(prev=>({...prev,stock}));
      setProducts(prev=>prev.map(p=>p.id===id?{...p,stock}:p));
      await refreshStock(id,label);
    } finally { stockLock.current=false; setStockBusy(false); }
  };
  return <section className="master-view" aria-label="商品マスター一覧">
    <div className="master-toolbar">
      <span className="master-count">{filtered.length}件表示 <span>／ 全{products.length}件</span></span>
      <input type="search" className="workspace-input master-search" aria-label="商品を検索" placeholder="商品名・コード・産地・分類" value={query} onChange={e=>setQuery(e.target.value)}/>
      <select className="workspace-input" aria-label="商品分類" value={filters.category??"全て"} onChange={e=>{
        const value=e.target.value;
        setFilters(prev=>{const next={...prev};if(value==="全て")delete next.category;else next.category=value;return next;});
      }}>
        <option>全て</option>
        {filters.category===""&&<option value="">未設定</option>}
        {categories.map(category=><option key={category}>{category}</option>)}
      </select>
      <div className="product-mobile-sort">
        <select className="workspace-input" aria-label="商品の並び替え" value={sortKey} onChange={e=>sort(e.target.value)}>
          {columns.map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select>
        <button type="button" className="workspace-button" onClick={()=>sort(sortKey)}>
          {sortDir===1?"昇順 ↑":"降順 ↓"}
        </button>
      </div>
      <div className="master-toolbar-actions">
        {role==='admin'&&<button type="button" className="workspace-button" onClick={openDeletedHistory}>削除履歴</button>}
        <button type="button" className="workspace-button is-primary" onClick={()=>open(null)}>新規登録</button>
      </div>
    </div>
    <div className="master-filter-row">
      <label><input type="checkbox" checked={onlyNegative} onChange={e=>setOnlyNegative(e.target.checked)}/>マイナス在庫のみ</label>
      <label><input type="checkbox" checked={showArchived} onChange={e=>setShowArchived(e.target.checked)}/>停用商品を表示</label>
      {role==='admin'&&<label><input type="checkbox" checked={pendingOnly} onChange={e=>setPendingOnly(e.target.checked)}/>要確認商品のみ</label>}
      {Object.entries(filters).map(([key,value])=><WorkspaceButton className="master-chip" key={key}
        onClick={()=>selectCell(key,value)}>{columnLabel(key)}　{value||"未設定"} ×</WorkspaceButton>)}
      {(query||onlyNegative||showArchived||pendingOnly||Object.keys(filters).length>0)&&<WorkspaceButton
        onClick={()=>{setQuery("");setFilters({});setOnlyNegative(false);setShowArchived(false);setPendingOnly(false);}}>すべて解除</WorkspaceButton>}
    </div>
    {products.some(p=>p.archivedAt&&Number(p.stock)!==0)&&<WorkspaceNotice tone="warning">停用商品にも在庫が残っています。「停用商品を表示」で確認してください。</WorkspaceNotice>}
    {products.some(p=>p.pendingReview)&&<WorkspaceNotice tone="warning">自動登録された商品 {products.filter(p=>p.pendingReview).length} 件は管理者の確認が必要です。</WorkspaceNotice>}
    <div className="master-scroll">
      {sorted.length===0?<div className="history-empty" role="status">{products.length?"該当する商品がありません。":"商品はまだ登録されていません。"}</div>:
      <table className="master-table product-table" role="table" aria-label="商品一覧">
        <thead role="rowgroup"><tr role="row">
          {columns.map(([key,label])=><th key={key} role="columnheader" scope="col"
            aria-sort={key===sortKey?(sortDir===1?"ascending":"descending"):undefined}>
            <button type="button" className="master-sort" onClick={()=>sort(key)}>
              {label}{sortKey===key&&(sortDir===1?" ↑":" ↓")}
            </button>
          </th>)}
          <th role="columnheader" scope="col">操作</th>
        </tr></thead>
        <tbody role="rowgroup">
          {sorted.map(product=>{
            const margin = productMargin(product);
            const expanded = expandedProduct===product.id;
            return <tr key={product.id} role="row" className={expanded?"is-expanded":undefined}>
              {filterableCell("code",product.code,product.code)}
              {filterableCell("category",product.category,product.category)}
              {filterableCell("name",product.name,product.name)}
              {filterableCell("origin",product.origin,product.origin)}
              {filterableCell("unit",product.unit,product.unit)}
              <td role="cell" className="product-cell product-purchasePrice metric" data-label="仕入単価">{product.purchasePrice?fm(product.purchasePrice)+"円":"—"}</td>
              <td role="cell" className="product-cell product-price metric" data-label="販売単価">{product.price?fm(product.price)+"円":"—"}</td>
              <td role="cell" className={`product-cell product-margin metric${margin===null?"":margin<0?" is-negative":margin>=20?" is-profit":" is-low-margin"}`} data-label="利益率">{margin!==null ? margin+"%" : "—"}</td>
              {filterableCell("taxRate",product.taxRate,product.taxRate + "%")}
              <td role="cell" className={`product-cell product-stock metric${Number(product.stock)<0?" is-negative":""}`} data-label="在庫">{product.stock==null||product.stock===""?"—":fm(product.stock)}<span className="product-stock-unit"> {product.unit}</span></td>
              <td role="cell" className="product-actions">
                <button type="button" className="workspace-button product-expand" aria-expanded={expanded}
                  aria-label={`${product.code||product.name} の詳細・操作`} onClick={()=>setExpandedProduct(expanded?null:product.id)}>
                  {expanded?"詳細を閉じる":"詳細"}
                </button>
                <div className="master-row-actions">
                  <button type="button" className="workspace-button" onClick={()=>openLogs(product)}>履歴・入庫</button>
                  <button type="button" className="workspace-button" onClick={()=>open(product)}>編集</button>
                  {product.pendingReview&&<span className="history-warning">要確認</span>}
                  {product.pendingReview&&role==='admin'&&<button type="button" className="workspace-button" disabled={statusBusy} onClick={()=>reviewProduct(product)}>確認完了</button>}
                  {product.archivedAt&&<span>停用済み</span>}
                  {role==='admin'&&<button type="button" className="workspace-button" disabled={statusBusy} onClick={()=>changeStatus(product,!product.archivedAt)}>{product.archivedAt?'再開':'停用'}</button>}
                  {role==='admin'&&<button type="button" className="workspace-button is-danger" disabled={statusBusy} onClick={()=>deleteProduct(product)}>削除</button>}
                </div>
                {!expanded&&(product.archivedAt||product.pendingReview)&&<span className="product-compact-status history-warning">{product.archivedAt?'停用済み':'要確認'}</span>}
              </td>
            </tr>;
          })}
        </tbody>
      </table>}
    </div>
    {m==='deletedHistory'&&<Modal title="削除した商品の履歴" onClose={()=>setM(null)} maxW={640}>
      <p>最新100件を表示します。</p>{deletedHistory.length===0&&<p>削除履歴はありません。</p>}
      {deletedHistory.map(d=><div key={d.product_id} style={{borderBottom:'1px solid #e5e7eb',padding:'10px 0',fontSize:12}}><strong>{d.product_name}（{d.product_code||'コードなし'}）</strong><div>{new Date(d.deleted_at).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})} · {d.actor_email} · {d.reason}</div><div>削除時の在庫: {d.stock} {d.unit}</div><div>保存された入出庫履歴</div>{d.stock_events.map(e=><div key={e.id}>{new Date(e.created_at).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})} · {e.change} {d.unit} · {e.actor_email||'担当不明'} · {e.reason}</div>)}{d.status_events.map(e=><div key={e.id}>{new Date(e.created_at).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})} · {e.archived?'停用':'再開'} · {e.actor_email} · {e.reason}</div>)}</div>)}
    </Modal>}
    {m==="logs"&&logProduct&&<Modal title={"📦 履歴・入庫: " + logProduct.name} onClose={()=>{if(!stockLock.current)setM(null);}} maxW={540}>
      {stockMessage&&<WorkspaceNotice tone={stockMessage.tone}>
        <span>{stockMessage.text}</span>
        {stockMessage.label&&<WorkspaceButton disabled={stockBusy} onClick={()=>changeStock("refresh")}>再読込</WorkspaceButton>}
      </WorkspaceNotice>}
      {role==='admin'&&statusLogs.length>0&&<div style={{fontSize:12,marginBottom:12}}><strong>停用・再開履歴</strong>{statusLogs.map((event,i)=><div key={i} style={{padding:'4px 0'}}>{new Date(event.created_at).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})} · {event.archived?'停用':'再開'} · {event.actor_email} · {event.reason} · 在庫 {event.stock_at_change} {logProduct.unit}</div>)}</div>}
      <div style={{ marginBottom:12, display:"flex", justifyContent:"space-between" }}>
        <span style={{ fontSize:14 }}>{"現在庫: "}<strong style={{ fontSize:18, color:Number(logProduct.stock)<0?"#dc2626":"#111" }}>{fm(logProduct.stock) + " " + logProduct.unit}</strong></span>
      </div>
      <div style={{ background:"#f0fdf4", border:"1px solid #86efac", borderRadius:8, padding:12, marginBottom:14 }}>
        <div style={{ fontWeight:500, fontSize:13, marginBottom:8 }}>📥 入庫登録</div>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8, marginBottom:8 }}>
          <Field label="入庫数量 *"><input disabled={stockBusy} style={INP} type="number" value={receiving.qty} onChange={e=>updR("qty",e.target.value)} placeholder="例: 50"/></Field>
          <Field label="仕入先"><input disabled={stockBusy} style={INP} value={receiving.supplier} onChange={e=>updR("supplier",e.target.value)} placeholder="〇〇水産"/></Field>
        </div>
        <Field label="備考"><input disabled={stockBusy} style={INP} value={receiving.note} onChange={e=>updR("note",e.target.value)} placeholder="任意"/></Field>
        <Btn variant="green" disabled={stockBusy||!!stockMessage?.label} onClick={()=>changeStock("receive")} style={{ marginTop:8 }}>✅ 入庫確定</Btn>
      </div>
      <div style={{ fontWeight:500, fontSize:12, color:"#6b7280", marginBottom:6 }}>入出庫履歴</div>
      <div style={{ maxHeight:260, overflowY:"auto", border:"1px solid #f0f0f0", borderRadius:6 }}>
        {logs.length===0&&<div style={{ textAlign:"center", padding:20, color:"#9ca3af", fontSize:13 }}>履歴がありません</div>}
        {logs.map((log,i)=><div key={i} style={{ display:"flex", justifyContent:"space-between", padding:"7px 10px", borderBottom:"1px solid #f9f9f9", fontSize:12 }}>
          <div>
            <span style={{ color:log.change<0?"#dc2626":"#16a34a", fontWeight:600 }}>{(log.change>0?"+":"") + log.change + " " + logProduct.unit}</span>
            <span style={{ color:"#9ca3af", marginLeft:8 }}>{log.reason}</span>
          </div>
          <span style={{ color:"#9ca3af" }}>{log.created_at?.slice(0,16).replace("T"," ")}</span>
        </div>)}
      </div>
      <div style={{ marginTop:10 }}>
        <Field label="手動調整（±数量）">
          <div style={{ display:"flex", gap:8 }}>
            <input disabled={stockBusy} aria-label="調整理由" style={{...INP,flex:1}} value={adjustReason} onChange={e=>setAdjustReason(e.target.value)} placeholder="調整理由（必須）"/>
            <input disabled={stockBusy} id="adj-qty" type="number" value={adjustQty} onChange={e=>setAdjustQty(e.target.value)} placeholder="例: -5 または +10" style={{ ...INP, flex:1 }}/>
            <Btn small variant="primary" disabled={stockBusy||!!stockMessage?.label} onClick={()=>changeStock("adjust")}>調整</Btn>
          </div>
        </Field>
      </div>
    </Modal>}
    {m==="edit"&&<Modal title={f.id?"商品編集":"商品登録"} onClose={()=>setM(null)}>
      <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10 }}>
        <Field label="商品コード"><input style={INP} value={f.code||""} onChange={e=>upd("code",e.target.value)} placeholder="FG-001"/></Field>
        <Field label="分類">
          <input style={INP} list="product-category-list" value={f.category||""} onChange={e=>upd("category",e.target.value)} placeholder="ふぐ類 / アワビ など"/>
          <datalist id="product-category-list">{[...new Set([...categories,"ふぐ類","赤貝","サザエ","蛤","アサリ","アワビ","ホタテ","蟹類","あんこう","うなぎ"])].map(c=><option key={c} value={c}/>)}</datalist>
        </Field>
        <Field label="商品名 *"><input style={INP} value={f.name||""} onChange={e=>upd("name",e.target.value)} placeholder="韓国産養殖活アワビ"/></Field>
        <Field label="産地"><input style={INP} value={f.origin||""} onChange={e=>upd("origin",e.target.value)} placeholder="韓国産"/></Field>
        <Field label="単位"><input style={INP} value={f.unit||""} onChange={e=>upd("unit",e.target.value)} placeholder="kg"/></Field>
        <Field label="仕入単価（円）"><input style={INP} type="number" value={f.purchasePrice||""} onChange={e=>upd("purchasePrice",e.target.value)}/></Field>
        <Field label="販売単価（円）"><input style={INP} type="number" value={f.price||""} onChange={e=>upd("price",e.target.value)}/></Field>
        <Field label="税率"><select style={SEL} value={f.taxRate||8} onChange={e=>upd("taxRate",Number(e.target.value))}><option value={8}>8%（軽減税率）</option><option value={10}>10%（標準税率）</option></select></Field>
        <Field label="ケース入数"><input style={INP} type="number" value={f.qtyPerCase||""} onChange={e=>upd("qtyPerCase",e.target.value)}/></Field>
        <Field label="現在庫（在庫操作から変更）"><input style={{ ...INP, background:"#f3f4f6" }} type="number" value={f.stock||0} readOnly/></Field>
      </div>
      <Field label="備考"><input style={{ ...INP, marginTop:4 }} value={f.note||""} onChange={e=>upd("note",e.target.value)}/></Field>
      <div style={{ display:"flex", gap:8, marginTop:14, justifyContent:"flex-end" }}>
        <Btn onClick={()=>setM(null)}>キャンセル</Btn>
        <Btn variant="primary" onClick={save}>保存</Btn>
      </div>
    </Modal>}
  </section>;
}

function CustomersView({ customers, setCustomers, initialMissing=false }) {
  const [query,setQuery]=useState("");
  const [missingCode,setMissingCode]=useState(initialMissing);
  const [order,setOrder]=useState({key:null,direction:1});
  const customerColumns=[["code","コード"],["name","顧客名"],["addr","住所"],["contact","担当者"],["tel","電話"]];
  const sort=key=>setOrder(prev=>({key,direction:key&&prev.key===key?-prev.direction:1}));
  const visible=useMemo(()=>{
    const matches=masterSearch(query,["name","code","addr","contact","tel"]);
    const filtered=customers.filter(c=>(!missingCode||!String(c.code??"").trim())&&matches(c));
    return order.key ? sortMaster(filtered,order.key,order.direction) : filtered;
  },[customers,query,missingCode,order]);
  const [m, setM] = useState(null);
  const [f, setF] = useState({});
  const [notice,setNotice] = useState(null);
  const [formError,setFormError] = useState("");
  const [saving,setSaving] = useState(false);
  const upd = (k,v) => setF(x=>({...x,[k]:v}));
  const open = (c) => { setFormError("");setF(c||{ name:"", code:"", addr:"", contact:"", tel:"", bank:"", dueDays:30, note:"" }); setM("edit"); };
  const save = async () => {
    if (saving) return;
    if (!f.name) { setFormError("顧客名は必須です"); return; }
    setSaving(true);
    setFormError("");
    try {
      await db.saveCustomer(f);
      setM(null);
      try {
        setCustomers(await db.getCustomers());
        setNotice({tone:"success",text:"顧客情報を保存しました。"});
      } catch {
        setNotice({tone:"warning",text:"顧客情報は保存済みです。最新の一覧を表示するには再読み込みしてください。"});
      }
    } catch (error) {
      setFormError("顧客情報を保存できませんでした。 "+error.message);
    } finally { setSaving(false); }
  };
  const del = async (id) => {
    if (!confirm("削除しますか？")) return;
    try {
      await db.deleteCustomer(id);
      setCustomers(current=>current.filter(c=>c.id!==id));
      setNotice({tone:"success",text:"顧客情報を削除しました。"});
    } catch (error) {
      setNotice({tone:"error",text:"顧客情報を削除できませんでした。 "+error.message});
    }
  };
  return <section className="master-view" aria-label="顧客マスター一覧">
    <div className="master-toolbar">
      <span className="master-count">{visible.length}件表示 <span>／ 全{customers.length}件</span></span>
      <input className="workspace-input master-search" type="search" aria-label="顧客を検索" placeholder="顧客名・コード・電話・住所・担当者" value={query} onChange={e=>setQuery(e.target.value)}/>
      <label><input type="checkbox" checked={missingCode} onChange={e=>setMissingCode(e.target.checked)}/> PCAコード未設定のみ</label>
      <div className="product-mobile-sort">
        <select className="workspace-input" aria-label="顧客の並び替え" value={order.key||""} onChange={e=>sort(e.target.value)}>
          <option value="">標準</option>
          {customerColumns.map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select>
        <WorkspaceButton disabled={!order.key} onClick={()=>sort(order.key)}>{order.direction===1?"昇順 ↑":"降順 ↓"}</WorkspaceButton>
      </div>
      <button type="button" className="workspace-button is-primary" onClick={()=>open(null)}>新規登録</button>
    </div>
    {notice&&<WorkspaceNotice tone={notice.tone}>{notice.text}
      <button type="button" className="workspace-icon-button" aria-label="通知を閉じる" onClick={()=>setNotice(null)}><WorkspaceIcon name="close"/></button>
    </WorkspaceNotice>}
    <div className="master-scroll">
      {!visible.length?<div className="history-empty" role="status">{customers.length?"該当する顧客がありません。":"顧客はまだ登録されていません。"}</div>:
      <table className="master-table customer-table" role="table" aria-label="顧客一覧">
        <thead role="rowgroup"><tr role="row">
          {customerColumns.map(([key,label])=><th key={key} role="columnheader" scope="col"
            aria-sort={key===order.key?(order.direction===1?"ascending":"descending"):undefined}>
            <button type="button" className="master-sort" onClick={()=>sort(key)}>{label}{key===order.key&&(order.direction===1?" ↑":" ↓")}</button>
          </th>)}
          <th role="columnheader" scope="col">操作</th>
        </tr></thead>
        <tbody role="rowgroup">
          {visible.map(customer=><tr key={customer.id} role="row">
            <td role="cell" className="customer-code"><span>コード</span>{customer.code||"—"}</td>
            <td role="cell" className="customer-name">{customer.name}</td>
            <td role="cell" className="customer-address"><span>住所</span>{customer.addr||"—"}</td>
            <td role="cell" className="customer-contact"><span>担当者</span>{customer.contact||"—"}</td>
            <td role="cell" className="customer-tel"><span>電話</span>{customer.tel||"—"}</td>
            <td role="cell" className="customer-actions">
              <div className="master-row-actions">
                <button type="button" className="workspace-button" onClick={()=>open(customer)}>編集</button>
                <button type="button" className="workspace-button is-danger" onClick={()=>del(customer.id)}>削除</button>
              </div>
            </td>
          </tr>)}
        </tbody>
      </table>}
    </div>
    {m==="edit"&&<Modal title={f.id?"顧客編集":"顧客登録"} onClose={()=>setM(null)}>
      {formError&&<WorkspaceNotice tone="error">{formError}</WorkspaceNotice>}
      <div className="document-form-grid" style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10 }}>
        <Field label="顧客コード"><input style={INP} value={f.code||""} onChange={e=>upd("code",e.target.value)} placeholder="C001"/></Field>
        <Field label="顧客名 *"><input style={INP} value={f.name||""} onChange={e=>upd("name",e.target.value)} placeholder="サンプル商店"/></Field>
        <Field label="住所"><input style={INP} value={f.addr||""} onChange={e=>upd("addr",e.target.value)}/></Field>
        <Field label="担当者"><input style={INP} value={f.contact||""} onChange={e=>upd("contact",e.target.value)}/></Field>
        <Field label="TEL"><input style={INP} value={f.tel||""} onChange={e=>upd("tel",e.target.value)}/></Field>
        <Field label="支払いサイト（日）"><input style={INP} type="number" value={f.dueDays||30} onChange={e=>upd("dueDays",e.target.value)}/></Field>
      </div>
      <Field label="振込先（請求書デフォルト）"><input style={{ ...INP, marginTop:4 }} value={f.bank||""} onChange={e=>upd("bank",e.target.value)}/></Field>
      <Field label="備考"><input style={{ ...INP, marginTop:4 }} value={f.note||""} onChange={e=>upd("note",e.target.value)}/></Field>
      <div style={{ display:"flex", gap:8, marginTop:14, justifyContent:"flex-end" }}>
        <Btn onClick={()=>setM(null)}>キャンセル</Btn>
        <button type="button" className="workspace-button is-primary" onClick={save} disabled={saving}>{saving?"保存中…":"保存"}</button>
      </div>
    </Modal>}
  </section>;
}

function SealUploader({ label, value, onChange }) {
  const ref = useRef(null);
  const [error,setError] = useState("");
  const handleFile = event=>{
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    if (file.size > 2*1024*1024) {
      setError("2MB以下の画像を選択してください。");
      return;
    }
    const reader = new FileReader();
    reader.onload = ()=>onChange(reader.result);
    reader.onerror = ()=>setError("画像を読み込めませんでした。");
    reader.readAsDataURL(file);
  };
  return <div className="settings-upload">
    <strong>{label}</strong>
    <div className="settings-upload-row">
      <div className="settings-upload-preview">{value?<img src={value} alt={label}/>:<span>未設定</span>}</div>
      <div className="settings-upload-controls">
        <input ref={ref} hidden type="file" accept="image/png,image/jpeg,image/gif" aria-label={label+"の画像"} onChange={handleFile}/>
        <WorkspaceButton aria-label={label+"の画像を選択"} onClick={()=>ref.current?.click()}>画像を選択</WorkspaceButton>
        {value&&<WorkspaceButton variant="danger" aria-label={label+"の画像を削除"} onClick={()=>{setError("");onChange("");}}>削除</WorkspaceButton>}
        <span>PNG・JPEG・GIF、2MB以下</span>
      </div>
    </div>
    {error&&<WorkspaceNotice tone="error">{error}</WorkspaceNotice>}
  </div>;
}

function SettingsView({ co, setCo }) {
  const [draft,setDraft] = useState(()=>({...co}));
  const [saving,setSaving] = useState(false);
  const [feedback,setFeedback] = useState(null);
  const update = (key,value)=>setDraft(current=>({...current,[key]:value}));
  const save = async()=>{
    if (saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      await db.saveCompany(draft);
      setCo(draft);
      setFeedback({tone:"success",text:"会社設定を保存しました。"});
    } catch (error) {
      setFeedback({tone:"error",text:"会社設定を保存できませんでした。 "+error.message});
    } finally { setSaving(false); }
  };
  const field = (label,key,wide=false,options={})=><WorkspaceField label={label} className={wide?"is-wide":undefined}>
    <input className="workspace-input" {...options} value={draft[key]||""} onChange={event=>update(key,event.target.value)}/>
  </WorkspaceField>;

  return <section className="settings-screen" aria-label="会社・設定" aria-busy={saving}>
    <div className="workspace-page settings-body">
      <fieldset className="settings-fields" disabled={saving}>
        <WorkspaceSection title="会社情報" description="発行書類に表示する自社情報を管理します。">
          <div className="settings-grid">
            {field("会社名","name")}
            {field("担当者名","manager")}
            {field("住所","addr",true)}
            {field("電話番号","tel",false,{type:"tel"})}
            {field("FAX","fax",false,{type:"tel"})}
            {field("適格請求書登録番号","regNo")}
          </div>
        </WorkspaceSection>
        <WorkspaceSection title="振込先と管理者">
          <div className="settings-grid settings-banks">
            {field("振込先A（主）","bankA")}
            {field("振込先B（副）","bankB")}
            {field("管理者メール（カンマ区切り）","adminEmails",true)}
          </div>
          <p className="workspace-secondary-copy">管理者は全員の発行履歴と明細CSVを閲覧できます。一般スタッフは自分の作成分のみです。</p>
        </WorkspaceSection>
        <WorkspaceSection title="ロゴと印鑑" description="ロゴはサイドバー、社印と担当印はPDFに表示されます。印鑑画像は会社設定に保存されます。">
          <div className="settings-upload-grid">
            <SealUploader label="会社ロゴ" value={draft.logoImg||""} onChange={value=>update("logoImg",value)}/>
            <SealUploader label="社印（丸印・角印）" value={draft.sealImg||""} onChange={value=>update("sealImg",value)}/>
            <SealUploader label="担当者印" value={draft.personSealImg||""} onChange={value=>update("personSealImg",value)}/>
          </div>
        </WorkspaceSection>
      </fieldset>
    </div>
    <footer className="settings-footer">
      {feedback&&<WorkspaceNotice tone={feedback.tone}>{feedback.text}</WorkspaceNotice>}
      <WorkspaceButton variant="primary" onClick={save} disabled={saving}>{saving?"保存中…":"会社設定を保存"}</WorkspaceButton>
    </footer>
  </section>;
}

function LoginScreen({ onSignIn }) {
  const [loading,setLoading] = useState(false);
  const [error,setError] = useState(false);
  const signIn = async()=>{
    if(loading)return;
    setLoading(true);
    setError(false);
    try { await onSignIn(); }
    catch { setError(true); }
    finally { setLoading(false); }
  };
  return <main className="workspace-theme workspace-login">
    <section className="workspace-login-box" aria-labelledby="login-title">
      <div className="workspace-login-brand"><span className="workspace-brand-mark" aria-hidden="true">大</span><strong>DAISHO</strong></div>
      <h1 id="login-title">業務書類システム</h1>
      <p>Googleアカウントでログインしてください。初回はオーナーの承認が必要です。</p>
      {error&&<WorkspaceNotice tone="error">Googleでログインできませんでした。もう一度お試しください。</WorkspaceNotice>}
      <WorkspaceButton className="workspace-google-login" onClick={signIn} disabled={loading} aria-busy={loading}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18"><path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844c-.209 1.125-.843 2.078-1.796 2.717v2.258h2.908c1.702-1.567 2.684-3.875 2.684-6.615z"/><path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z"/><path fill="#FBBC05" d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332z"/><path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z"/></svg>
        {loading?"Googleに接続中…":"Googleでログイン"}
      </WorkspaceButton>
    </section>
  </main>;
}

export default function App() {
  const [session, setSession] = useState(null);
  const [appLoading, setAppLoading] = useState(true);
  useEffect(()=>{
    supabase.auth.getSession().then(({ data:{ session }, error })=>{ if (error) console.error(error); setSession(session); setAppLoading(false); }).catch((error)=>{ console.error(error); setAppLoading(false); });
    const { data:{ subscription } } = supabase.auth.onAuthStateChange((_e,s)=>{
      if(!s)setEmployeePreview(null);
      setSession(s);
    });
    return ()=>subscription.unsubscribe();
  }, []);


  if(appLoading)return <main className="workspace-theme workspace-login"><p role="status">読み込み中…</p></main>;
  if(!session)return <LoginScreen onSignIn={signInWithGoogle}/>;
  return <LoginGate session={session} key={session.user.id}/>;
}

function LoginGate({session}) {
  const [access,setAccess]=useState(null);
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    let active=true,checking=false;
    async function check(){
      if(checking)return;
      checking=true;
      try{
        const role=await db.getUserRole();
        const owner=role==='admin' && await db.isLoginOwner();
        if(active)setAccess({role,owner});
      }catch{if(active)setAccess({role:'error'});}
      finally{checking=false;}
    }
    check();
    const timer=setInterval(check,30000);
    window.addEventListener('focus',check);
    return ()=>{active=false;clearInterval(timer);window.removeEventListener('focus',check);};
  },[retry,session.access_token]);
  if(!access)return <main className="workspace-theme workspace-login"><p role="status">利用権限を確認中…</p></main>;
  const {role,owner}=access;
  if(role==='admin'||role==='employee')return <BusinessApp session={session} role={role} owner={owner} key={role}/>;
  return <main className="workspace-theme workspace-login">
    <section className="workspace-login-box">
      <strong>DAISHO</strong>
      <h1>{role==='pending'?'ログイン承認待ち':role==='blocked'?'利用停止中':'利用権限を確認できませんでした'}</h1>
      <p style={{overflowWrap:'anywhere'}}>{session.user.email}</p>
      <p>{role==='pending'?'オーナーの承認後に利用できます。承認状況は自動で更新されます。':role==='blocked'?'オーナーにお問い合わせください。':'接続を確認して再試行してください。'}</p>
      <WorkspaceButton onClick={()=>setRetry(n=>n+1)}>承認状況を確認</WorkspaceButton>
      <WorkspaceButton onClick={()=>supabase.auth.signOut()}>ログアウト</WorkspaceButton>
    </section>
  </main>;
}

function BusinessApp({session,role,owner}) {
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [companyState, setCompanyState] = useState(null);
  const [products, setProducts] = useState([]);
  const [customers, setCustomers] = useState([]);
  const stocktakeGuard=useRef(null);
  const mayLeaveStocktake=()=>!stocktakeGuard.current || stocktakeGuard.current();
  const [tab, setTab] = useState(()=>initialTab(window.innerWidth));
  const [masterTab,setMasterTab]=useState("customers");
  const [routeFilter,setRouteFilter]=useState("");
  const [loadError,setLoadError]=useState("");

  const [previewUser,setPreviewUser]=useState(null);
  const [previewUsers,setPreviewUsers]=useState(null);
  const [previewError,setPreviewError]=useState('');
  const [sideOpen, setSideOpen] = useState(window.innerWidth > 600);
  const userId = session?.user?.id;

  useEffect(()=>{
    if (!userId) return;
    let active = true;
    db.getCompany().then(company=>{
      if (active) setCompanyState({ userId, company, error:false });
    }).catch(()=>{
      if (active) setCompanyState({ userId, company:null, error:true });
    });
    return ()=>{ active = false; };
  }, [userId]);

  useEffect(()=>{
    if (!session) return;
    let active=true;
    setHistoryLoading(true);
    (async()=>{
      try {
        const [docs, prods, custs] = await Promise.all([db.getDocuments(), db.getProducts(), db.getCustomers()]);
        if(!active)return;
        setHistory(docs||[]);
        setProducts(prods||[]);
        setCustomers(custs||[]);

        setLoadError("");
      } catch(e) { if(active)setLoadError(e.message); }
      finally { if(active)setHistoryLoading(false); }
    })();
    return ()=>{active=false;};
  }, [session,previewUser]);

  useEffect(()=>{
    if (!session) return;
    let active=true;
    let refreshing=false;
    let lastRefreshAt=Date.now();
    const refreshHistory=async()=>{
      if(!active||refreshing||Date.now()-lastRefreshAt<3000)return;
      refreshing=true;
      lastRefreshAt=Date.now();
      try{
        const [docs,prods]=await Promise.all([db.getDocuments(),db.getProducts()]);
        if(active){setHistory(docs||[]);setProducts(prods||[]);setLoadError("");}
      }catch(e){if(active)setLoadError(e.message);}
      finally{refreshing=false;}
    };
    const refreshWhenVisible=()=>{if(document.visibilityState==="visible")void refreshHistory();};
    window.addEventListener("focus",refreshWhenVisible);
    document.addEventListener("visibilitychange",refreshWhenVisible);
    return()=>{
      active=false;
      window.removeEventListener("focus",refreshWhenVisible);
      document.removeEventListener("visibilitychange",refreshWhenVisible);
    };
  }, [session,previewUser]);

  useEffect(()=>()=>setEmployeePreview(null),[]);
  useEffect(()=>{if(!session){setEmployeePreview(null);setPreviewUser(null);}},[session]);

  useEffect(()=>{ const h=()=>setSideOpen(window.innerWidth>600); window.addEventListener("resize",h); return()=>window.removeEventListener("resize",h); },[]);

  if (companyState?.userId !== userId) return <main className="workspace-theme workspace-login"><p role="status">会社設定を読み込み中…</p></main>;
  if (companyState.error) return <main className="workspace-theme workspace-login">
    <div className="workspace-login-box">
      <WorkspaceNotice tone="error">会社設定を取得できませんでした。</WorkspaceNotice>
      <WorkspaceButton onClick={()=>window.location.reload()}>再読み込み</WorkspaceButton>
    </div>
  </main>;

  const co = companyState.company || {};
  const setCo = company => setCompanyState(current=>current?.userId===userId ? {...current,company} : current);
  const user = session.user;
  const name = user.user_metadata?.full_name || user.email;
  const avatar = user.user_metadata?.avatar_url
    ? <img src={user.user_metadata.avatar_url} style={{ width:28, height:28, borderRadius:"50%" }} alt="avatar"/>
    : <div style={{ width:28, height:28, borderRadius:"50%", background:"rgba(37,99,235,0.5)", display:"flex", alignItems:"center", justifyContent:"center", color:"#fff", fontSize:12, fontWeight:600 }}>{name.charAt(0)}</div>;

  const visibleHistory=previewUser?history.filter(h=>h.createdBy===previewUser.user_id):history;
  const effectiveRole=previewUser?'employee':role;
  const startPreview=person=>{if(!mayLeaveStocktake())return;setEmployeePreview(person.user_id);setPreviewUser(person);setPreviewUsers(null);setRouteFilter('');setMasterTab('customers');setTab(initialTab(window.innerWidth));};
  const endPreview=()=>{setEmployeePreview(null);setPreviewUser(null);setRouteFilter('');setMasterTab('customers');};
  const showPreviewPicker=async()=>{try{setPreviewError('');setPreviewUsers((await db.listUsers()).filter(u=>u.role==='employee'));}catch(e){setPreviewError(e.message);}};
  const todayCount = (visibleHistory||[]).filter(h=>h.savedAt?.slice(0,10)===tod()).length;
  const tabs = [
    ["home","今日の業務"],["chat","販売"],["history","請求・発行履歴"],
    ["products","在庫・商品"],...(effectiveRole==="admin"?[["stocktake","月末棚卸"]]:[]),["operations","在庫・入金連携"],["masters","マスター・設定"],...(owner&&!previewUser?[["approvals","ログイン承認"]]:[]),
  ];
  const titles = {chat:"書類作成（AI・直接入力）",history:"請求・発行履歴",products:"商品マスター",
    customers:"顧客マスター",settings:"設定",operations:"在庫・入金連携"};
  const activeTitle = titles[tab] || tabs.find(([id])=>id===tab)?.[1];

  return <div className="app-shell workspace-shell workspace-theme">
    <a className="workspace-skip" href="#workspace-main">本文へ移動</a>
    <aside id="app-navigation" className={`app-sidebar workspace-sidebar${sideOpen?" is-open":""}`}>
      <div className="workspace-brand">
        {sideOpen&&co.logoImg
          ? <img src={co.logoImg} alt="会社ロゴ"/>
          : <span className="workspace-brand-mark" aria-hidden="true">大</span>}
        {sideOpen&&<div><strong>DAISHO</strong><span>業務書類システム</span></div>}
      </div>
      {sideOpen&&<div className="workspace-profile">
        {avatar}
        <div><strong>{name}</strong><span>{user.email}</span></div>
      </div>}
      <nav className="workspace-nav" aria-label="業務メニュー">
        {tabs.map(([id,label])=><button key={id} type="button" title={sideOpen?undefined:label}
          aria-label={label} aria-current={tab===id?"page":undefined}
          onClick={()=>{if(tab!==id&&!mayLeaveStocktake())return;setRouteFilter("");setTab(id);if(window.innerWidth<=600)setSideOpen(false);}}>
          <WorkspaceIcon name={id}/>
          {sideOpen&&<span>{label}</span>}
          {sideOpen&&id==="history"&&todayCount>0&&<span className="workspace-count">{todayCount}</span>}
        </button>)}
      </nav>
      <div className="workspace-sidebar-footer">
        <button type="button" className="workspace-button" aria-label="ログアウト" onClick={()=>mayLeaveStocktake()&&supabase.auth.signOut()}>
          {sideOpen?"ログアウト":"→"}
        </button>
        {sideOpen&&<div className="workspace-build" title={"ビルド日時(UTC): " + __BUILD_TIME__}>
          {"v" + __APP_VERSION__ + " · " + __GIT_COMMIT__}<br/>{__BUILD_TIME__ + " UTC"}
        </div>}
      </div>
    </aside>
    {sideOpen&&<button className="mobile-backdrop" aria-label="メニューを閉じる" onClick={()=>setSideOpen(false)}/>}
    <main id="workspace-main" className="app-main workspace-main" tabIndex={-1}>
      <div className="workspace-header">
        <button type="button" className="workspace-icon-button" aria-label={sideOpen?"メニューを閉じる":"メニューを開く"}
          aria-expanded={sideOpen} aria-controls="app-navigation" onClick={()=>setSideOpen(open=>!open)}>
          <WorkspaceIcon name="menu"/>
        </button>
        <h1>{activeTitle}</h1>
        {role==='admin'&&!previewUser&&<button type="button" className="workspace-button workspace-preview-action" onClick={showPreviewPicker}>
          スタッフ画面<span>を確認</span>
        </button>}
      </div>
      {previewError&&<WorkspaceNotice tone="error">スタッフ一覧を取得できませんでした。 {previewError}</WorkspaceNotice>}
      {previewUsers&&<div className="workspace-preview-picker">
        <WorkspaceField label="確認するスタッフ">
          <select className="workspace-input" defaultValue="" disabled={!previewUsers.length}
            onChange={event=>{const selected=previewUsers.find(person=>person.user_id===event.target.value);if(selected)startPreview(selected);}}>
            <option value="">選択してください</option>
            {previewUsers.map(person=><option key={person.user_id} value={person.user_id}>{person.email}</option>)}
          </select>
        </WorkspaceField>
        <WorkspaceButton onClick={()=>setPreviewUsers(null)}>閉じる</WorkspaceButton>
        {!previewUsers.length&&<p className="workspace-secondary-copy" role="status">スタッフが登録されていません。</p>}
      </div>}
      {previewUser&&<WorkspaceNotice tone="warning">
        <span>スタッフ画面の確認：{previewUser.email}（読み取り専用・実際の権限は変更されません）</span>
        <WorkspaceButton className="workspace-preview-exit" onClick={endPreview}>管理者に戻る</WorkspaceButton>
      </WorkspaceNotice>}
      {loadError&&<WorkspaceNotice tone="error"><span>データを取得できませんでした。 {loadError}</span><WorkspaceButton className="workspace-reload" onClick={()=>window.location.reload()}>再読み込み</WorkspaceButton></WorkspaceNotice>}
      {!companyState.company&&<WorkspaceNotice tone="warning">会社情報が未登録です。管理者が「マスター・設定 → 会社・設定」で登録してください。</WorkspaceNotice>}
      <div className="workspace-content">
        {tab==="home"&&<HomeDashboard customers={customers} role={effectiveRole} history={visibleHistory} products={products} loading={historyLoading} loadError={loadError} onNavigate={(tab,filter="")=>{if(tab==="masters")setMasterTab("customers");setRouteFilter(filter);setTab(tab);}}/>}
        {tab==="masters"&&<div className="workspace-master-page">
          <nav aria-label="マスター・設定メニュー" className="workspace-master-nav">
            <WorkspaceButton aria-pressed={masterTab==='customers'} onClick={()=>setMasterTab('customers')}>顧客マスター</WorkspaceButton>
            {effectiveRole==='admin'&&<>
              <WorkspaceButton aria-pressed={masterTab==='settings'} onClick={()=>setMasterTab('settings')}>会社・設定</WorkspaceButton>
              <WorkspaceButton aria-pressed={masterTab==='events'} onClick={()=>setMasterTab('events')}>入力・エラー記録</WorkspaceButton>
            </>}
          </nav>
          <div className="workspace-master-content">
            {masterTab==='customers'?<CustomersView key={routeFilter} initialMissing={routeFilter==="missingCode"} customers={customers} setCustomers={setCustomers}/>
              :effectiveRole==='admin'?(masterTab==='events'?<InputEventsPanel db={db}/>:<SettingsView co={co} setCo={setCo}/>)
              :<WorkspaceNotice tone="warning">管理者権限が必要です。</WorkspaceNotice>}
          </div>
        </div>}


        {tab==="chat"&&<ChatView key={previewUser?.user_id||'admin'} co={co} products={products} customers={customers} history={visibleHistory} setHistory={setHistory} setProducts={setProducts} setCustomers={setCustomers} user={user}/>}
        {tab==="history"&&<HistoryErrorBoundary key={(previewUser?.user_id||'admin')+(routeFilter||"active")} onHome={()=>setTab("home")}><HistoryView loading={historyLoading} loadError={loadError} initialStatus={routeFilter||"active"} history={visibleHistory} setHistory={setHistory} co={co} products={products} setProducts={setProducts} customers={customers} setCustomers={setCustomers} user={user} role={effectiveRole} previewMode={!!previewUser}/></HistoryErrorBoundary>}
        {tab==="operations"&&<OperationsView key={previewUser?.user_id||'admin'} db={db} products={products} documents={visibleHistory} role={effectiveRole} onDocumentsRefresh={async()=>setHistory(await db.getDocuments())}/>}
        {tab==="approvals"&&owner&&!previewUser&&<LoginApprovals db={db} ownerId={userId}/>}
        {tab==="stocktake"&&effectiveRole==="admin"&&<Stocktake guard={stocktakeGuard} db={db} setProducts={setProducts}/>}
        {tab==="products"&&<ProductsView key={routeFilter} initialPending={routeFilter==="pending"} initialNegative={routeFilter==="negative"} products={products} setProducts={setProducts} user={user} role={effectiveRole}/>}
        {tab==="customers"&&<CustomersView customers={customers} setCustomers={setCustomers}/>}
        {tab==="settings"&&<SettingsView co={co} setCo={setCo}/>}
      </div>
    </main>
  </div>;
}
