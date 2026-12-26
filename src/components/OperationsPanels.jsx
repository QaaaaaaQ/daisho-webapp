import {showPayments,operationsTitle,inventoryAlerts} from '../lib/workspace-operations.js';
import {localDate} from '../lib/domain.js';
import { useEffect, useMemo, useState, useRef } from 'react';
import { reconciliationFiles, invoiceDetails } from '../lib/reconciliation.js';
import { WorkspaceNotice } from './WorkspaceUI.jsx';

function downloadCsv(name, content) { const a=document.createElement('a');const url=URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8'}));a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),500); }

export function OperationsView({db,products,documents,role,onDocumentsRefresh,previewMode=false,sourceBlocked=false}) {
  const [inventory,setInventory]=useState({locations:[],lots:[],reservations:[]});
  const [payments,setPayments]=useState([]);

  const [locationId,setLocationId]=useState('');const [docId,setDocId]=useState('');const [lot,setLot]=useState({});
  const [paymentId,setPaymentId]=useState('');const [invoiceId,setInvoiceId]=useState('');const [allocation,setAllocation]=useState('');
  const [newPayment,setNewPayment]=useState({date:new Date().toLocaleDateString('sv-SE'),payer:'',amount:'',reference:''});
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState(null);
  const [loading,setLoading]=useState(true);
  const [readError,setReadError]=useState('');
  const admin=role==='admin';
  const lock=useRef(false);
  const retryButton=useRef(null);
  const sequence=useRef(0);
  useEffect(()=>{
    if(readError&&!loading&&!busy)retryButton.current?.focus();
  },[readError,loading,busy]);
  const [committed,setCommitted]=useState(false);
  const blocked=busy||loading||!!readError||sourceBlocked||previewMode;
  async function load(refreshDocuments=false) {
    const request=++sequence.current;
    setLoading(true);
    try {
      const [snapshot,entries]=await Promise.all([
        db.getInventory(),showPayments?db.getPayments():[],refreshDocuments?onDocumentsRefresh():null
      ]);
      if(request!==sequence.current)return false;
      setInventory(snapshot);
      setPayments(entries);
      setLocationId(current=>snapshot.locations.some(l=>l.id===current)?current:snapshot.locations[0]?.id||'');
      setReadError('');
      setCommitted(false);
      return true;
    } catch(error) {
      if(request!==sequence.current)return false;
      setReadError(error.message||'データを取得できませんでした。');
      return false;
    } finally {if(request===sequence.current)setLoading(false);}
  }
  useEffect(()=>{void load();return ()=>{sequence.current++;};},[]);
  async function retryRead(){
    if(lock.current)return;
    lock.current=true;
    try {if(await load(true))setMessage(null);}
    finally {lock.current=false;}
  }
  const files=useMemo(()=>{
    try{return reconciliationFiles(payments);}
    catch(error){return {error:error.message};}
  },[payments]);
  const invoices=documents.filter(d=>d.docType==='請求書'&&!d.voidedAt);
  const availableDocuments=useMemo(()=>documents.filter(d=>d.docType==='納品書'&&d.inventoryMode==='reserve'&&!d.voidedAt),[documents]);
  const selectedDocument=availableDocuments.find(d=>d.id===docId);
  const canAllocate=payments.some(p=>p.id===paymentId)&&invoices.some(d=>d.id===invoiceId)&&Number(allocation)>0;
  const selectedReservations=inventory.reservations.filter(r=>r.document_id===docId);
  const hasActiveReservation=selectedReservations.some(r=>r.status==='reserved');
  const hasShippedReservation=selectedReservations.some(r=>r.status==='shipped');
  const outstanding=p=>Number(p.amount)-(p.payment_allocations||[]).reduce((sum,a)=>sum+Number(a.amount),0);
  async function action(section,run) {
    if(lock.current||blocked)return;
    lock.current=true;
    setBusy(true);
    setMessage(null);
    try {
      await run();
      // Server acknowledged the write. Retry only the reads, never the mutation.
      setCommitted(true);
      const refreshed=await load(section!=='payments');
      if(refreshed)setMessage({section,tone:'success',text:'処理が完了しました。'});
    } catch(error) {
      setMessage({section,tone:'error',text:error.message||'処理に失敗しました。'});
      if(!error.code||String(error.code).startsWith('FETCH'))
        setReadError('処理結果が不明です。再登録する前に最新の履歴を確認してください。');
    } finally {lock.current=false;setBusy(false);}
  }
  function download(name,content){
    if(blocked)return;
    try {downloadCsv(name,content());}
    catch(error){setMessage({section:'payments',tone:'error',text:error.message});}
  }
  const feedback = section=>message?.section===section&&<WorkspaceNotice tone={message.tone}>{message.text}</WorkspaceNotice>;
  const createLocation=()=>{const name=window.prompt('倉庫名');if(name)action("lots",()=>db.createInventoryLocation(name));};
  const createLot=()=>action("lots",async()=>{await db.createInventoryLot({...lot,locationId});setLot({});});
  const sections = [['reserve','予約・出庫'],['lots','ロット・入庫']];
  if(showPayments)sections.push(['payments','入金照合']);
  const today=localDate();
  const alerts=useMemo(()=>inventoryAlerts(products,inventory.lots,today),[products,inventory.lots,today]);
  return <div className="operations-view">
    <nav className="operations-jump" aria-label={operationsTitle+"の作業メニュー"}>
      {sections.map(([id,label])=><a key={id} className="workspace-button" href={'#operations-'+id} onClick={event=>{
        event.preventDefault();
        const target=document.getElementById('operations-'+id);
        target?.focus({preventScroll:true});
        target?.scrollIntoView({block:'start'});
      }}>{label}</a>)}
    </nav>
    <div className="operations-content">
    <fieldset className="operations-fields" disabled={busy||loading}>
    {loading&&<WorkspaceNotice>{committed?'登録済みです。最新データを取得中…':operationsTitle+'を読み込み中…'}</WorkspaceNotice>}
    {readError&&<WorkspaceNotice tone={committed?'warning':'error'}>
      <span>{committed?'処理は完了しました。再登録せず、最新データを再読込してください。':operationsTitle+'を確認してください。'} {readError}</span>
      <button type="button" className="workspace-button" disabled={busy||loading} ref={retryButton} onClick={retryRead}>最新データを再読込</button>
    </WorkspaceNotice>}
    {!loading&&!sourceBlocked&&!readError&&alerts.length>0&&<details className="inventory-alerts">
      <summary>在庫要確認　{alerts.length}件</summary>
      <ul>{alerts.map((alert,i)=><li key={i}>{alert}</li>)}</ul>
    </details>}
    <section id="operations-reserve" className="operations-section" tabIndex={-1}>
      <h2>予約・出庫</h2>
      {feedback('reserve')}
      <p style={{fontSize:12,color:'#64748b'}}>確認済み納品書を予約し、出庫時に予約分を引き落とします。納品書の取消は未出庫予約だけを自動解放します。重量と箱数は独立して記録されます。</p>
      <div className="operations-form">
        <label className="operations-labeled"><span>予約出庫方式の納品書</span><select className="workspace-input" aria-label="予約出庫方式の納品書" value={docId} onChange={e=>setDocId(e.target.value)}><option value="">予約出庫方式の納品書</option>{availableDocuments.map(d=><option key={d.id} value={d.id}>{d.docNo} · {d.customer}</option>)}</select></label>
        <label className="operations-labeled"><span>倉庫</span><select className="workspace-input" aria-label="倉庫" value={locationId} onChange={e=>setLocationId(e.target.value)}>{inventory.locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
        <button className="workspace-button is-primary" disabled={blocked||!locationId||!selectedDocument||hasActiveReservation||hasShippedReservation} onClick={()=>action('reserve',async()=>{await db.inventoryWorkflow('reserve',docId,locationId,'受注確定');})}>受注確定・在庫予約</button>
        <button className="workspace-button is-primary" disabled={blocked||!selectedDocument||!hasActiveReservation} onClick={()=>action('reserve',async()=>{await db.inventoryWorkflow('ship',docId,null,'出庫');})}>出庫・予約引落し</button>
      </div>
      <div className="operations-summary"><h3>予約・出庫状況</h3>{inventory.reservations.length?inventory.reservations.map(r=><div key={r.id} style={{padding:'5px 0',borderTop:'1px solid #f1f5f9',fontSize:11}}>{r.documents?.doc_no||'書類'} · {r.products?.name||'商品'} · {Number(r.quantity_kg).toLocaleString()}kg / {r.case_count}箱 · {{reserved:'予約中',shipped:'出庫済み',released:'解放済み'}[r.status]||r.status}</div>):!loading&&!readError&&<p>予約履歴はありません。</p>}</div>
    </section>
    <section id="operations-lots" className="operations-section" tabIndex={-1}>
      <h2>ロット・入庫</h2>
      {admin&&<button type="button" className="workspace-button" disabled={blocked} onClick={createLocation}>倉庫追加</button>}
      {feedback('lots')}
      {admin&&<div className="operations-form">
        <p style={{flexBasis:'100%',fontSize:11,color:'#92400e',margin:'2px 0'}}>期首ロットのkg合計は商品マスターの現在庫と一致させてください。箱数は実数を登録してください。既存在庫は自動で変更されません。</p>
        <label className="operations-labeled"><span>ロットの倉庫</span><select className="workspace-input" value={locationId} onChange={e=>setLocationId(e.target.value)}>{inventory.locations.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label className="operations-labeled"><span>商品</span><select className="workspace-input" aria-label="商品" value={lot.productId||''} onChange={e=>setLot(x=>({...x,productId:e.target.value}))}><option value="">商品</option>{products.filter(p=>!p.archivedAt).map(p=><option key={p.id} value={p.id}>{p.code||''} {p.name}</option>)}</select></label>
        <label className="operations-labeled"><span>登録の種類</span><select className="workspace-input" aria-label="登録の種類" value={lot.event||'opening_balance'} onChange={e=>setLot(x=>({...x,event:e.target.value}))}><option value="opening_balance">既存在庫の期首ロット化</option><option value="receipt">新規入庫</option></select></label>
        <label className="operations-labeled"><span>ロット番号</span><input className="workspace-input" aria-label="ロット番号" placeholder="ロット番号" value={lot.lotCode||''} onChange={e=>setLot(x=>({...x,lotCode:e.target.value}))}/></label>
        <label className="operations-labeled"><span>入庫日</span><input className="workspace-input" type="date" aria-label="入庫日" value={lot.receivedOn||''} onChange={e=>setLot(x=>({...x,receivedOn:e.target.value}))}/></label>
        <label className="operations-labeled"><span>賞味期限</span><input className="workspace-input" type="date" aria-label="賞味期限" value={lot.expiresOn||''} onChange={e=>setLot(x=>({...x,expiresOn:e.target.value}))}/></label>
        <label className="operations-labeled"><span>kg実重量</span><input className="workspace-input" type="number" min="0.000001" step="0.001" aria-label="kg実重量" placeholder="kg実重量" value={lot.kg||''} onChange={e=>setLot(x=>({...x,kg:e.target.value}))}/></label>
        <label className="operations-labeled"><span>箱数</span><input className="workspace-input" type="number" min="0" step="1" aria-label="箱数" placeholder="箱数" value={lot.cases||''} onChange={e=>setLot(x=>({...x,cases:e.target.value}))}/></label>
        <button className="workspace-button is-primary" disabled={blocked||!lot.productId||!locationId} onClick={createLot}>ロット・初期在庫登録</button>
      </div>}
      <div className="operations-summary">{inventory.lots.map(l=><div key={l.id} style={{padding:'5px 0',borderTop:'1px solid #f1f5f9'}}>{l.products?.name} · {l.inventory_locations?.name} · {l.lot_code} · {l.on_hand_cases-l.reserved_cases}箱 / {(Number(l.on_hand_kg)-Number(l.reserved_kg)).toLocaleString()}kg使用可能 {l.expires_on?`· 期限 ${l.expires_on}`:''}</div>)}</div>
      {!loading&&!readError&&!inventory.lots.length&&<p>登録されたロットはありません。</p>}
    </section>
    {showPayments&&<section id="operations-payments" className="operations-section" tabIndex={-1}>
      <h2>入金登録・手動照合</h2>
      {feedback('payments')}
      <p style={{fontSize:12,color:'#64748b'}}>入金は手入力し、請求書へ手動で割り当てて照合します。PCA売上仕訳は発行履歴から請求書明細を出力してください。</p>
      <div className="operations-form">
        <label className="operations-labeled"><span>入金日</span><input className="workspace-input" type="date" aria-label="入金日" value={newPayment.date} onChange={e=>setNewPayment(x=>({...x,date:e.target.value}))}/></label>
        <label className="operations-labeled"><span>振込人</span><input className="workspace-input" aria-label="振込人" placeholder="振込人" value={newPayment.payer} onChange={e=>setNewPayment(x=>({...x,payer:e.target.value}))}/></label>
        <label className="operations-labeled"><span>入金額（円）</span><input className="workspace-input" type="number" min="1" step="1" aria-label="入金額（円）" placeholder="入金額（円）" value={newPayment.amount} onChange={e=>setNewPayment(x=>({...x,amount:e.target.value}))}/></label>
        <label className="operations-labeled"><span>摘要（任意）</span><input className="workspace-input" aria-label="摘要（任意）" placeholder="摘要（任意）" value={newPayment.reference} onChange={e=>setNewPayment(x=>({...x,reference:e.target.value}))}/></label>
        <button className="workspace-button is-primary" disabled={blocked||!newPayment.date||!newPayment.payer.trim()||!(Number(newPayment.amount)>0)} onClick={()=>action('payments',async()=>{await db.createManualPayment(newPayment);setNewPayment(x=>({...x,payer:'',amount:'',reference:''}));})}>入金を登録</button>
      </div>
      {!loading&&!readError&&(files.error?<WorkspaceNotice tone="error">{files.error}</WorkspaceNotice>:
        <div className="reconciliation-summary">
          <span>入金 ¥{Number(files.received).toLocaleString('ja-JP',{maximumFractionDigits:6})}</span>
          <span>割当済 ¥{Number(files.allocated).toLocaleString('ja-JP',{maximumFractionDigits:6})}</span>
          <strong>未割当 ¥{Number(files.unapplied).toLocaleString('ja-JP',{maximumFractionDigits:6})}</strong>
        </div>)}
      <div className="operations-form">
        <button className="workspace-button" disabled={blocked||!files.count} onClick={()=>download('入金一覧.csv',()=>files.payments)}>入金一覧CSV（{files.count||0}件）</button>
        <button className="workspace-button" disabled={blocked||!files.allocationCount} onClick={()=>download('割当明細.csv',()=>files.allocations)}>割当明細CSV（{files.allocationCount||0}件）</button>
        <button className="workspace-button" disabled={blocked||!invoices.length} onClick={()=>download('請求書明細.csv',()=>invoiceDetails(invoices))}>請求書明細CSV（{invoices.length}件）</button>
      </div>
      <h3>請求書への割当</h3>
      {!loading&&!readError&&!payments.length&&<p>登録された入金はありません。</p>}
      <div className="operations-form"><label className="operations-labeled"><span>入金</span><select aria-label="入金" className="workspace-input" value={paymentId} onChange={e=>setPaymentId(e.target.value)}><option value="">入金を選択</option>{payments.map(p=><option key={p.id} value={p.id}>{p.payment_date} · {p.payer} · ¥{Number(p.amount).toLocaleString()}（未割当 ¥{outstanding(p).toLocaleString('ja-JP',{maximumFractionDigits:6})}）</option>)}</select></label><label className="operations-labeled"><span>請求書</span><select className="workspace-input" aria-label="請求書" value={invoiceId} onChange={e=>setInvoiceId(e.target.value)}><option value="">請求書を選択</option>{invoices.map(d=><option key={d.id} value={d.id}>{d.docNo} · {d.customer} · ¥{Number(d.taxSummary?.total??d.amount??0).toLocaleString()}</option>)}</select></label><label className="operations-labeled"><span>割当額</span><input className="workspace-input" type="number" min="1" aria-label="割当額" placeholder="割当額" value={allocation} onChange={e=>setAllocation(e.target.value)}/></label><button className="workspace-button is-primary" disabled={blocked||!!files.error||!canAllocate} onClick={()=>action('payments',async()=>{await db.allocatePayment(paymentId,invoiceId,allocation);setAllocation('');})}>手動で割当・照合</button></div>
    </section>}
    </fieldset>
    </div>
  </div>;
}
