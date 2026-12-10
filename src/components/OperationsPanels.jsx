import { useEffect, useMemo, useState } from 'react';
import { documentsToCSV } from '../lib/csv.js';
import { WorkspaceNotice } from './WorkspaceUI.jsx';

function downloadCsv(name, content) { const a=document.createElement('a');const url=URL.createObjectURL(new Blob(['\uFEFF',content],{type:'text/csv;charset=utf-8'}));a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),500); }

export function OperationsView({db,products,documents,role,onDocumentsRefresh}) {
  const [inventory,setInventory]=useState({locations:[],lots:[],reservations:[]});
  const [payments,setPayments]=useState([]);
  const [users,setUsers]=useState([]);
  const [locationId,setLocationId]=useState('');const [docId,setDocId]=useState('');const [lot,setLot]=useState({});
  const [paymentId,setPaymentId]=useState('');const [invoiceId,setInvoiceId]=useState('');const [allocation,setAllocation]=useState('');
  const [newPayment,setNewPayment]=useState({date:new Date().toLocaleDateString('sv-SE'),payer:'',amount:'',reference:''});
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState(null);
  const [loading,setLoading]=useState(true);
  const [readError,setReadError]=useState('');
  const admin=role==='admin';
  const load = async()=>{
    try {
      const [snapshot, entries] = await Promise.all([db.getInventory(),db.getPayments()]);
      setInventory(snapshot);
      setPayments(entries);
      setLocationId(current=>current||snapshot.locations[0]?.id||'');
      setReadError('');
      return true;
    } catch (error) {
      setReadError(error.message||'データを取得できませんでした。');
      return false;
    } finally { setLoading(false); }
  };
  useEffect(()=>{load();},[]);
  const availableDocuments=useMemo(()=>documents.filter(d=>d.docType==='納品書'&&d.inventoryMode==='reserve'&&!d.voidedAt),[documents]);
  const selectedReservations=inventory.reservations.filter(r=>r.document_id===docId);
  const hasActiveReservation=selectedReservations.some(r=>r.status==='reserved');
  const hasShippedReservation=selectedReservations.some(r=>r.status==='shipped');
  const totalAllocated=p=>Number((p.payment_allocations||[]).reduce((n,a)=>n+Number(a.amount||0),0));
  const action = async (section, run)=>{
    setBusy(true);
    setMessage(null);
    try {
      await run();
      const refreshed = await load();
      setMessage({section,tone:refreshed?'success':'warning',text:refreshed?'処理が完了しました。':'処理は完了しました。最新情報を取得できませんでした。'});
    } catch (error) {
      setMessage({section,tone:'error',text:error.message||'処理に失敗しました。'});
    } finally { setBusy(false); }
  };
  const feedback = section=>message?.section===section&&<WorkspaceNotice tone={message.tone}>{message.text}</WorkspaceNotice>;
  const exportPayments=()=>{const rows=[['入金日','振込人','入金額','摘要','請求書番号','取引先','割当額','未割当額']];for(const p of payments){const allocs=p.payment_allocations||[];if(!allocs.length)rows.push([p.payment_date,p.payer,p.amount,p.reference,'','','',p.amount]);for(const a of allocs)rows.push([p.payment_date,p.payer,p.amount,p.reference,a.documents?.doc_no||'',a.documents?.customer||'',a.amount,Number(p.amount)-totalAllocated(p)]);}const esc=v=>'"'+String(v??'').replaceAll('"','""')+'"';downloadCsv('入金照合一覧.csv',rows.map(r=>r.map(esc).join(',')).join('\r\n'));};
  const createLocation=()=>{const name=window.prompt('倉庫名');if(name)action("lots",()=>db.createInventoryLocation(name));};
  const createLot=()=>action("lots",async()=>{if(!lot.productId||!locationId)throw new Error('商品と倉庫を選択してください');await db.createInventoryLot({...lot,locationId});setLot({});});
  const setRole=async(userId,next)=>{await action("users",()=>db.setUserRole(userId,next));try{setUsers(await db.listUsers());}catch(e){setMessage({section:"users",tone:"error",text:e.message});}};
  const fetchUsers=()=>action("users",async()=>setUsers(await db.listUsers()));
  const sections = [['reserve','予約・出庫'],['lots','ロット・入庫'],['payments','入金照合'],...(admin?[['users','ユーザー権限']]:[])];
  return <div className="operations-view">
    <nav className="operations-jump" aria-label="在庫・入金の作業メニュー">
      {sections.map(([id,label])=><a key={id} className="workspace-button" href={'#operations-'+id} onClick={event=>{
        event.preventDefault();
        const target=document.getElementById('operations-'+id);
        target?.focus({preventScroll:true});
        target?.scrollIntoView({block:'start'});
      }}>{label}</a>)}
    </nav>
    <div className="operations-content">
    {loading&&<WorkspaceNotice>在庫・入金を読み込み中…</WorkspaceNotice>}
    {readError&&<WorkspaceNotice tone="error"><span>在庫・入金を取得できませんでした。 {readError}</span><button type="button" className="workspace-button" onClick={load}>再読み込み</button></WorkspaceNotice>}
    <section id="operations-reserve" className="operations-section" tabIndex={-1}>
      <h2>予約・出庫</h2>
      {feedback('reserve')}
      <p style={{fontSize:12,color:'#64748b'}}>確認済み納品書を予約し、出庫時に予約分を引き落とします。納品書の取消は未出庫予約だけを自動解放します。重量と箱数は独立して記録されます。</p>
      <div className="operations-form">
        <label className="operations-labeled"><span>予約出庫方式の納品書</span><select className="workspace-input" aria-label="予約出庫方式の納品書" value={docId} onChange={e=>setDocId(e.target.value)}><option value="">予約出庫方式の納品書</option>{availableDocuments.map(d=><option key={d.id} value={d.id}>{d.docNo} · {d.customer}</option>)}</select></label>
        <label className="operations-labeled"><span>倉庫</span><select className="workspace-input" aria-label="倉庫" value={locationId} onChange={e=>setLocationId(e.target.value)}>{inventory.locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
        <button className="workspace-button is-primary" disabled={busy||!docId||hasActiveReservation||hasShippedReservation} onClick={()=>action('reserve',async()=>{await db.inventoryWorkflow('reserve',docId,locationId,'受注確定');await onDocumentsRefresh?.();})}>受注確定・在庫予約</button>
        <button className="workspace-button is-primary" disabled={busy||!docId||!hasActiveReservation} onClick={()=>action('reserve',async()=>{await db.inventoryWorkflow('ship',docId,null,'出庫');await onDocumentsRefresh?.();})}>出庫・予約引落し</button>
      </div>
      <div className="operations-summary"><h3>予約・出庫状況</h3>{inventory.reservations.length?inventory.reservations.map(r=><div key={r.id} style={{padding:'5px 0',borderTop:'1px solid #f1f5f9',fontSize:11}}>{r.documents?.doc_no||'書類'} · {r.products?.name||'商品'} · {Number(r.quantity_kg).toLocaleString()}kg / {r.case_count}箱 · {{reserved:'予約中',shipped:'出庫済み',released:'解放済み'}[r.status]||r.status}</div>):!loading&&!readError&&<p>予約履歴はありません。</p>}</div>
    </section>
    <section id="operations-lots" className="operations-section" tabIndex={-1}>
      <h2>ロット・入庫</h2>
      {admin&&<button type="button" className="workspace-button" onClick={createLocation}>倉庫追加</button>}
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
        <button className="workspace-button is-primary" disabled={busy} onClick={createLot}>ロット・初期在庫登録</button>
      </div>}
      <div className="operations-summary">{inventory.lots.map(l=><div key={l.id} style={{padding:'5px 0',borderTop:'1px solid #f1f5f9'}}>{l.products?.name} · {l.inventory_locations?.name} · {l.lot_code} · {l.on_hand_cases-l.reserved_cases}箱 / {(Number(l.on_hand_kg)-Number(l.reserved_kg)).toLocaleString()}kg使用可能 {l.expires_on?`· 期限 ${l.expires_on}`:''}</div>)}</div>
      {!loading&&!readError&&!inventory.lots.length&&<p>登録されたロットはありません。</p>}
    </section>
    <section id="operations-payments" className="operations-section" tabIndex={-1}>
      <h2>入金登録・手動照合</h2>
      {feedback('payments')}
      <p style={{fontSize:12,color:'#64748b'}}>入金は手入力し、請求書へ手動で割り当てて照合します。PCA売上仕訳は発行履歴から請求書明細を出力してください。</p>
      <div className="operations-form">
        <label className="operations-labeled"><span>入金日</span><input className="workspace-input" type="date" aria-label="入金日" value={newPayment.date} onChange={e=>setNewPayment(x=>({...x,date:e.target.value}))}/></label>
        <label className="operations-labeled"><span>振込人</span><input className="workspace-input" aria-label="振込人" placeholder="振込人" value={newPayment.payer} onChange={e=>setNewPayment(x=>({...x,payer:e.target.value}))}/></label>
        <label className="operations-labeled"><span>入金額（円）</span><input className="workspace-input" type="number" min="1" step="1" aria-label="入金額（円）" placeholder="入金額（円）" value={newPayment.amount} onChange={e=>setNewPayment(x=>({...x,amount:e.target.value}))}/></label>
        <label className="operations-labeled"><span>摘要（任意）</span><input className="workspace-input" aria-label="摘要（任意）" placeholder="摘要（任意）" value={newPayment.reference} onChange={e=>setNewPayment(x=>({...x,reference:e.target.value}))}/></label>
        <button className="workspace-button is-primary" disabled={busy||!newPayment.date||!newPayment.payer||!newPayment.amount} onClick={()=>action('payments',async()=>{await db.createManualPayment(newPayment);setNewPayment(x=>({...x,payer:'',amount:'',reference:''}));})}>入金を登録</button>
      </div>
      <div className="operations-form">
        <button className="workspace-button" onClick={exportPayments}>照合一覧CSVを出力</button>
        <button className="workspace-button" onClick={()=>downloadCsv('請求書明細.csv',documentsToCSV(documents.filter(d=>!d.voidedAt)))}>請求書明細CSVを出力</button>
      </div>
      <h3>請求書への割当</h3>
      {!loading&&!readError&&!payments.length&&<p>登録された入金はありません。</p>}
      <div className="operations-form"><label className="operations-labeled"><span>入金</span><select aria-label="入金" className="workspace-input" value={paymentId} onChange={e=>setPaymentId(e.target.value)}><option value="">入金を選択</option>{payments.map(p=><option key={p.id} value={p.id}>{p.payment_date} · {p.payer} · ¥{Number(p.amount).toLocaleString()}（未割当 ¥{(Number(p.amount)-totalAllocated(p)).toLocaleString()}）</option>)}</select></label><label className="operations-labeled"><span>請求書</span><select className="workspace-input" aria-label="請求書" value={invoiceId} onChange={e=>setInvoiceId(e.target.value)}><option value="">請求書を選択</option>{documents.filter(d=>d.docType==='請求書'&&!d.voidedAt).map(d=><option key={d.id} value={d.id}>{d.docNo} · {d.customer} · ¥{Number(d.taxSummary?.total??d.amount??0).toLocaleString()}</option>)}</select></label><label className="operations-labeled"><span>割当額</span><input className="workspace-input" type="number" min="1" aria-label="割当額" placeholder="割当額" value={allocation} onChange={e=>setAllocation(e.target.value)}/></label><button className="workspace-button is-primary" disabled={busy||!paymentId||!invoiceId||!allocation} onClick={()=>action('payments',async()=>{await db.allocatePayment(paymentId,invoiceId,allocation);setAllocation('');await load();})}>手動で割当・照合</button></div>
    </section>
    {admin&&<section id="operations-users" className="operations-section" tabIndex={-1}><h2>ユーザー権限</h2>{feedback('users')}<button className="workspace-button is-primary" onClick={fetchUsers}>ユーザー一覧</button>{users.map(u=><div key={u.user_id} style={{display:'flex',justifyContent:'space-between',padding:'7px 0',borderBottom:'1px solid #f1f5f9',fontSize:12}}><span>{u.email}</span><select className="workspace-input" value={u.role} onChange={e=>setRole(u.user_id,e.target.value)}><option value="employee">一般スタッフ</option><option value="admin">管理者</option></select></div>)}</section>}
    </div>
  </div>;
}
